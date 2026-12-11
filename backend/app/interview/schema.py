from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, Field, StringConstraints

from app.learning.schema import Fact, Sentence, Strict

Difficulty = Literal["Beginner", "Intermediate", "Advanced"]
Mode = Literal["practice", "mock"]


class Question(BaseModel):
    id: str
    category: str
    difficulty: Difficulty
    prompt: str
    expected_concepts: list[str]
    reference_answer: str
    chapter_id: str
    chapter_title: str
    fact: Fact
    follow_up: bool = False


class Bank(BaseModel):
    snapshot_id: UUID
    repository: str
    provider: str
    questions: list[Question]


class Start(Strict):
    mode: Mode
    question_id: str = Field(pattern=r"^[0-9a-f]{32}$")


class Submission(Strict):
    question_id: str = Field(pattern=r"^[0-9a-f]{32}$")
    answer: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1600)]


class Rubric(Strict):
    correctness: Literal["supported", "partial", "unsupported"]
    clarity: Literal["clear", "needs detail", "unclear"]
    covered: list[int] = Field(max_length=8)
    unsupported_claims: list[Sentence] = Field(max_length=4)
    feedback: Sentence


class Assessment(BaseModel):
    label: str = "Educational assessment"
    correctness: str
    clarity: str
    completeness: int
    missing_concepts: list[str]
    unsupported_claims: list[str]
    feedback: str
    improved_answer: str
    revision_topics: list[str]


class Turn(BaseModel):
    question: Question
    answer: str
    assessment: Assessment


class Session(BaseModel):
    id: UUID
    snapshot_id: UUID
    mode: Mode
    provider: str
    history: list[Turn] = []
    pending: list[Question]
    attempts: int = 0


class SessionView(BaseModel):
    id: UUID
    snapshot_id: UUID
    mode: Mode
    provider: str
    current: Question | None
    history: list[Turn]
    remaining: int
    attempts_left: int
