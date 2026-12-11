"""Account-owned records, separate from shared snapshots."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0004_accounts"
down_revision = "0003_learning"


def owner(primary=False):
    return sa.Column(
        "user_id",
        sa.Uuid(),
        sa.ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=primary,
        nullable=False,
    )


def snapshot(primary=False):
    return sa.Column(
        "snapshot_id",
        sa.Uuid(),
        sa.ForeignKey("repository_snapshots.id", ondelete="CASCADE"),
        primary_key=primary,
        nullable=False,
    )


def timestamp(key):
    return sa.Column(key, sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now())


def upgrade():
    op.create_table(
        "users",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("github_id", sa.BigInteger(), nullable=False, unique=True),
        sa.Column("login", sa.String(100), nullable=False),
        sa.Column("name", sa.String(200)),
        timestamp("created_at"),
    )
    op.create_table(
        "login_sessions",
        sa.Column("digest", sa.String(64), primary_key=True),
        owner(),
        sa.Column("csrf", sa.String(64), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
    )
    for col in ("user_id", "expires_at"):
        op.create_index("ix_login_sessions_" + col, "login_sessions", [col])
    op.create_table("saved_snapshots", owner(True), snapshot(True), timestamp("saved_at"))
    op.create_table(
        "study_entries",
        owner(True),
        snapshot(True),
        sa.Column("chapter_id", sa.String(32), primary_key=True),
        sa.Column("completed", sa.Boolean(), nullable=False),
        sa.Column("bookmarked", sa.Boolean(), nullable=False),
        sa.Column("revision", sa.Boolean(), nullable=False),
        sa.Column("note", sa.String(), nullable=False),
        sa.Column("flashcards", JSONB(), nullable=False),
        timestamp("updated_at"),
    )
    op.create_table(
        "interview_records",
        sa.Column("id", sa.Uuid(), primary_key=True),
        owner(),
        snapshot(),
        sa.Column("data", JSONB(), nullable=False),
        timestamp("created_at"),
    )
    op.create_index("ix_interview_records_user_id", "interview_records", ["user_id"])


def downgrade():
    for table in (
        "interview_records",
        "study_entries",
        "saved_snapshots",
        "login_sessions",
        "users",
    ):
        op.drop_table(table)
