import hashlib
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from uuid import UUID

import httpx2
import pytest
from sqlalchemy import func, select

from app.database import Session
from app.models import AnalysisJob, IndexedFile, RepositorySnapshot
from app.schemas import AnalysisRequest
from app.services import github
from app.services.files import MAX_FILE_BYTES, classify, safe_text
from app.services.ingestion import candidates
from app.services.jobs import read_job, reserve_job
from app.workers.tasks import ingest_repository

BASE = "/api/v1"
SHA = "a" * 40
TREE = "b" * 40
CONTENT = b"password = 'must_disappear'\nprint('example')\n"
DIGEST = hashlib.sha1(
    b"blob " + str(len(CONTENT)).encode() + b"\0" + CONTENT, usedforsecurity=False
).hexdigest()


def entry(path="src/main.py", **overrides):
    return dict(
        {"type": "blob", "mode": "100644", "path": path, "sha": DIGEST, "size": len(CONTENT)},
        **overrides,
    )


@pytest.fixture
def upstream(monkeypatch):
    calls = []
    replies = {
        "meta": {
            "private": False,
            "visibility": "public",
            "id": 13,
            "size": 8,
            "default_branch": "release/v2",
            "description": "test",
            "language": "Python",
        },
        "commits": [{"sha": SHA, "commit": {"tree": {"sha": TREE}}}],
        "trees": {
            "sha": TREE,
            "truncated": False,
            "tree": [
                entry(),
                entry("vendor/x.py"),
                entry("../unsafe.py"),
                entry("link.py", mode="120000"),
                entry("big.py", size=MAX_FILE_BYTES + 1),
                entry("image.png"),
                entry("src/generated/a.py"),
                entry(".env"),
                entry("package-lock.json"),
                entry("data.zip"),
            ],
        },
        "blobs": CONTENT,
    }

    def handler(request):
        assert request.url.host == "api.github.com" and request.url.scheme == "https"
        path = request.url.path
        key = "meta"
        if path.endswith("/commits"):
            assert request.url.params["sha"] == "release/v2"
            key = "commits"
        elif "/git/trees/" in path:
            assert path.endswith(TREE) and request.url.params["recursive"] == "1"
            key = "trees"
        elif "/git/blobs/" in path:
            assert path.endswith(DIGEST)
            key = "blobs"
        calls.append(key)
        result = replies[key]
        if isinstance(result, httpx2.Response):
            return result
        if isinstance(result, bytes):
            return httpx2.Response(200, content=result)
        return httpx2.Response(200, json=result)

    monkeypatch.setattr(
        github, "client", lambda: httpx2.Client(transport=httpx2.MockTransport(handler))
    )
    return replies, calls


def run(payload):
    request = AnalysisRequest(**payload)
    job, created = reserve_job(request.repository_url)
    assert created
    ingest_repository.run(str(job.id))
    return read_job(job.id)


def test_snapshot_and_pinned_cache(client, payload, upstream):
    replies, calls = upstream
    first = run(payload)
    assert first.status == "completed"
    result = client.get(f"{BASE}/snapshots/{first.snapshot_id}").json()
    assert result["commit_sha"] == SHA and result["default_branch"] == "release/v2"
    assert [f["path"] for f in result["files"]] == ["src/main.py"]
    url = f"{BASE}/snapshots/{first.snapshot_id}/intelligence"
    report = client.get(url).json()
    assert report["commit_sha"] == SHA and report["snapshot_id"] == str(first.snapshot_id)
    assert report["calls"][0]["evidence"] == {"path": "src/main.py", "start_line": 2, "end_line": 2}
    assert "must_disappear" not in str(report)
    assert client.get(url).json() == report
    assert client.get(f"{BASE}/snapshots/{UUID(int=0)}/intelligence").status_code == 404
    visual = client.get(f"{BASE}/snapshots/{first.snapshot_id}/visualizations")
    assert visual.status_code == 200 and visual.json()["commit_sha"] == SHA
    assert "must_disappear" not in visual.text
    assert client.get(f"{BASE}/snapshots/{UUID(int=0)}/visualizations").status_code == 404
    with Session() as db:
        stored = db.scalar(select(IndexedFile).where(IndexedFile.snapshot_id == first.snapshot_id))
        assert stored.language == "Python" and stored.category == "source"
        assert "must_disappear" not in stored.content
        assert "[REDACTED]" in stored.content and "print" in stored.content
    second = run(payload)
    assert second.id != first.id and second.snapshot_id == first.snapshot_id
    assert calls == ["meta", "commits", "trees", "blobs", "meta", "commits"]
    replies["commits"][0]["sha"] = "c" * 40
    assert run(payload).snapshot_id != first.snapshot_id
    assert calls.count("blobs") == 2


