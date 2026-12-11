import json
import time
from uuid import UUID

from celery import Celery
from celery.exceptions import SoftTimeLimitExceeded
from sqlalchemy import func

from app.config import settings
from app.models import JobStatus
from app.ops import logger, record
from app.services.github import IngestionError
from app.services.ingestion import ingest
from app.services.jobs import fail_job, transition

celery = Celery("repoready", broker=str(settings.redis_url))
celery.conf.update(
    task_ignore_result=True,
    task_serializer="json",
    accept_content=["json"],
    task_publish_retry=False,
    broker_transport_options={"socket_connect_timeout": 2, "socket_timeout": 3},
    worker_prefetch_multiplier=1,
)


@celery.task(name="repoready.ingest_repository", soft_time_limit=300, time_limit=330)
def ingest_repository(identifier: str) -> None:
    job_id = UUID(identifier)
    if not transition(
        job_id,
        JobStatus.QUEUED,
        status=JobStatus.RUNNING,
        progress=5,
        stage="Resolving public repository",
        started_at=func.now(),
    ):
        return
    failed = True
    start = time.monotonic()
    try:
        ingest(job_id)
        failed = False
    except IngestionError as exc:
        fail_job(job_id, JobStatus.RUNNING, str(exc))
    except SoftTimeLimitExceeded:
        fail_job(job_id, JobStatus.RUNNING, "Repository ingestion timed out.")
    except Exception:
        fail_job(job_id, JobStatus.RUNNING, "Repository ingestion failed.")
        # Exceptions may contain request headers, upstream content or SQL parameters.
        raise RuntimeError("Repository ingestion failed.") from None

    finally:
        ms = round((time.monotonic() - start) * 1000)
        record(analyses=1, analysis_ms=ms, analysis_failures=int(failed))
        logger.info(json.dumps(dict(event="analysis", ms=ms, failed=failed)))
