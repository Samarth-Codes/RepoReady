import re
from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models import JobStatus

GITHUB_REPO = re.compile(
    r"https://github\.com/([a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?)/([a-z0-9_.-]{1,104})/?",
    re.IGNORECASE | re.ASCII,
)


class AnalysisRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    repository_url: str = Field(max_length=200)

    @field_validator("repository_url")
    @classmethod
    def normalize(cls, value: str) -> str:
        match = GITHUB_REPO.fullmatch(value.strip())
        if match:
            owner, name = match.groups()
            name = name.lower().removesuffix(".git")
            if name not in {"", ".", ".."} and len(name) <= 100 and "--" not in owner:
                return f"https://github.com/{owner.lower()}/{name}"
        raise ValueError("Expected https://github.com/owner/repository")


class JobView(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    repository_id: UUID
    snapshot_id: UUID | None
    status: JobStatus
    progress: int
    stage: str
    error: str | None
    created_at: datetime
    updated_at: datetime
    started_at: datetime | None
    finished_at: datetime | None


class FileView(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    path: str
    blob_sha: str
    size_bytes: int
    category: str
    language: str
    content: str


class SnapshotView(BaseModel):
    id: UUID
    owner: str
    name: str
    github_id: int
    description: str | None
    primary_language: str | None
    size_kib: int
    default_branch: str
    commit_sha: str
    created_at: datetime
    files: list[FileView]