def test_concurrent_reservations_and_dispatch(client, payload, monkeypatch):
    dispatched = []
    monkeypatch.setattr(ingest_repository, "delay", dispatched.append)
    first = client.post(BASE + "/analyses", json=payload).json()
    normalized = AnalysisRequest(**payload).repository_url
    other = client.post(BASE + "/analyses", json={"repository_url": normalized}).json()
    assert first["id"] == other["id"] and dispatched == [first["id"]]
    with ThreadPoolExecutor(4) as pool:
        results = list(pool.map(reserve_job, [normalized] * 4))
    assert all(job.id == UUID(first["id"]) and not new for job, new in results)


def test_abandoned_job_can_be_retried(payload):
    url = AnalysisRequest(**payload).repository_url
    with ThreadPoolExecutor(4) as pool:
        jobs = list(pool.map(reserve_job, [url] * 4))
    assert len({job.id for job, _ in jobs}) == 1
    assert sum(created for _, created in jobs) == 1
    old = jobs[0][0]
    with Session.begin() as db:
        db.get(AnalysisJob, old.id).updated_at = func.now() - timedelta(minutes=11)
    replacement, created = reserve_job(url)
    assert created and replacement.id != old.id
    assert read_job(old.id).status == "failed"


@pytest.mark.parametrize(
    ("key", "response", "message"),
    [
        ("meta", httpx2.Response(404), "not found"),
        ("meta", httpx2.Response(302, headers={"location": "http://127.0.0.1"}), "redirected"),
        ("meta", httpx2.Response(429, headers={"retry-after": "17"}), "17 seconds"),
        ("meta", httpx2.Response(403, headers={"x-ratelimit-reset": "2000000000"}), "UTC"),
        ("meta", {"private": True, "visibility": "private"}, "public"),
        ("meta", {"size": 60000, "private": False, "visibility": "public"}, "50 MiB"),
        ("commits", httpx2.Response(409), "empty"),
        ("commits", [], "empty"),
        ("trees", {"truncated": True}, "incomplete"),
        ("blobs", b"x" * 800, "size limit"),
        ("blobs", b"corrupt", "pinned tree"),
    ],
)
def test_ingestion_failures_are_atomic(payload, upstream, key, response, message):
    replies, calls = upstream
    replies[key] = response
    job = run(payload)
    assert job.status == "failed" and message in job.error
    assert job.snapshot_id is None and calls.count(key) == 1
    with Session() as db:
        assert not db.scalar(
            select(RepositorySnapshot).where(RepositorySnapshot.repository_id == job.repository_id)
        )


def test_transient_failures(monkeypatch):
    waits = []
    monkeypatch.setattr(github.time, "sleep", waits.append)

    def handler(request):
        if not waits:
            raise httpx2.ReadTimeout("timeout")
        if len(waits) == 1:
            return httpx2.Response(503)
        return httpx2.Response(200, content=b"ok")

    with httpx2.Client(transport=httpx2.MockTransport(handler)) as http:
        assert github.fetch(http, "/repos/example/example", 2) == b"ok"
    assert waits == [0.5, 1]


def test_limits_and_filters():
    for path in (
        "node_modules/x.js",
        "a//x.js",
        "a/../x.js",
        "/x.ts",
        "C:\\x.ts",
        "dist/a.js",
        "bundle.min.js",
        "archive.tar.gz",
        ".env.json",
        "a/\u202ex.js",
        ".git/config",
    ):
        assert classify(path) is None
    assert classify("docs/README.md") == ("documentation", "Markdown")
    assert classify("package.json") == ("manifest", "JSON")
    assert classify(".github/workflows/build.yml") == ("configuration", "YAML")
    assert safe_text(b"a\0b") is None and safe_text(b"\xff") is None
    assert safe_text(b"// Code generated by tool. DO NOT EDIT.") is None
    for rows in ([entry()] * 201, [entry(size=MAX_FILE_BYTES)] * 17, [entry()] * 10001):
        with pytest.raises(github.IngestionError):
            candidates(rows)


def test_credentials_are_never_echoed(client):
    assert "hidden" not in safe_text(b"api_key: |\n  hidden\nother: ok")
    response = client.post(
        BASE + "/analyses", json={"repository_url": "https://me:badpass@github.com/a/b"}
    )
    assert response.status_code == 422 and "badpass" not in response.text
    for secret in (
        b"ghp_12345678901234567890",
        b"Bearer abc.def",
        b"mysql://name:pw@db/test",
        b"-----BEGIN PRIVATE KEY-----\nfoo\n-----END PRIVATE KEY-----",
    ):
        assert safe_text(secret) == "[REDACTED]"
    assert client.get(f"{BASE}/snapshots/{UUID(int=0)}").status_code == 404
