import asyncio
from ipaddress import ip_address
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import JSONResponse, StreamingResponse
from kombu.exceptions import OperationalError
from redis import Redis, RedisError
from sqlalchemy import select, text
from sqlalchemy.exc import SQLAlchemyError

from app.api.auth import Principal, cookie, require
from app.config import settings
from app.database import Session, engine
from app.intelligence.graph import analyze
from app.intelligence.schema import Intelligence
from app.interview import sessions
from app.interview.questions import bank
from app.interview.schema import Bank, SessionView, Start, Submission
from app.learning.context import Course
from app.learning.providers import LearningError
from app.learning.schema import Generate, Result, Roadmap
from app.learning.service import chapter
from app.models import IndexedFile, JobStatus, Repository, RepositorySnapshot
from app.ops import projection, record
from app.schemas import AnalysisRequest, JobView, SnapshotView
from app.services.jobs import QueueFull, fail_job, read_job, reserve_job
from app.visualization.graph import visualize
from app.visualization.schema import Visualization
from app.workers.tasks import ingest_repository

router = APIRouter(prefix="/api/v1")
broker = Redis.from_url(str(settings.redis_url), socket_connect_timeout=2, socket_timeout=2)


@router.get("/health")
def health():
    return {"status": "ok"}


@router.get("/ready")
def ready():
    try:
        with engine.connect() as db:
            db.execute(text("SELECT snapshot_id FROM indexed_files LIMIT 0"))
        broker.ping()
    except (SQLAlchemyError, RedisError):
        return JSONResponse({"status": "unavailable"}, status_code=503)
    return {"status": "ready"}


def local_development(request: Request) -> bool:
    if settings.app_env != "development" or not request.client:
        return False
    if request.url.hostname not in {"localhost", "127.0.0.1", "::1"}:
        return False
    origin = request.headers.get("origin")
    if (
        origin
        and origin not in settings.allowed_frontend_origins
        and origin != str(request.base_url).rstrip("/")
    ):
        return False
    try:
        peer = ip_address(request.client.host)
    except ValueError:
        return False
    return peer.is_loopback or peer == settings.development_gateway


def submission_access(request: Request, response: Response):
    if not local_development(request) or cookie() in request.cookies:
        if (
            settings.app_env == "development" and not local_development(request)
        ) or not request.cookies.get(cookie()):
            raise HTTPException(403, "Submission access denied.")
        require(request, response)


@router.post("/analyses", status_code=202, dependencies=[Depends(submission_access)])
def submit(payload: AnalysisRequest, request: Request) -> JobView:
    try:
        job, created = reserve_job(payload.repository_url)
    except QueueFull:
        record(queue_rejected=1)
        raise HTTPException(503, "Analysis queue full.", headers={"Retry-After": "15"}) from None
    if not created:
        record(deduplicated=1)
        return job
    try:
        ingest_repository.delay(str(job.id))
    except (OperationalError, RedisError, OSError) as exc:
        fail_job(job.id, JobStatus.QUEUED, "Worker queue unavailable")
        raise HTTPException(
            503, {"message": "Worker queue unavailable", "id": str(job.id)}
        ) from exc
    return job


@router.get("/snapshots/{id}")
def snapshot(id: UUID) -> SnapshotView:
    with Session() as db:
        row = db.execute(
            select(RepositorySnapshot, Repository)
            .join(Repository)
            .where(RepositorySnapshot.id == id, RepositorySnapshot.github_id.is_not(None))
        ).first()
        if not row:
            raise HTTPException(404, "Snapshot not found")
        item, repo = row
        files = db.scalars(
            select(IndexedFile).where(IndexedFile.snapshot_id == id).order_by(IndexedFile.path)
        ).all()
        return SnapshotView(
            id=id,
            owner=repo.owner,
            name=repo.name,
            github_id=item.github_id,
            description=item.description,
            default_branch=item.default_branch,
            size_kib=item.size_kib,
            primary_language=item.primary_language,
            commit_sha=item.commit_sha,
            created_at=item.created_at,
            files=files,
        )


@router.get("/snapshots/{id}/intelligence")
def intelligence(id: UUID) -> Intelligence:
    return projection("intelligence", id, lambda: analyze(snapshot(id)))


@router.get("/snapshots/{id}/visualizations")
def visualizations(id: UUID) -> Visualization:
    return projection("visualizations", id, lambda: visualize(snapshot(id)))


def course_for(id: UUID):
    item = snapshot(id)
    result = projection("visualizations", id, lambda: visualize(item))
    graph = Visualization.model_validate_json(result.body)
    return Course(item, settings.ai_provider, graph)


@router.get("/snapshots/{id}/course")
def roadmap(id: UUID) -> Roadmap:
    return course_for(id).roadmap


@router.post("/snapshots/{id}/course/{chapter_id}", dependencies=[Depends(submission_access)])
def learn(id: UUID, chapter_id: str, payload: Generate, request: Request) -> Result:
    try:
        return chapter(course_for(id), chapter_id, payload.goal)
    except LearningError as exc:
        raise HTTPException(exc.status, str(exc)) from None


def local_interview(request: Request, response: Response):
    if not local_development(request):
        if settings.app_env == "development" or not request.cookies.get(cookie()):
            raise HTTPException(403, "Interview access denied.")
        require(request, response)
    response.headers["Cache-Control"] = "no-store"


interviews = APIRouter(prefix="/snapshots/{id}/interview", dependencies=[Depends(local_interview)])


@interviews.get("")
def interview_bank(id: UUID) -> Bank:
    return bank(course_for(id))


def interview_action(action, *args):
    try:
        return sessions.available(action, *args)
    except LearningError as exc:
        raise HTTPException(exc.status, str(exc)) from None


@interviews.post("/sessions", status_code=201)
def start_interview(id: UUID, payload: Start, session: Principal) -> SessionView:
    return interview_action(sessions.start, interview_bank(id), payload, session.user_id)


@interviews.get("/sessions/{sid}")
def resume_interview(id: UUID, sid: UUID, session: Principal) -> SessionView:
    return sessions.view(interview_action(sessions.read, id, sid, session.user_id))


@interviews.post("/sessions/{sid}/answers")
def answer_interview(id: UUID, sid: UUID, payload: Submission, session: Principal) -> SessionView:
    return interview_action(sessions.submit, id, sid, payload, session.user_id)


router.include_router(interviews)


@router.get("/analyses/{id}")
def get_job(id: UUID) -> JobView:
    job = read_job(id)
    if not job:
        raise HTTPException(404, "Analysis job not found")
    return job


@router.get(
    "/analyses/{id}/events",
    response_class=StreamingResponse,
    responses={200: {"content": {"text/event-stream": {}}}},
)
def events(id: UUID, request: Request):
    first = get_job(id)

    async def stream():
        current = first
        last = None
        idle = 0
        for _ in range(2400):
            if not current or await request.is_disconnected():
                return
            if current != last:
                yield f"event: progress\ndata: {current.model_dump_json()}\n\n"
                last = current
                idle = 0
            if current.status not in {JobStatus.RUNNING, JobStatus.QUEUED}:
                return
            if idle >= 60:
                yield ": keep-alive\n\n"
                idle = 0
            await asyncio.sleep(0.25)
            idle += 1
            current = await asyncio.to_thread(read_job, id)

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
