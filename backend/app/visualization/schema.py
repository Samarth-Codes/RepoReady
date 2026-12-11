from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.intelligence.schema import Evidence


class FieldInfo(BaseModel):
    name: str
    type: str
    primary: bool = False
    references: str | None = None
    evidence: Evidence


class Node(BaseModel):
    id: str
    kind: Literal["architecture", "module", "package", "file", "symbol", "entity"]
    title: str
    category: str
    description: str
    evidence: list[Evidence] = Field(min_length=1)
    fields: list[FieldInfo] | None = None


class Edge(BaseModel):
    id: str
    source: str
    target: str
    type: str
    label: str
    evidence: list[Evidence] = Field(min_length=1)


class Step(BaseModel):
    id: str
    type: str
    label: str
    evidence: Evidence
    branch: Literal["main", "success", "failure"] = "main"


class Flow(BaseModel):
    id: str
    method: str
    path: str
    inference: Literal["static"] = "static"
    partial: bool
    steps: list[Step]


class Visualization(BaseModel):
    snapshot_id: UUID
    commit_sha: str
    nodes: list[Node]
    edges: list[Edge]
    flows: list[Flow]
    unresolved_imports: int
    unresolved_calls: int
