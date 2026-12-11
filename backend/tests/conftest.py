from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, select
from test_intelligence import make_snapshot
from test_visualization import SOURCES

from app.api import auth
from app.config import settings
from app.database import Session
from app.learning.context import Course
from app.main import app
from app.models import AnalysisJob, Repository, RepositorySnapshot, User


@pytest.fixture(scope="session", autouse=True)
def development_only():
    if settings.app_env != "development":
        pytest.fail("Run this integration suite against the local development stack")


@pytest.fixture
def client():
    with TestClient(app, base_url="http://localhost", client=("127.0.0.1", 50000)) as client:
        yield client


@pytest.fixture
def payload():
    owner = f"test-{uuid4().hex}"
    yield {"repository_url": f"https://github.com/{owner}/Example.git"}
    with Session.begin() as db:
        ids = select(Repository.id).where(Repository.owner == owner)
        db.execute(delete(AnalysisJob).where(AnalysisJob.repository_id.in_(ids)))
        db.execute(delete(RepositorySnapshot).where(RepositorySnapshot.repository_id.in_(ids)))
        db.execute(delete(Repository).where(Repository.owner == owner))


@pytest.fixture
def account(client):
    with Session.begin() as db:
        user = User(github_id=-(uuid4().int % 10**14), login="fixture")
        db.add(user)
        db.flush()
        uid = user.id
        raw = auth.issue(db, uid)
    client.cookies.set(auth.cookie(), raw)
    client.headers["X-CSRF-Token"] = client.get("/api/v1/auth/session").json()["csrf"]
    yield uid
    with Session.begin() as db:
        db.execute(delete(User).where(User.id == uid))


@pytest.fixture
def course(monkeypatch, account):
    monkeypatch.setattr(settings, "ai_provider", "mock")
    monkeypatch.setattr(settings, "ai_api_key", None)
    monkeypatch.setattr(settings, "ai_daily_requests", 0)
    monkeypatch.setattr(settings, "ai_daily_tokens", 0)
    snapshot = make_snapshot(SOURCES).model_copy(update={"id": uuid4()})
    with Session.begin() as db:
        repo = Repository(owner="test-" + uuid4().hex, name="example")
        db.add(repo)
        db.flush()
        rid = repo.id
        db.add(
            RepositorySnapshot(
                id=snapshot.id,
                repository_id=rid,
                github_id=99,
                commit_sha=snapshot.commit_sha,
                default_branch="main",
                size_kib=4,
            )
        )
    monkeypatch.setattr("app.api.routes.snapshot", lambda _: snapshot)
    yield Course(snapshot, "mock")
    with Session.begin() as db:
        db.execute(delete(RepositorySnapshot).where(RepositorySnapshot.id == snapshot.id))
        db.execute(delete(Repository).where(Repository.id == rid))
