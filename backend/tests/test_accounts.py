import base64
import hashlib
from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qs, urlsplit
from uuid import UUID, uuid4

import httpx2
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy import delete

from app.api import auth
from app.config import settings
from app.database import Session
from app.main import app
from app.models import InterviewRecord, LoginSession, RepositorySnapshot, User

root = "/api/v1"
me = root + "/me"
login = root + "/auth"


def test_oauth(monkeypatch):
    monkeypatch.setattr(settings, "app_env", "production")
    monkeypatch.setattr(settings, "github_client_id", "demo")
    monkeypatch.setattr(settings, "github_client_secret", SecretStr("only-server"))
    monkeypatch.setattr(settings, "oauth_callback_url", "https://localhost/api/v1/auth/callback")
    monkeypatch.setattr(settings, "frontend_url", "https://localhost")
    monkeypatch.setattr(settings, "allowed_frontend_origins", ["https://localhost"])
    github = uuid4().int % 10**15 + 10**16
    with TestClient(app, base_url="https://localhost", follow_redirects=False) as browser:
        original = httpx2.Client

        def reply(req):
            if req.method == "POST":
                assert str(req.url) == "https://github.com/login/oauth/access_token"
                data = parse_qs(req.content.decode())
                assert data["client_secret"] == ["only-server"]
                assert (
                    base64.urlsafe_b64encode(
                        hashlib.sha256(data["code_verifier"][0].encode()).digest()
                    )
                    .decode()
                    .rstrip("=")
                    == query["code_challenge"][0]
                )
                return httpx2.Response(200, json={"access_token": "private-grant", "scope": ""})
            assert (
                str(req.url) == "https://api.github.com/user"
                and req.headers["Authorization"] == "Bearer private-grant"
            )
            return httpx2.Response(
                200, json={"id": github, "login": "github-fixture", "name": "Fixture"}
            )

        monkeypatch.setattr(
            auth.httpx2,
            "Client",
            lambda **kw: original(transport=httpx2.MockTransport(reply), **kw),
        )
        start = browser.get(login + "/github")
        query = parse_qs(urlsplit(start.headers["location"]).query, keep_blank_values=True)
        assert query["scope"] == [""] and query["code_challenge_method"] == ["S256"]
        cb = login + "/callback?code=example&state="
        assert browser.get(cb + "x" * 43).status_code == 400
        cb += query["state"][0]
        binding = browser.cookies.get(auth.cookie("oauth"))
        browser.cookies.clear()
        assert browser.get(cb).status_code == 400
        browser.cookies.set(auth.cookie("oauth"), binding, domain="localhost.local")
        try:
            result = browser.get(cb)
            assert result.status_code == 303
            assert all(
                word in result.headers["set-cookie"]
                for word in ["__Host-rr_session", "HttpOnly", "Secure", "SameSite=lax"]
            )
            browser.cookies.set(auth.cookie("oauth"), binding, domain="localhost.local")
            assert browser.get(cb).status_code == 400
            profile = browser.get(login + "/session")
            assert profile.json()["user"]["login"] == "github-fixture"
            assert "private-grant" not in profile.text + str(result.headers)
            assert browser.post(login + "/logout").status_code == 403
            browser.headers["X-CSRF-Token"] = profile.json()["csrf"]
            assert (
                browser.post(
                    login + "/logout", headers={"origin": "https://evil.example"}
                ).status_code
                == 403
            )
            old = browser.cookies.get(auth.cookie())
            assert browser.post(login + "/logout").status_code == 200
            browser.cookies.set(auth.cookie(), old)
            assert browser.get(me + "/library").status_code == 401
        finally:
            with Session.begin() as db:
                db.execute(delete(User).where(User.github_id == github))


def test_expired(client, account):
    with Session.begin() as db:
        db.get(LoginSession, auth.digest(client.cookies.get(auth.cookie()))).expires_at = (
            datetime.now(UTC) - timedelta(seconds=1)
        )
    assert client.get(me + "/library").status_code == 401
    assert client.delete(me + "/account").status_code == 401
    assert client.get(login + "/session").json()["user"] is None


