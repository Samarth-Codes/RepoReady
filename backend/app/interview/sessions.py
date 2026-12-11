"""Persistent, owner-scoped interviews with a bounded answer window."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

from redis import RedisError
from sqlalchemy import select, update

from app.api.personal import save
from app.config import settings
from app.database import Session as Database
from app.intelligence.parser import identity
from app.interview.evaluation import assess
from app.interview.schema import Bank, Question, Session, SessionView, Start, Submission, Turn
from app.learning.providers import LearningError
from app.learning.service import cache
from app.models import InterviewRecord
from app.services.files import redact

TTL = 3600
LIMIT = 8


def view(session):
    current = session.pending[0] if session.pending else None
    return SessionView(
        id=session.id,
        snapshot_id=session.snapshot_id,
        mode=session.mode,
        provider=session.provider,
        history=session.history,
        remaining=len(session.pending),
        attempts_left=LIMIT - session.attempts,
        current=current.model_copy(update={"expected_concepts": [], "reference_answer": ""})
        if current
        else None,
    )


def key(sid):
    return f"interview:v1:{sid}"


def start(bank: Bank, payload: Start, owner):
    first = next((q for q in bank.questions if q.id == payload.question_id), None)
    if not first:
        raise LearningError(404, "Question not found.")
    pending = [first]
    if payload.mode == "mock":
        others = [
            q for q in bank.questions if q.difficulty == first.difficulty and q.id != first.id
        ]
        pending.extend(others[:3])
    session = Session(
        id=uuid4(),
        snapshot_id=bank.snapshot_id,
        mode=payload.mode,
        provider=bank.provider,
        pending=pending,
    )
    with Database.begin() as db:
        save(db, owner, bank.snapshot_id)
        db.add(
            InterviewRecord(
                id=session.id,
                user_id=owner,
                snapshot_id=bank.snapshot_id,
                data=session.model_dump(mode="json"),
            )
        )
    return view(session)


def owned(snapshot_id, sid, owner):
    return (
        InterviewRecord.id == sid,
        InterviewRecord.snapshot_id == snapshot_id,
        InterviewRecord.user_id == owner,
    )


def read(snapshot_id, sid, owner):
    with Database() as db:
        row = db.scalar(select(InterviewRecord).where(*owned(snapshot_id, sid, owner)))
        if not row:
            raise LearningError(404, "Interview unavailable.")
        session = Session.model_validate(row.data)
        if row.created_at + timedelta(seconds=TTL) <= datetime.now(UTC):
            session.pending = []
    return session


def write(session, owner):
    with Database.begin() as db:
        if not db.execute(
            update(InterviewRecord)
            .where(*owned(session.snapshot_id, session.id, owner))
            .values(data=session.model_dump(mode="json"))
        ).rowcount:
            raise LearningError(404, "Interview unavailable.")


def follow_up(turn: Turn) -> Question:
    q = turn.question
    result = turn.assessment
    if result.unsupported_claims:
        task = "Which part of your previous answer can the cited source actually establish?"
        concept = "evidence"
        answer = (
            "The evidence establishes the static link only. Outcomes require separate measurements."
        )
    elif result.missing_concepts:
        concept = result.missing_concepts[0]
        task = f"Your answer left a gap around {concept}. How does it relate to the cited code?"
        answer = q.reference_answer
    else:
        concept = "verification"
        task = "What verification would challenge your explanation if the code changed?"
        answer = (
            "For verification, check the cited location and reproduce the behavior with a test."
        )
    f = q.fact
    fact = f"{f.source} {f.relationship} {f.target}."
    return q.model_copy(
        update={
            "id": identity(q.id, "follow", concept),
            "prompt": f"{task} Focus on {f.source} and {f.target}.",
            "reference_answer": answer if answer == q.reference_answer else f"{fact} {answer}",
            "expected_concepts": list(dict.fromkeys([f.source, f.target, concept])),
            "follow_up": True,
        }
    )


def submit(snapshot_id, sid, payload: Submission, owner):
    with cache.lock(key(sid) + ":lock", timeout=180, blocking_timeout=1):
        session = read(snapshot_id, sid, owner)
        if not session.pending or session.pending[0].id != payload.question_id:
            raise LearningError(409, "Question already answered or out of order.")
        if session.provider != settings.ai_provider:
            raise LearningError(409, "Provider changed. Start a new session.")
        if session.attempts >= LIMIT:
            raise LearningError(429, "Interview request limit reached.")
        answer = redact(payload.answer)
        if not answer.strip() or answer != payload.answer:
            raise LearningError(422, "Remove possible credentials before submitting.")
        session.attempts += 1
        write(session, owner)
        question = session.pending.pop(0)
        result = assess(question, answer)
        turn = Turn(question=question, answer=answer, assessment=result)
        session.history.append(turn)
        if not question.follow_up and (result.revision_topics or session.mode == "practice"):
            session.pending.insert(0, follow_up(turn))
        write(session, owner)
        return view(session)


def available(action, *args):
    try:
        return action(*args)
    except RedisError:
        raise LearningError(503, "Interview store busy or unavailable.") from None
