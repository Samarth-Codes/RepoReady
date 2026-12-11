import hashlib
import re
import time
from datetime import UTC, datetime

from redis import Redis, RedisError
from sqlalchemy.dialects.postgresql import insert

from app.config import settings
from app.database import Session
from app.learning.context import INJECTION, Course
from app.learning.providers import PROVIDERS, LearningError, Retryable, request_body
from app.learning.schema import Lesson, Result, Usage
from app.models import GenerationUsage
from app.ops import record, slots
from app.services.files import SECRET

cache = Redis.from_url(str(settings.redis_url), socket_timeout=3, socket_connect_timeout=2)
UNSAFE = re.compile(
    r"https?://|<[/!]?[a-z][^>]*>|(?:[A-Za-z0-9_-]+/)*[\w.-]+\.[a-z]{1,8}:\d+|"
    r"\b(?:line|lines)\s+\d+|\b(?:developer|author|team|maintainer)s?\s+"
    r"(?:chose|decided|wanted|intended|used|selected|designed)\b",
    re.I,
)


def validate(raw, context):
    try:
        lesson = Lesson.model_validate_json(raw)
    except ValueError:
        raise LearningError(502, "Invalid lesson structure.") from None
    refs = lesson.citations
    if "E1" not in refs or len(set(refs)) != len(refs) or not set(refs) <= context.facts.keys():
        raise LearningError(502, "Unsupported source reference.")
    prose = lesson.model_dump_json(exclude={"citations"})
    if (
        INJECTION.search(prose)
        or SECRET.search(prose)
        or UNSAFE.search(prose)
        or any(key not in context.facts for key in re.findall(r"\bE\d+\b", prose))
    ):
        raise LearningError(502, "Unsupported lesson content.")
    return lesson


def reserve(provider, amount):
    # Commit before I/O. Failed and interrupted attempts keep their reservation.
    day = datetime.now(UTC).date()
    requests = settings.ai_daily_requests
    tokens = settings.ai_daily_tokens
    # An operator-confirmed, unbilled local project has no dollar conversion.
    if provider == "gemini" and not (
        settings.app_env == "development" and settings.gemini_free_tier
    ):
        # Operator sets an upper bound on cents per million billable tokens.
        price = settings.ai_cents_per_million
        ceiling = settings.ai_daily_cents * 1_000_000 // price if price else 0
        tokens = min(tokens, ceiling)
    if provider == "mock":
        requests = requests or 10000
        tokens = tokens or 100000000
    with Session.begin() as db:
        db.execute(
            insert(GenerationUsage)
            .values(day=day, provider=provider, requests=0, tokens=0, reserved=0)
            .on_conflict_do_nothing()
        )
        usage = db.get(GenerationUsage, (day, provider), with_for_update=True)
        if usage.requests >= requests or usage.reserved + usage.tokens + amount > tokens:
            raise LearningError(429, "Daily generation budget exhausted or disabled.")
        usage.requests += 1
        usage.reserved += amount
    return day


def settle(day, provider, amount, actual):
    with Session.begin() as db:
        usage = db.get(GenerationUsage, (day, provider), with_for_update=True)
        usage.reserved -= amount
        usage.tokens += actual


def generate(provider, context, payload, *, validator=validate, retries=None):
    if provider.name == "gemini" and not settings.ai_api_key:
        raise LearningError(503, "Gemini is not configured.")
    if len(payload) > settings.ai_max_input_tokens:
        raise LearningError(413, "Context exceeds the configured input limit.")
    maximum = len(payload) + settings.ai_max_output_tokens
    attempts = settings.ai_retries if retries is None else retries
    for attempt in range(attempts + 1):
        try:
            with slots("provider", settings.provider_concurrency, settings.ai_timeout * 4 + 30):
                day = reserve(provider.name, maximum)
                record(ai_attempts=1, ai_reserved_tokens=maximum)
                reply = provider.generate(context, payload)
        except Retryable:
            if attempt == attempts:
                raise LearningError(503, "Generation temporarily unavailable.") from None
            time.sleep(0.25 * 2**attempt)
            continue
        output = len(reply.body.encode())
        if provider.name == "mock" and output > settings.ai_max_output_tokens:
            raise LearningError(413, "Mock output exceeds the configured limit.")
        actual = reply.tokens or (len(payload) + output if provider.name == "mock" else maximum)
        settle(day, provider.name, maximum, actual)
        record(ai_tokens=actual, ai_success=1)
        lesson = validator(reply.body, context)
        return lesson, Usage(requests=attempt + 1, tokens=actual, estimated=reply.tokens is None)


def chapter(course: Course, chapter_id, goal):
    if chapter_id not in course.chapters:
        raise LearningError(404, "Chapter not found.")
    provider = PROVIDERS[settings.ai_provider]()
    context = course.context(chapter_id, goal)
    payload = request_body(context)
    snap = course.snapshot
    key = (
        "lesson:v1:"
        + hashlib.sha256(
            f"{snap.github_id}:{snap.commit_sha}:{provider.name}:{provider.model}:".encode()
            + payload
        ).hexdigest()
    )
    try:
        with cache.lock(key + ":lock", timeout=600, blocking_timeout=4):
            cached = cache.get(key)
            record(**{"lesson_hit" if cached else "lesson_miss": 1})
            if cached:
                lesson = validate(cached, context)
                usage = Usage(requests=0, tokens=0, estimated=False)
            else:
                lesson, usage = generate(provider, context, payload)
                cache.setex(key, 604800, lesson.model_dump_json())
    except RedisError:
        raise LearningError(503, "Lesson cache busy or unavailable. Try again shortly.") from None
    return Result(
        snapshot_id=snap.id,
        commit_sha=snap.commit_sha,
        provider=provider.name,
        chapter=context.chapter,
        goal=goal,
        cached=bool(cached),
        lesson=lesson,
        usage=usage,
        facts=context.facts,
        documentation=course.documentation(context),
    )