def test_isolation(client, account, course):
    sid = str(course.snapshot.id)
    study = me + "/study/" + sid
    chapter = study + "/" + next(iter(course.chapters))
    lib = me + "/library/" + sid
    assert client.put(lib).is_success
    data = dict(
        completed=True,
        bookmarked=True,
        revision=True,
        note="Private",
        flashcards=[dict(question="Why?", answer="Evidence")],
    )
    assert client.patch(chapter, json={**data, "user_id": str(account)}).status_code == 422
    assert client.patch(chapter, json=data).is_success
    assert client.patch(chapter, json={"revision": False}).json()["note"] == "Private"
    base = root + "/snapshots/" + sid + "/interview"
    q = client.get(base).json()["questions"][0]["id"]
    url = (
        base
        + "/sessions/"
        + client.post(base + "/sessions", json={"mode": "practice", "question_id": q}).json()["id"]
    )
    answer = dict(question_id=q, answer="I am unsure.")
    assert client.post(url + "/answers", json=answer).is_success
    assert client.get(me + "/interviews").json()[0]["topics"]
    with TestClient(app, base_url="http://localhost", client=("127.0.0.1", 50000)) as second:
        assert second.get(url).status_code == 401
        with Session.begin() as db:
            other = User(github_id=-(uuid4().int % 10**14), login="other")
            db.add(other)
            db.flush()
            uid = other.id
            raw = auth.issue(db, uid)
        try:
            second.cookies.set(auth.cookie(), raw)
            second.headers["X-CSRF-Token"] = client.headers["X-CSRF-Token"]
            assert second.delete(me + "/data").status_code == 403
            second.headers["X-CSRF-Token"] = second.get(login + "/session").json()["csrf"]
            for path in (me + "/library", study, me + "/interviews"):
                assert second.get(path).json() == []
            assert second.get(url).status_code == 404
            assert second.post(url + "/answers", json=answer).status_code == 404
            assert second.patch(chapter, json={"note": "Other"}).is_success
            assert second.get(me + "/library").json()[0]["snapshot_id"] == sid
            assert client.get(study).json()[0]["note"] == "Private"
            assert second.delete(lib).is_success
            assert client.get(url).is_success
            assert second.patch(chapter, json={"note": "Separate"}).is_success
            assert client.delete(me + "/data").is_success
            assert client.get(study).json() == [] and client.get(url).status_code == 404
            assert client.patch(chapter, json=data).is_success
            assert client.delete(me + "/account").is_success
            assert client.get(study).status_code == 401
            assert second.get(study).json()[0]["note"] == "Separate"
            with Session() as db:
                assert db.get(RepositorySnapshot, course.snapshot.id) and not db.get(User, account)
        finally:
            with Session.begin() as db:
                db.execute(delete(User).where(User.id == uid))


def test_history_survives_answer_window(client, course):
    base = root + f"/snapshots/{course.snapshot.id}/interview"
    q = client.get(base).json()["questions"][0]["id"]
    sid = client.post(base + "/sessions", json={"mode": "practice", "question_id": q}).json()["id"]
    url = base + "/sessions/" + sid
    state = client.post(url + "/answers", json={"question_id": q, "answer": "Unsure"}).json()
    with Session.begin() as db:
        db.get(InterviewRecord, UUID(sid)).created_at = datetime.now(UTC) - timedelta(hours=2)
    restored = client.get(url).json()
    assert restored["history"] == state["history"] and not restored["current"]
    assert (
        client.post(
            url + "/answers", json={"question_id": state["current"]["id"], "answer": "Unsure"}
        ).status_code
        == 409
    )


def test_reject_elevated_grant(monkeypatch, client):
    monkeypatch.setattr(settings, "github_client_id", "test")
    monkeypatch.setattr(settings, "github_client_secret", SecretStr("server-test"))
    original = httpx2.Client

    def reply(req):
        assert req.method == "POST"
        return httpx2.Response(200, json={"scope": "repo", "access_token": "sensitive-grant"})

    monkeypatch.setattr(
        auth.httpx2, "Client", lambda **kw: original(transport=httpx2.MockTransport(reply), **kw)
    )
    start = client.get(login + "/github", follow_redirects=False)
    state = parse_qs(urlsplit(start.headers["location"]).query)["state"][0]
    result = client.get(login + "/callback?code=test&state=" + state)
    assert result.status_code == 502 and "sensitive-grant" not in result.text
    assert client.get(login + "/session").json()["user"] is None
