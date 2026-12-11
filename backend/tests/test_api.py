import json
import os
from uuid import UUID, uuid4

import httpx2
import pytest
from fastapi.testclient import TestClient
from kombu.exceptions import OperationalError
from redis import RedisError
from sqlalchemy import func
from sqlalchemy.exc import SQLAlchemyError

from app.api import routes
from app.config import settings
from app.main import app
from app.models import JobStatus
from app.services.jobs import read_job, reserve_job, transition
from app.workers import tasks

BASE = "/api/v1"
JOBS = BASE + "/analyses"


def test_probes(client):
    assert client.get(BASE + "/health").json() == {"status": "ok"}
    assert client.get(BASE + "/ready").json() == {"status": "ready"}
    assert routes.broker.ping()


def test_redis_outage(client, monkeypatch):
    def unavailable():
        raise RedisError("internal connection details")

    monkeypatch.setattr(routes.broker, "ping", unavailable)
    assert client.get(BASE + "/ready").status_code == 503
    assert client.get(BASE + "/health").status_code == 200


def test_db_outage(client, monkeypatch):
    def unavailable(*args):
        raise SQLAlchemyError("private details")

    monkeypatch.setattr(routes.engine, "connect", unavailable)
    monkeypatch.setattr(routes, "read_job", unavailable)
    assert client.get(BASE + "/ready").status_code == 503
    response = client.get(f"{JOBS}/{uuid4()}")
    assert response.status_code == 503
    assert "private" not in response.text


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"repository_url": None},
        {"repository_url": "https://github.com/user"},
        {"repository_url": "https://github.com/user/.."},
        {"repository_url": "https://github.com.evil.test/user/repo"},
        {"repository_url": "https://github.com/user/repo?token=secret"},
        {"repository_url": "https://github.com/a/b", "status": "completed"},
        {"repository_url": "https://token@github.com/a/b"},
    ],
)
def test_validation(client, body):
    assert client.post(JOBS, json=body).status_code == 422


def test_missing_job(client):
    assert client.get(JOBS + "/invalid").status_code == 422
    for suffix in ("", "/events"):
        assert client.get(f"{JOBS}/{uuid4()}{suffix}").status_code == 404


def test_local_only(client, payload, monkeypatch):
    with TestClient(app, base_url="http://localhost", client=("203.0.113.1", 1)) as remote:
        assert remote.post(JOBS, json=payload).status_code == 403
    for headers in ({"Host": "other.test"}, {"Origin": "https://other.test"}):
        assert client.post(JOBS, headers=headers, json=payload).status_code == 403
    monkeypatch.setattr(settings, "app_env", "production")
    assert client.post(JOBS, json=payload).status_code == 403


def test_frontend_cors(client):
    origin = settings.allowed_frontend_origins[0]
    response = client.options(
        JOBS,
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "Content-Type",
        },
    )
    assert response.headers["access-control-allow-origin"] == origin


def test_publish_failure(client, payload, monkeypatch):
    def unavailable(*args):
        raise OperationalError("connection details")

    monkeypatch.setattr(tasks.ingest_repository, "delay", unavailable)
    result = client.post(JOBS, json=payload)
    assert result.status_code == 503
    job = read_job(UUID(result.json()["detail"]["id"]))
    assert job.status == "failed" and job.finished_at
    assert job.error == "Worker queue unavailable"


def test_worker_failure_and_redelivery(client, payload, monkeypatch):
    job, _ = reserve_job(payload["repository_url"])

    def fail(*args):
        raise RuntimeError("internal failure")

    monkeypatch.setattr(tasks, "ingest", fail)
    with pytest.raises(RuntimeError):
        tasks.ingest_repository.run(str(job.id))
    tasks.ingest_repository.run(str(job.id))
    failed = read_job(job.id)
    assert failed.status == "failed" and failed.finished_at
    assert failed.error == "Repository ingestion failed."
    assert client.get(f"{JOBS}/{job.id}/events").text.count("event: progress") == 1


def test_cancelled_is_terminal(payload):
    job, _ = reserve_job(payload["repository_url"])
    assert transition(job.id, JobStatus.QUEUED, status="cancelled", finished_at=func.now())
    tasks.ingest_repository.run(str(job.id))
    assert read_job(job.id).status == "cancelled"


@pytest.mark.skipif(os.getenv("LIVE_GITHUB") != "1", reason="requires public GitHub access")
@pytest.mark.parametrize("repo", ["Hello-World", "Spoon-Knife"])
def test_live_api_worker_and_stream(repo):
    payload = {"repository_url": f"https://github.com/octocat/{repo}"}
    # This crosses the HTTP, broker and worker process boundaries.
    with httpx2.Client(base_url="http://127.0.0.1:8000", timeout=30, trust_env=False) as live:
        response = live.post(JOBS, json=payload)
        assert response.status_code == 202
        job = response.json()
        assert job["status"] == "queued" and job["progress"] == 0
        path = f"{JOBS}/{job['id']}"
        with live.stream("GET", path + "/events") as stream:
            assert stream.headers["content-type"].startswith("text/event-stream")
            updates = [
                json.loads(line[6:]) for line in stream.iter_lines() if line.startswith("data: ")
            ]
        assert any(item["status"] == "running" for item in updates)
        progress = [item["progress"] for item in updates]
        assert progress == sorted(set(progress))
        assert updates[-1]["status"] == "completed" and progress[-1] == 100
        assert live.get(path).json() == updates[-1]
        persisted = read_job(UUID(job["id"]))
        assert persisted.status == "completed"
        assert persisted.created_at <= persisted.started_at <= persisted.finished_at
        assert live.get(path + "/events").text.count("event: progress") == 1
        snapshot = live.get(f"{BASE}/snapshots/{persisted.snapshot_id}").json()
        assert snapshot["name"] == repo.lower() and len(snapshot["commit_sha"]) == 40
        assert any(file["content"] for file in snapshot["files"])
