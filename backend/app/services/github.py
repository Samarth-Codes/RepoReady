import hashlib
import json
import re
import time
from datetime import UTC, datetime
from urllib.parse import urlencode

import httpx2

from app.config import settings

API = "https://api.github.com"
MAX_REPO_KIB = 50 * 1024


class IngestionError(Exception):
    """Only safe, locally constructed messages may be exposed to the browser."""


def client() -> httpx2.Client:
    headers = {"User-Agent": "RepoReady/2", "Accept-Encoding": "identity"}
    if settings.github_token:
        headers["Authorization"] = "Bearer " + settings.github_token.get_secret_value()
    return httpx2.Client(
        headers=headers,
        timeout=httpx2.Timeout(12, connect=5),
        follow_redirects=False,
        trust_env=False,
    )


def rate_message(headers: httpx2.Headers) -> str:
    retry = headers.get("retry-after", "")
    reset = headers.get("x-ratelimit-reset", "")
    if retry.isdigit() and len(retry) <= 7:
        return f"GitHub rate limit reached. Retry in {int(retry)} seconds."
    if reset.isdigit() and len(reset) <= 10:
        when = datetime.fromtimestamp(int(reset), UTC)
        return f"GitHub rate limit reached. Retry after {when:%Y-%m-%d %H:%M UTC}."
    return "GitHub rate limit reached. Retry later."


def fetch(http: httpx2.Client, path: str, limit: int, *, raw=False) -> bytes:
    accept = "application/vnd.github.raw+json" if raw else "application/vnd.github+json"
    for attempt in range(3):
        try:
            with http.stream("GET", API + path, headers={"Accept": accept}) as response:
                status = response.status_code
                if status in (403, 429):
                    raise IngestionError(rate_message(response.headers))
                if status == 404:
                    raise IngestionError("Public repository or requested Git object not found.")
                if status == 409:
                    raise IngestionError("Repository is empty or has no accessible commits.")
                if status == 401:
                    raise IngestionError("GitHub rejected the configured token.")
                if status == 200:
                    if response.headers.get("content-encoding", "identity") != "identity":
                        raise IngestionError("Unexpected response encoding from GitHub.")
                    data = bytearray()
                    for chunk in response.iter_bytes():
                        if len(data) + len(chunk) > limit:
                            raise IngestionError("GitHub response exceeded the size limit.")
                        data.extend(chunk)
                    return bytes(data)
                if status not in (500, 502, 503, 504):
                    raise IngestionError("GitHub refused the request or redirected the repository.")
                if "retry-after" in response.headers:
                    raise IngestionError(rate_message(response.headers))
        except httpx2.TransportError:
            pass
        if attempt < 2:
            time.sleep(0.5 * 2**attempt)
    raise IngestionError("GitHub is temporarily unreachable. Retry later.")


def sha(value: str) -> str:
    if not re.fullmatch("[a-f0-9]{40}", value):
        raise IngestionError("GitHub returned an invalid object identifier.")
    return value


def resolve(http: httpx2.Client, root: str) -> tuple[dict, str, str]:
    meta = json.loads(fetch(http, root, 256 * 1024))
    if meta.get("private") is not False or meta.get("visibility") != "public":
        raise IngestionError("Only public GitHub repositories are supported.")
    if meta["size"] > MAX_REPO_KIB:
        raise IngestionError("Repository exceeds the 50 MiB size limit.")
    branch = meta.get("default_branch")
    if not branch:
        raise IngestionError("Repository has no default branch.")
    query = urlencode({"sha": branch, "per_page": 1})
    commits = json.loads(fetch(http, f"{root}/commits?{query}", 256 * 1024))
    if not commits:
        raise IngestionError("Repository is empty.")
    commit = commits[0]
    return meta, sha(commit["sha"]), sha(commit["commit"]["tree"]["sha"])


def tree(http: httpx2.Client, root: str, tree_sha: str) -> list[dict]:
    result = json.loads(fetch(http, f"{root}/git/trees/{tree_sha}?recursive=1", 5 * 1024 * 1024))
    if result["truncated"] or result["sha"] != tree_sha:
        raise IngestionError("GitHub returned an incomplete repository tree.")
    return result["tree"]


def blob(http: httpx2.Client, root: str, digest: str, size: int) -> bytes:
    data = fetch(http, f"{root}/git/blobs/{sha(digest)}", size, raw=True)
    # Git object identity includes the type and byte length.
    actual = hashlib.sha1(f"blob {len(data)}\0".encode() + data, usedforsecurity=False)
    if len(data) != size or actual.hexdigest() != digest:
        raise IngestionError("GitHub file did not match the pinned tree.")
    return data
