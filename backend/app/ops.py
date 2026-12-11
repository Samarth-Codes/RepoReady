"""Shared counters, admission control and bounded public response caching."""

import hashlib
import json
import logging
import secrets
import time
from contextlib import contextmanager

from fastapi import HTTPException, Request, Response
from redis import Redis, RedisError
from starlette.concurrency import run_in_threadpool
from starlette.responses import JSONResponse

from app.config import settings

store = Redis.from_url(str(settings.redis_url), socket_connect_timeout=1, socket_timeout=2)
logger = logging.getLogger("repoready")
logger.setLevel(logging.INFO)
if not logger.handlers:
    logger.addHandler(logging.StreamHandler())
logger.propagate = False
METRICS = "rr:ops:v1"
WINDOW = """
local n=redis.call('INCR',KEYS[1])
if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end
return n
"""


def record(**values):
    try:
        with store.pipeline(transaction=False) as pipe:
            for key, value in values.items():
                pipe.hincrby(METRICS, key, int(value))
            pipe.execute()
    except RedisError:
        pass


def quota(bucket, identity, limit, period=86400):
    stamp = int(time.time())
    key = f"rr:limit:{bucket}:{identity}:{stamp // period}"
    if store.eval(WINDOW, 1, key, period + 1) > limit:
        raise HTTPException(
            429, "Request limit reached.", headers={"Retry-After": str(period - stamp % period)}
        )


def charge(request, uid):
    if getattr(request.state, "charged", False):
        return
    quota("account", uid, settings.account_rpm, 60)
    route = request.scope["route"].path
    if request.method == "POST":
        if route.endswith("/analyses"):
            quota("analysis", uid, settings.user_analyses)
        elif "/course/" in route or route.endswith("/answers"):
            quota("learning", uid, settings.user_learning)
        elif route.endswith("/sessions"):
            quota("sessions", uid, settings.user_interviews)
    request.state.charged = True


@contextmanager
def slots(name, count, ttl):
    for idx in range(count):
        lock = store.lock(f"rr:slots:{name}:{idx}", timeout=ttl, blocking=False)
        if lock.acquire():
            try:
                yield
            finally:
                try:
                    lock.release()
                except RedisError:
                    pass
            return
    raise HTTPException(503, "Service busy. Retry shortly.", headers={"Retry-After": "5"})


def projection(kind, snapshot_id, build):
    # Only immutable public GET results can enter this namespace.
    key = f"rr:public:v1:{kind}:{snapshot_id}"

    def response(data, hit):
        record(**{"projection_hit" if hit else "projection_miss": 1})
        return Response(
            data, media_type="application/json", headers={"X-Cache": "HIT" if hit else "MISS"}
        )

    value = store.get(key)
    if value is not None:
        return response(value, True)
    with store.lock(key + ":lock", timeout=120, blocking_timeout=5):
        value = store.get(key)
        if value is not None:
            return response(value, True)
        with slots("projection", settings.projection_concurrency, 120):
            value = build().model_dump_json().encode()
        if len(value) <= 2 * 1024 * 1024:
            store.setex(key, settings.cache_seconds, value)
        return response(value, False)


def metrics(request: Request):
    secret = settings.metrics_token
    supplied = request.headers.get("authorization", "")
    if (
        not secret
        or not supplied.isascii()
        or not secrets.compare_digest(supplied, "Bearer " + secret.get_secret_value())
    ):
        raise HTTPException(404)
    data = {k.decode(): int(v) for k, v in store.hgetall(METRICS).items()}
    data["queue_depth"] = store.llen("celery")
    for prefix in ("projection", "lesson", "commit"):
        hits = data.get(prefix + "_hit", 0)
        data[prefix + "_hit_rate"] = hits / max(1, hits + data.get(prefix + "_miss", 0))
    return JSONResponse(data, headers={"Cache-Control": "no-store"})


class Guard:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        start = time.monotonic()
        status = 500

        async def output(message):
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
                message["headers"].extend(
                    [(b"x-content-type-options", b"nosniff"), (b"referrer-policy", b"no-referrer")]
                )
            await send(message)

        try:
            if scope["path"] not in ("/api/v1/health", "/api/v1/ready"):
                peer = (scope.get("client") or ("unknown",))[0]
                ident = hashlib.sha256(peer.encode()).hexdigest()
                try:
                    await run_in_threadpool(quota, "peer", ident, settings.ip_rpm, 60)
                    if scope["path"] == "/api/v1/auth/github":
                        await run_in_threadpool(quota, "oauth", ident, 10, 60)
                except HTTPException as exc:
                    return await JSONResponse(
                        {"detail": exc.detail}, exc.status_code, headers=exc.headers
                    )(scope, receive, output)
                except RedisError:
                    return await JSONResponse({"detail": "Limits unavailable"}, 503)(
                        scope, receive, output
                    )
            if scope["method"] in {"POST", "PATCH", "PUT", "DELETE"}:
                body = bytearray()
                while True:
                    msg = await receive()
                    if msg["type"] == "http.disconnect":
                        return
                    body.extend(msg.get("body", b""))
                    if len(body) > 196608:
                        return await JSONResponse({"detail": "Payload too large"}, 413)(
                            scope, receive, output
                        )
                    if not msg.get("more_body"):
                        break

                async def replay():
                    return {"type": "http.request", "body": bytes(body), "more_body": False}

                return await self.app(scope, replay, output)
            return await self.app(scope, receive, output)
        finally:
            ms = round((time.monotonic() - start) * 1000)
            path = getattr(scope.get("route"), "path", "unmatched")
            logger.info(json.dumps(dict(event="api", route=path, status=status, ms=ms)))
            await run_in_threadpool(
                record,
                api_requests=1,
                api_ms=ms,
                api_over_250ms=int(ms > 250),
                api_over_1s=int(ms > 1000),
                errors=int(status >= 400),
                server_errors=int(status >= 500),
                throttled=int(status == 429),
            )
