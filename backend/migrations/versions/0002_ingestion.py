"""Store public repository snapshots and their sanitized text files."""

import sqlalchemy as sa
from alembic import op

revision = "0002_ingestion"
down_revision = "0001_foundation"


def upgrade():
    for name, kind in [
        ("github_id", sa.BigInteger()),
        ("default_branch", sa.String()),
        ("description", sa.String()),
        ("size_kib", sa.Integer()),
        ("primary_language", sa.String()),
    ]:
        op.add_column("repository_snapshots", sa.Column(name, kind))
    op.add_column("analysis_jobs", sa.Column("snapshot_id", sa.Uuid()))
    op.create_foreign_key(
        "fk_job_snapshot", "analysis_jobs", "repository_snapshots", ["snapshot_id"], ["id"]
    )
    op.create_table(
        "indexed_files",
        sa.Column(
            "snapshot_id",
            sa.Uuid(),
            sa.ForeignKey("repository_snapshots.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("path", sa.String(), primary_key=True),
        sa.Column("blob_sha", sa.String(40), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("category", sa.String(), nullable=False),
        sa.Column("language", sa.String(), nullable=False),
        sa.Column("content", sa.String(), nullable=False),
        sa.CheckConstraint("size_bytes >= 0", name="ck_file_size"),
    )


def downgrade():
    op.drop_table("indexed_files")
    op.drop_constraint("fk_job_snapshot", "analysis_jobs", type_="foreignkey")
    op.drop_column("analysis_jobs", "snapshot_id")
    for name in ("github_id", "default_branch", "description", "size_kib", "primary_language"):
        op.drop_column("repository_snapshots", name)
