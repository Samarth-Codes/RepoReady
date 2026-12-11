"""Persist daily AI budget counters across worker and Redis restarts."""

import sqlalchemy as sa
from alembic import op

revision = "0003_learning"
down_revision = "0002_ingestion"


def upgrade():
    op.create_table(
        "generation_usage",
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("provider", sa.String(), primary_key=True),
        sa.Column("requests", sa.Integer(), nullable=False),
        sa.Column("reserved", sa.BigInteger(), nullable=False),
        sa.Column("tokens", sa.BigInteger(), nullable=False),
    )


def downgrade():
    op.drop_table("generation_usage")
