"""Bootstrap disposable identities in the private benchmark network only."""

from app.api.auth import digest, issue
from app.database import Session, engine
from app.models import LoginSession, User
from app.ops import store
from app.services.jobs import reserve_job
from app.workers.tasks import ingest_repository

if engine.url.database != "bench" or engine.url.username != "bench":
    raise SystemExit("Expected disposable bench database")
with Session.begin() as db:
    for n in range(160):
        user = User(github_id=-n - 1, login="synthetic")
        db.add(user)
        db.flush()
        key = issue(db, user.id)
        db.flush()
        store.setex(f"bench:{n}", 3600, key + " " + db.get(LoginSession, digest(key)).csrf)
job, _ = reserve_job("https://github.com/synthetic/seed")
ingest_repository.delay(str(job.id))
