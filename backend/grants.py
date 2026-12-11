"""Run as the migration owner on a dedicated database. No runtime DDL rights."""

import os
import re

from psycopg import sql

from app.database import engine

if __name__ == "__main__":
    password = os.environ["RUNTIME_PASSWORD"]
    if not re.fullmatch("[a-zA-Z0-9_-]{32,128}", password):
        raise SystemExit("Generate a URL-safe runtime password of 32 to 128 characters")
    with engine.begin() as db:
        with db.connection.driver_connection.cursor() as cur:
            cur.execute("SELECT 1 FROM pg_roles WHERE rolname='rr_app'")
            if not cur.fetchone():
                cur.execute("CREATE ROLE rr_app LOGIN")
            cur.execute(sql.SQL("ALTER ROLE rr_app PASSWORD {}").format(sql.Literal(password)))
            cur.execute("REVOKE CREATE ON SCHEMA public FROM PUBLIC")
            cur.execute("GRANT USAGE ON SCHEMA public TO rr_app")
            cur.execute(
                "GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO rr_app"
            )
            cur.execute("REVOKE ALL ON alembic_version FROM rr_app")
            cur.execute("ALTER ROLE rr_app SET statement_timeout = '15s'")
