from uuid import UUID

from sqlalchemy import func, select

from app.database import Session
from app.models import AnalysisJob, IndexedFile, JobStatus, Repository, RepositorySnapshot
from app.ops import record
from app.services import files, github
from app.services.github import IngestionError
from app.services.jobs import transition


def candidates(entries: list[dict]) -> list[tuple[dict, str, str]]:
    if len(entries) > files.MAX_ENTRIES:
        raise IngestionError("Repository tree exceeds 10,000 entries.")
    selected = []
    total = 0
    for item in entries:
        if item["type"] != "blob" or item["mode"] not in {"100644", "100755"}:
            continue
        classification = files.classify(item["path"])
        if not classification or not 0 <= item["size"] <= files.MAX_FILE_BYTES:
            continue
        total += item["size"]
        selected.append((item, *classification))
        if total > files.MAX_TOTAL_BYTES or len(selected) > files.MAX_FILES:
            raise IngestionError("Repository exceeds the 200 file or 4 MiB indexing limit.")
    return selected


def ingest(job_id: UUID) -> None:
    with Session() as db:
        repo = db.scalar(select(Repository).join(AnalysisJob).where(AnalysisJob.id == job_id))
        root = f"/repos/{repo.owner}/{repo.name}"
    with github.client() as http:
        meta, commit, tree_sha = github.resolve(http, root)
        with Session() as db:
            cached = db.scalar(
                select(RepositorySnapshot).where(
                    RepositorySnapshot.repository_id == repo.id,
                    RepositorySnapshot.commit_sha == commit,
                    RepositorySnapshot.github_id == meta["id"],
                )
            )
        record(**{"commit_hit" if cached else "commit_miss": 1})
        if cached:
            transition(
                job_id,
                JobStatus.RUNNING,
                status=JobStatus.COMPLETED,
                snapshot_id=cached.id,
                progress=100,
                stage="Reused indexed commit",
                finished_at=func.now(),
            )
            return

        if not transition(job_id, JobStatus.RUNNING, progress=20, stage="Reading repository tree"):
            return
        selected = candidates(github.tree(http, root, tree_sha))
        indexed = []
        for index, (item, category, language) in enumerate(selected):
            if not transition(
                job_id,
                JobStatus.RUNNING,
                progress=25 + index * 70 // len(selected),
                stage=f"Reading file {index + 1} of {len(selected)}",
            ):
                return
            data = github.blob(http, root, item["sha"], item["size"])
            content = files.safe_text(data)
            if content is not None:
                indexed.append(
                    IndexedFile(
                        path=item["path"],
                        blob_sha=item["sha"],
                        size_bytes=item["size"],
                        category=category,
                        language=language,
                        content=content,
                    )
                )

    # A cancelled or failed job must never expose a partial snapshot.
    with Session.begin() as db:
        job = db.get(AnalysisJob, job_id, with_for_update=True)
        if job.status != JobStatus.RUNNING:
            return
        snapshot = RepositorySnapshot(
            repository_id=repo.id,
            commit_sha=commit,
            github_id=meta["id"],
            default_branch=files.redact(meta["default_branch"]),
            description=files.redact(meta.get("description") or ""),
            size_kib=meta["size"],
            primary_language=meta.get("language"),
        )
        db.add(snapshot)
        db.flush()
        for entry in indexed:
            entry.snapshot_id = snapshot.id
        db.add_all(indexed)
        job.snapshot_id = snapshot.id
        job.status = JobStatus.COMPLETED
        job.stage = "Snapshot ready"
        job.progress = 100
        job.finished_at = func.now()
