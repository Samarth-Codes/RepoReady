"""Simulated network boundary. No sockets leave the isolated benchmark network."""

import hashlib
import time

import httpx2

from app.services import github
from app.workers.tasks import celery as celery


def gitsha(data):
    return hashlib.sha1(f"blob {len(data)}\0".encode() + data, usedforsecurity=False).hexdigest()


sources = {}
tree = []
for i in range(8):
    source = "".join(
        f"export function task{i}_{j}(x) {{ return x + {j}; }}\n" for j in range(48)
    ).encode()
    sha = gitsha(source)
    sources[sha] = source
    tree.append(dict(type="blob", mode="100644", path=f"src/unit{i}.ts", sha=sha, size=len(source)))


def respond(request):
    time.sleep(0.02)
    path = request.url.path
    root = "/".join(path.split("/")[:4])
    assert root.startswith("/repos/synthetic/")
    digest = hashlib.sha256(root.encode()).hexdigest()
    if path == root:
        return httpx2.Response(
            200,
            json=dict(
                id=int(digest[:12], 16),
                private=False,
                visibility="public",
                default_branch="main",
                size=20,
                language="TypeScript",
            ),
        )
    if path.endswith("/commits"):
        return httpx2.Response(
            200, json=[dict(sha=digest[:40], commit={"tree": {"sha": "a" * 40}})]
        )
    if "/git/trees/" in path:
        return httpx2.Response(200, json=dict(sha="a" * 40, truncated=False, tree=tree))
    return httpx2.Response(200, content=sources[path.split("/")[-1]])


github.client = lambda: httpx2.Client(transport=httpx2.MockTransport(respond))
