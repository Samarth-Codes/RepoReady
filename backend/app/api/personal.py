"""Account-scoped reads and writes. The browser never supplies an owner ID."""

from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert

from app.api.auth import Principal, set_cookie
from app.database import Session
from app.learning.schema import Card
from app.models import (
    InterviewRecord,
    Repository,
    RepositorySnapshot,
    SavedSnapshot,
    StudyEntry,
    User,
)

router = APIRouter(prefix="/api/v1/me")


class Changes(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    completed: bool | None = None
    bookmarked: bool | None = None
    revision: bool | None = None
    note: str | None = Field(default=None, max_length=12000)
    flashcards: list[Card] | None = Field(default=None, max_length=50)


def save(db, uid, snapshot_id):
    item = db.get(RepositorySnapshot, snapshot_id)
    if not item or item.github_id is None:
        raise HTTPException(404, "Snapshot not found.")
    db.execute(
        insert(SavedSnapshot).values(user_id=uid, snapshot_id=snapshot_id).on_conflict_do_nothing()
    )


@router.get("/library")
def library(
    session: Principal,
    limit: int = Query(25, ge=1, le=100),
    offset: int = Query(0, ge=0, le=100000),
):
    with Session() as db:
        rows = db.execute(
            select(
                SavedSnapshot.snapshot_id,
                Repository.owner,
                Repository.name,
                RepositorySnapshot.commit_sha,
                SavedSnapshot.saved_at,
            )
            .join(RepositorySnapshot, SavedSnapshot.snapshot_id == RepositorySnapshot.id)
            .join(Repository, RepositorySnapshot.repository_id == Repository.id)
            .where(SavedSnapshot.user_id == session.user_id)
            .order_by(SavedSnapshot.saved_at.desc(), SavedSnapshot.snapshot_id)
            .offset(offset)
            .limit(limit)
        )
        return [dict(row._mapping) for row in rows]


@router.put("/library/{snapshot_id}")
def remember(snapshot_id: UUID, session: Principal):
    with Session.begin() as db:
        save(db, session.user_id, snapshot_id)
    return {"ok": True}


@router.delete("/library/{snapshot_id}")
def forget(snapshot_id: UUID, session: Principal):
    with Session.begin() as db:
        for model in (SavedSnapshot, StudyEntry, InterviewRecord):
            db.execute(
                delete(model).where(
                    model.user_id == session.user_id, model.snapshot_id == snapshot_id
                )
            )
    return {"ok": True}


def entry(row):
    return {
        k: getattr(row, k)
        for k in (
            "chapter_id",
            "completed",
            "bookmarked",
            "revision",
            "note",
            "flashcards",
            "updated_at",
        )
    }


@router.get("/study/{snapshot_id}")
def study(snapshot_id: UUID, session: Principal):
    with Session() as db:
        return [
            entry(row)
            for row in db.scalars(
                select(StudyEntry).where(
                    StudyEntry.user_id == session.user_id, StudyEntry.snapshot_id == snapshot_id
                )
            )
        ]


@router.patch("/study/{snapshot_id}/{chapter_id}")
def update(snapshot_id: UUID, chapter_id: str, payload: Changes, session: Principal):
    from app.api.routes import roadmap

    if not any(c.id == chapter_id for c in roadmap(snapshot_id).chapters):
        raise HTTPException(404, "Unknown chapter.")
    changes = payload.model_dump(exclude_none=True)
    with Session.begin() as db:
        save(db, session.user_id, snapshot_id)
        stmt = insert(StudyEntry).values(
            user_id=session.user_id, snapshot_id=snapshot_id, chapter_id=chapter_id, **changes
        )
        result = db.scalar(
            stmt.on_conflict_do_update(
                index_elements=[StudyEntry.user_id, StudyEntry.snapshot_id, StudyEntry.chapter_id],
                set_={**changes, "updated_at": func.now()},
            ).returning(StudyEntry)
        )
        return entry(result)


@router.get("/interviews")
def history(
    session: Principal,
    limit: int = Query(25, ge=1, le=100),
    offset: int = Query(0, ge=0, le=100000),
):
    with Session() as db:
        records = db.execute(
            select(
                InterviewRecord.id,
                InterviewRecord.snapshot_id,
                InterviewRecord.created_at,
                InterviewRecord.data["mode"].astext.label("mode"),
                InterviewRecord.data["history"].label("turns_data"),
                Repository.owner,
                Repository.name,
            )
            .join(RepositorySnapshot, InterviewRecord.snapshot_id == RepositorySnapshot.id)
            .join(Repository, RepositorySnapshot.repository_id == Repository.id)
            .where(InterviewRecord.user_id == session.user_id)
            .order_by(InterviewRecord.created_at.desc(), InterviewRecord.id)
            .offset(offset)
            .limit(limit)
        )
        return [
            {
                "id": r.id,
                "snapshot_id": r.snapshot_id,
                "mode": r.mode,
                "owner": r.owner,
                "name": r.name,
                "created_at": r.created_at,
                "turns": len(r.turns_data),
                "topics": sorted(
                    {topic for t in r.turns_data for topic in t["assessment"]["revision_topics"]}
                ),
            }
            for r in records
        ]


@router.delete("/data")
def clear_data(session: Principal):
    with Session.begin() as db:
        for model in (SavedSnapshot, StudyEntry, InterviewRecord):
            db.execute(delete(model).where(model.user_id == session.user_id))
    return {"ok": True}


@router.delete("/account")
def erase(session: Principal, response: Response):
    with Session.begin() as db:
        db.execute(delete(User).where(User.id == session.user_id))
    set_cookie(response, "session", "", 0)
    return {"ok": True}
