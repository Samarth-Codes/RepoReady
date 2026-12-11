"""GitHub OAuth web flow. No GitHub grant or identity comes from the browser."""

import base64
import hashlib
import secrets
from datetime import UTC, datetime, timedelta
from typing import Annotated
from urllib.parse import urlencode, urlsplit

import httpx2
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert

from app.config import settings
from app.database import Session
from app.learning.service import cache
from app.models import LoginSession, User
from app.ops import charge

router = APIRouter(prefix="/api/v1/auth")


def digest(raw):
    return hashlib.sha256(raw.encode()).hexdigest()


def secure():
    return settings.app_env != "development" or settings.oauth_callback_url.startswith("https://")


def cookie(name="session"):
    return ("__Host-" if secure() else "") + "rr_" + name


def set_cookie(response, name, value, seconds):
    response.set_cookie(
        cookie(name),
        value,
        max_age=seconds,
        path="/",
        httponly=True,
        secure=secure(),
        samesite="lax",
    )


def enabled():
    def safe(url):
        parsed = urlsplit(url)
        return parsed.scheme == "https" or (
            settings.app_env == "development"
            and parsed.scheme == "http"
            and parsed.hostname in {"localhost", "127.0.0.1", "::1"}
        )

    return bool(
        settings.github_client_id
        and settings.github_client_secret
        and safe(settings.oauth_callback_url)
        and safe(settings.frontend_url)
        and settings.frontend_url in settings.allowed_frontend_origins
    )


def no_store(response):
    response.headers["Cache-Control"] = "no-store"
    response.headers["Referrer-Policy"] = "no-referrer"
    return response


def lookup(request):
    key = request.cookies.get(cookie())
    if not key:
        return None
    with Session() as db:
        return db.scalar(
            select(LoginSession).where(
                LoginSession.digest == digest(key), LoginSession.expires_at > func.now()
            )
        )


def require(request: Request, response: Response) -> LoginSession:
    no_store(response)
    session = lookup(request)
    if not session:
        raise HTTPException(401, "Sign in with GitHub.")
    if request.method not in {"GET", "HEAD"}:
        origin = request.headers.get("origin")
        token = request.headers.get("x-csrf-token", "")
        if (origin and origin not in settings.allowed_frontend_origins) or not (
            token.isascii() and secrets.compare_digest(session.csrf, token)
        ):
            raise HTTPException(403, "Request verification failed.")
    charge(request, session.user_id)
    return session


Principal = Annotated[LoginSession, Depends(require)]


@router.get("/session")
def profile(request: Request, response: Response):
    no_store(response)
    session = lookup(request)
    if session:
        with Session() as db:
            user = db.get(User, session.user_id)
            if user:
                return {
                    "user": {"id": user.id, "login": user.login, "name": user.name},
                    "csrf": session.csrf,
                    "expires_at": session.expires_at,
                    "enabled": enabled(),
                }
    return {"user": None, "enabled": enabled()}


@router.get("/github")
def github():
    if not enabled():
        raise HTTPException(503, "GitHub OAuth is not configured.")
    state = secrets.token_urlsafe(32)
    binding = secrets.token_urlsafe(32)
    verifier = secrets.token_urlsafe(48)
    challenge = (
        base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    )
    cache.setex("oauth:" + digest(state + ":" + binding), 600, verifier)
    query = urlencode(
        {
            "client_id": settings.github_client_id,
            "redirect_uri": settings.oauth_callback_url,
            "scope": "",
            "state": state,
            "code_challenge": challenge,
            "code_challenge_method": "S256",
        }
    )
    response = RedirectResponse("https://github.com/login/oauth/authorize?" + query, 302)
    set_cookie(response, "oauth", binding, 600)
    return no_store(response)


class Identity(BaseModel):
    id: int = Field(gt=0, le=2**63 - 1, strict=True)
    login: str = Field(min_length=1, max_length=100)
    name: str | None = Field(default=None, max_length=200)


def exchange(code, verifier):
    try:
        with httpx2.Client(
            timeout=10,
            follow_redirects=False,
            trust_env=False,
            headers={"Accept": "application/json", "User-Agent": "RepoReady"},
        ) as http:
            token = http.post(
                "https://github.com/login/oauth/access_token",
                data={
                    "client_id": settings.github_client_id,
                    "client_secret": settings.github_client_secret.get_secret_value(),
                    "code": code,
                    "code_verifier": verifier,
                    "redirect_uri": settings.oauth_callback_url,
                },
            )
            token.raise_for_status()
            grant = token.json()
            if grant.get("scope") or not grant.get("access_token"):
                raise ValueError
            result = http.get(
                "https://api.github.com/user",
                headers={"Authorization": "Bearer " + grant["access_token"]},
            )
            result.raise_for_status()
            return Identity.model_validate(result.json())
    except (httpx2.HTTPError, ValueError, TypeError, AttributeError, KeyError):
        raise HTTPException(502, "GitHub sign-in failed.") from None


def issue(db, user_id):
    raw = secrets.token_urlsafe(32)
    db.add(
        LoginSession(
            digest=digest(raw),
            user_id=user_id,
            csrf=secrets.token_urlsafe(32),
            expires_at=datetime.now(UTC) + timedelta(hours=settings.session_hours),
        )
    )
    return raw


@router.get("/callback")
def callback(request: Request, state: str = "", code: str = ""):
    binding = request.cookies.get(cookie("oauth"))
    if not enabled() or not binding or len(state) != 43 or not 0 < len(code) <= 512:
        raise HTTPException(400, "Invalid sign-in request.")
    verifier = cache.getdel("oauth:" + digest(state + ":" + binding))
    if not verifier:
        raise HTTPException(400, "Expired or invalid sign-in request.")
    identity = exchange(code, verifier.decode())
    with Session.begin() as db:
        stmt = insert(User).values(github_id=identity.id, login=identity.login, name=identity.name)
        uid = db.scalar(
            stmt.on_conflict_do_update(
                index_elements=[User.github_id],
                set_={"login": identity.login, "name": identity.name},
            ).returning(User.id)
        )
        db.execute(
            delete(LoginSession).where(
                (LoginSession.expires_at <= func.now())
                | (LoginSession.digest == digest(request.cookies.get(cookie(), "")))
            )
        )
        raw = issue(db, uid)
    response = RedirectResponse(settings.frontend_url + "/dashboard/", 303)
    set_cookie(response, "oauth", "", 0)
    set_cookie(response, "session", raw, settings.session_hours * 3600)
    return no_store(response)


@router.post("/logout")
def logout(session: Principal, response: Response):
    with Session.begin() as db:
        db.execute(delete(LoginSession).where(LoginSession.digest == session.digest))
    set_cookie(response, "session", "", 0)
    return {"ok": True}
