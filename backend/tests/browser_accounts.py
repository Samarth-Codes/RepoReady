"""Short-lived synthetic sessions for the local Playwright integration suite."""

import json
import sys
from datetime import UTC, datetime, timedelta
from uuid import uuid4

from sqlalchemy import delete

from app.api.auth import digest, issue
from app.config import settings
from app.database import Session
from app.models import LoginSession, User

if __name__ == "__main__":
    if settings.app_env != "development":
        raise SystemExit("Development only")
    with Session.begin() as db:
        if sys.argv[1:] == ["clean"]:
            for item in json.load(sys.stdin):
                db.execute(
                    delete(User).where(
                        User.github_id == item["github_id"],
                        User.github_id < 0,
                        User.login == "browser-fixture",
                    )
                )
        else:
            users = []
            for _ in range(5):
                user = User(github_id=-(uuid4().int % 10**14 + 1), login="browser-fixture")
                db.add(user)
                db.flush()
                raw = issue(db, user.id)
                db.flush()
                db.get(LoginSession, digest(raw)).expires_at = datetime.now(UTC) + timedelta(
                    minutes=30
                )
                users.append(dict(github_id=user.github_id, raw=raw))
            print(json.dumps(users))
