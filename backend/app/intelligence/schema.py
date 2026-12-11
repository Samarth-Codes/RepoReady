from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field


class Evidence(BaseModel, frozen=True):
    path: str
    start_line: int = Field(ge=1)
    end_line: int = Field(ge=1)


class File(BaseModel):
    id: str
    path: str
    language: str
    module: str
    status: Literal["parsed", "partial", "unsupported", "data", "limit"]


class Symbol(BaseModel):
    id: str
    file_id: str
    parent_id: str
    name: str
    kind: str
    parameters: list[str] = []
    decorators: list[str] = []
    evidence: Evidence


class Reference(BaseModel):
    source: str
    target: str | None = None
    unresolved: str | None = None
    evidence: Evidence


class Import(Reference):
    module: str
    name: str
    alias: str
    scope: str
    type_only: bool = False
    loader: Literal["static", "require", "import"] = "static"


class Export(Reference):
    name: str
    local: str


class Call(Reference):
    expression: str


class Dependency(BaseModel):
    source: str
    target: str
    evidence: list[Evidence] = Field(min_length=1)


class Technology(BaseModel):
    name: str
    category: str
    declared: list[Evidence] = []
    referenced: list[Evidence] = []
    configured: list[Evidence] = []


class Intelligence(BaseModel):
    snapshot_id: UUID
    commit_sha: str
    files: list[File] = []
    symbols: list[Symbol] = []
    imports: list[Import] = []
    exports: list[Export] = []
    calls: list[Call] = []
    file_dependencies: list[Dependency] = []
    module_dependencies: list[Dependency] = []
    technologies: list[Technology] = []
