from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from pydantic import SecretStr
from redis import RedisError

from app import ops
from app.api import routes
from app.config import settings
from app.learning.providers import LearningError
from app.learning.service import reserve
from app.main import app
from app.services.files import classify, redact
from app.services.jobs import reserve_job

base = "/api/v1"


def test_private_metrics_and_safe_logs(client, monkeypatch):
    logs = []
    monkeypatch.setattr(ops.logger, "info", logs.append)
    monkeypatch.setattr(settings, "metrics_token", SecretStr("local-fixture"))
    assert client.get("/internal/metrics").status_code == 404
    assert client.get(base + "/auth/callback?code=neverlog&state=private-data").status_code == 400
    assert client.get(base + "/analyses/neverlog").status_code == 422
    response = client.get("/internal/metrics", headers={"authorization": "Bearer local-fixture"})
    assert response.status_code == 200 and response.headers["cache-control"] == "no-store"
    assert {"queue_depth", "api_ms", "errors", "projection_hit_rate"} <= response.json().keys()
    assert not any(
        word in str(logs) + response.text for word in ("neverlog", "private-data", "local-fixture")
    )


def test_backpressure_preserves_dedup(client, payload, monkeypatch):
    monkeypatch.setattr(settings, "queue_capacity", 1)
    job, _ = reserve_job(payload["repository_url"].removesuffix(".git").lower())
    again = client.post(base + "/analyses", json=payload)
    assert again.status_code == 202 and again.json()["id"] == str(job.id)
    full = client.post(base + "/analyses", json={"repository_url": "https://github.com/test/full"})
    assert full.status_code == 503 and full.headers["retry-after"] == "15"


def test_ip_limit_resists_header_spoofing(monkeypatch):
    monkeypatch.setattr(settings, "ip_rpm", 1)
    with TestClient(app, client=(uuid4().hex, 42)) as browser:
        for code in [200, 429]:
            response = browser.get(base + "/auth/session", headers={"X-Forwarded-For": uuid4().hex})
            assert response.status_code == code
        assert int(response.headers["retry-after"]) > 0


def test_per_user_analysis_limit(client, account, monkeypatch, payload):
    monkeypatch.setattr(settings, "user_analyses", 1)
    monkeypatch.setattr(routes.ingest_repository, "delay", lambda _: None)
    assert client.post(base + "/analyses", json=payload).status_code == 202
    assert client.post(base + "/analyses", json=payload).status_code == 429
    assert client.get(base + "/me/library").status_code == 200


def test_atomic_quota_and_slots():
    uid = uuid4().hex

    def use(_):
        try:
            ops.quota("test", uid, 3)
            return 1
        except HTTPException as exc:
            assert exc.status_code == 429
            return 0

    with ThreadPoolExecutor(8) as threads:
        assert sum(threads.map(use, range(16))) == 3
    with ops.slots(uid, 1, 5), pytest.raises(HTTPException) as error, ops.slots(uid, 1, 5):
        pytest.fail("capacity exceeded")
    assert error.value.status_code == 503
    with ops.slots(uid, 1, 5):
        pass


def test_fail_closed(client, monkeypatch):
    def outage(*args):
        raise RedisError("hidden-password")

    monkeypatch.setattr(ops.store, "eval", outage)
    blocked = client.get(base + "/auth/session")
    assert blocked.status_code == 503 and "hidden-password" not in blocked.text
    assert client.get(base + "/health").is_success


@pytest.mark.parametrize(
    "env,free", [("development", False), ("production", True), ("staging", True)]
)
def test_cost_ceiling(monkeypatch, env, free):
    monkeypatch.setattr(settings, "app_env", env)
    monkeypatch.setattr(settings, "gemini_free_tier", free)
    monkeypatch.setattr(settings, "ai_daily_tokens", 100000)
    monkeypatch.setattr(settings, "ai_daily_requests", 1000)
    monkeypatch.setattr(settings, "ai_daily_cents", 1)
    for price in (0, 1000):
        monkeypatch.setattr(settings, "ai_cents_per_million", price)
        with pytest.raises(LearningError, match="budget"):
            reserve("gemini", 1001)


def test_free_tier_keeps_request_and_token_limits(monkeypatch):
    from unittest.mock import MagicMock

    from app.learning import service
    from app.models import GenerationUsage

    # Simulate a full day without changing the project ledger or contacting Gemini.
    ledger = GenerationUsage(requests=0, reserved=0, tokens=0)
    sessions = MagicMock()
    sessions.begin.return_value.__enter__.return_value.get.return_value = ledger
    monkeypatch.setattr(service, "Session", sessions)
    monkeypatch.setattr(settings, "app_env", "development")
    monkeypatch.setattr(settings, "gemini_free_tier", True)
    monkeypatch.setattr(settings, "ai_daily_cents", 0)
    monkeypatch.setattr(settings, "ai_daily_requests", 500)
    monkeypatch.setattr(settings, "ai_daily_tokens", 500 * 20096)
    for _ in range(500):
        reserve("gemini", 20096)
    assert ledger.requests == 500
    with pytest.raises(LearningError, match="budget"):
        reserve("gemini", 1)
    ledger.requests = 499
    with pytest.raises(LearningError, match="budget"):
        reserve("gemini", 1)


def test_public_cache(client, course):
    url = base + f"/snapshots/{course.snapshot.id}/visualizations"
    first = client.get(url)
    second = client.get(url)
    assert first.headers["x-cache"] == "MISS" and second.headers["x-cache"] == "HIT"
    assert first.content == second.content and "csrf" not in second.text


def test_sql_and_script_input_are_data(client, course):
    url = base + f"/me/study/{course.snapshot.id}"
    text = "'; DROP TABLE users; -- <script>alert(1)</script>"
    note = client.patch(url + "/" + next(iter(course.chapters)), json={"note": text})
    assert note.is_success and note.headers["x-content-type-options"] == "nosniff"
    assert client.get(url).json()[0]["note"] == text
    assert client.get(base + "/me/library?limit=1&offset=1").json() == []
    for path in ("/me/library", "/me/interviews"):
        for query in ("limit=101", "limit=0", "offset=-1", "offset=1%20OR%201=1"):
            assert client.get(base + path + "?" + query).status_code == 422


@pytest.mark.parametrize(
    "url",
    [
        "https://127.0.0.1/a/b",
        "https://github.com@169.254.169.254/a/b",
        "https://github.com/org/%2e%2e",
        "file:///etc/passwd",
        "https://github.com/a/repo#@internal",
        "https://github.com/a/..%2Ffoo",
    ],
)
def test_ssrf_and_traversal(client, url):
    assert client.post(base + "/analyses", json={"repository_url": url}).status_code == 422


def test_untrusted_payloads(client):
    for path in (
        "/root/file.py",
        "a/../b.py",
        "C:\\app.py",
        "src/\u202efoo.py",
        ".env.local",
        "a//b.js",
    ):
        assert classify(path) is None
    assert "abcdef" not in redact("password=abcdef")
    response = client.post(base + "/analyses", content=b"x" * 196609)
    assert response.status_code == 413
