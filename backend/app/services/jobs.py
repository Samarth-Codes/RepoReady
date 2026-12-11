from datetime import timedelta
from uuid import UUID

from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert

from app.config import settings
from app.database import Session
from app.models import AnalysisJob, JobStatus, Repository
from app.schemas import JobView


class QueueFull(Exception):
    pass


def reserve_job(repository_url: str) -> tuple[JobView, bool]:
    owner, name = repository_url.rsplit("/", 2)[1:]
    with Session.begin() as db:
        # Serialize the short capacity check and insert across API processes.
        db.execute(select(func.pg_advisory_xact_lock(714008)))
        statement = insert(Repository).values(owner=owner, name=name)
        repository_id = db.scalar(
            statement.on_conflict_do_update(
                constraint="uq_repository_identity", set_={"name": statement.excluded.name}
            ).returning(Repository.id)
        )
        # The upsert holds the repository row lock through commit, serializing submissions.
        # Release abandoned reservations after twice the worker's soft deadline.
        db.execute(
            update(AnalysisJob)
            .where(
                AnalysisJob.status.in_([JobStatus.QUEUED, JobStatus.RUNNING]),
                AnalysisJob.updated_at < func.now() - timedelta(minutes=10),
            )
            .values(
                status=JobStatus.FAILED,
                stage="Failed",
                error="Ingestion expired.",
                finished_at=func.now(),
            )
        )
        active = db.scalar(
            select(AnalysisJob).where(
                AnalysisJob.repository_id == repository_id,
                AnalysisJob.status.in_([JobStatus.QUEUED, JobStatus.RUNNING]),
            )
        )
        if active:
            return JobView.model_validate(active), False
        count = db.scalar(
            select(func.count())
            .select_from(AnalysisJob)
            .where(AnalysisJob.status.in_([JobStatus.QUEUED, JobStatus.RUNNING]))
        )
        if count >= settings.queue_capacity:
            raise QueueFull
        job = AnalysisJob(repository_id=repository_id)
        db.add(job)
        db.flush()
        return JobView.model_validate(job), True


def read_job(job_id: UUID) -> JobView | None:
    with Session() as db:
        job = db.get(AnalysisJob, job_id)
        return JobView.model_validate(job) if job else None


def transition(job_id: UUID, expected: JobStatus, **changes: object) -> bool:
    # A duplicate delivery or late update cannot overwrite a terminal job.
    with Session.begin() as db:
        changed = db.scalar(
            update(AnalysisJob)
            .where(AnalysisJob.id == job_id, AnalysisJob.status == expected)
            .values(**changes)
            .returning(AnalysisJob.id)
        )
        return changed is not None


def fail_job(job_id: UUID, expected: JobStatus, error: str) -> bool:
    return transition(
        job_id,
        expected,
        status=JobStatus.FAILED,
        stage="Failed",
        error=error,
        finished_at=func.now(),
    )
