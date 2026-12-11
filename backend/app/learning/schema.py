from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.intelligence.schema import Evidence

Goal = Literal["orientation", "implementation", "revision"]
Sentence = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=800)]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Card(Strict):
    question: Sentence
    answer: Sentence


class Lesson(Strict):
    beginner: Sentence
    technical: Sentence
    implementation: Sentence
    summary: Sentence
    checks: list[Card] = Field(min_length=1, max_length=3)
    possible_rationale: Sentence
    advantage: Sentence
    disadvantage: Sentence
    alternative: Sentence
    quick_note: Sentence
    detailed_note: Sentence
    term: Sentence
    definition: Sentence
    flashcards: list[Card] = Field(min_length=1, max_length=4)
    citations: list[str] = Field(min_length=1, max_length=6)


class Chapter(BaseModel):
    id: str
    title: str
    objectives: list[str]
    prerequisites: list[str]
    evidence: Evidence


class Roadmap(BaseModel):
    snapshot_id: UUID
    commit_sha: str
    repository: str
    provider: str
    chapters: list[Chapter]


class Fact(BaseModel):
    source: str
    relationship: str
    target: str
    evidence: Evidence
    excerpt: str


class Context(BaseModel):
    chapter: Chapter
    goal: Goal
    facts: dict[str, Fact]


class Usage(BaseModel):
    requests: int
    tokens: int
    estimated: bool


class Result(BaseModel):
    snapshot_id: UUID
    commit_sha: str
    provider: str
    cached: bool
    usage: Usage
    goal: Goal
    chapter: Chapter
    facts: dict[str, Fact]
    documentation: Fact | None
    lesson: Lesson


class Generate(Strict):
    goal: Goal = "orientation"
