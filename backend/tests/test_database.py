import os
import subprocess
from uuid import uuid4

import pytest
from sqlalchemy import create_engine, inspect, select, text
from sqlalchemy.exc import IntegrityError

from app.database import Session, engine
from app.models import AnalysisJob, Repository
from app.schemas import AnalysisRequest
from app.services.jobs import reserve_job


def test_constraints_and_repository_identity(payload):
    normalized = AnalysisRequest(**payload).repository_url
    first, created = reserve_job(normalized)
    second, duplicate = reserve_job(normalized)
    assert created and not duplicate
    assert first.repository_id == second.repository_id and first.id == second.id
    with Session() as db:
        assert (
            db.scalar(select(Repository.name).where(Repository.id == first.repository_id))
            == "example"
        )
        job = db.get(AnalysisJob, first.id)
        job.progress = 101
        with pytest.raises(IntegrityError):
            db.flush()


def test_migration_round_trip():
    # Exercise real DDL on a disposable database, never downgrade the app database.
    name = "repoready_test_" + uuid4().hex
    url = engine.url.set(database=name)
    env = {**os.environ, "DATABASE_URL": url.render_as_string(hide_password=False)}
    with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as admin:
        admin.execute(text(f'CREATE DATABASE "{name}"'))
        temporary = create_engine(url)
        try:
            subprocess.run(["alembic", "upgrade", "head"], check=True, env=env)
            assert set(inspect(temporary).get_table_names()) == {
                "repositories",
                "repository_snapshots",
                "analysis_jobs",
                "indexed_files",
                "generation_usage",
                "users",
                "login_sessions",
                "saved_snapshots",
                "study_entries",
                "interview_records",
                "alembic_version",
            }
            subprocess.run(["alembic", "check"], check=True, env=env)
            subprocess.run(["alembic", "downgrade", "base"], check=True, env=env)
            assert inspect(temporary).get_table_names() == ["alembic_version"]
        finally:
            temporary.dispose()
            admin.execute(text(f'DROP DATABASE "{name}"'))
