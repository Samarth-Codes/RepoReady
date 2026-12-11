"""One Locust run. The driver reports HTTP and completed worker durations separately."""

import itertools
import json
import math
import sys
import time
import uuid
from collections import Counter

# Locust patches sockets before the HTTP and database drivers are imported.
# isort: off
from locust import HttpUser, constant, task
from locust.env import Environment
import gevent
import psycopg
import redis
import requests
# isort: on

kind, n = sys.argv[1], int(sys.argv[2])
host = "http://api:8000"
db = psycopg.connect("postgresql://bench@db/bench", autocommit=True)
cache = redis.Redis(host="redis", decode_responses=True)
sid = db.execute(
    "select snapshot_id from analysis_jobs where status='completed' order by created_at limit 1"
).fetchone()[0]
url = f"/api/v1/snapshots/{sid}/visualizations"
warm = requests.get(host + url, timeout=30)
warm.raise_for_status()
assert requests.get(host + url, timeout=5).headers["X-Cache"] == "HIT"
codes = Counter()
latencies = []
indices = itertools.count({10: 0, 50: 10, 100: 60}[n])
errors = Counter()
pending = []
samples = []
runid = "run" + uuid.uuid4().hex[:12]


class Visitor(HttpUser):
    wait_time = constant(0.25 if kind == "read" else 5)

    def on_start(self):
        raw, csrf = cache.get(f"bench:{next(indices)}").split()
        self.client.headers.update({"Cookie": "__Host-rr_session=" + raw, "X-CSRF-Token": csrf})

    @task
    def request(self):
        if kind == "read":
            with self.client.get(url, name="warm graph", timeout=10, catch_response=True) as r:
                if r.headers.get("X-Cache") != "HIT":
                    r.failure("not a cache hit")
        else:
            repo = f"https://github.com/synthetic/{runid}-{uuid.uuid4().hex}"
            r = self.client.post("/api/v1/analyses", json={"repository_url": repo}, timeout=10)
            if r.status_code == 202:
                pending.append(r.json()["id"])


env = Environment(stop_timeout=10, user_classes=[Visitor], host=host)


@env.events.request.add_listener
def measure(response_time, response, **kwargs):
    if not response.status_code:
        errors[type(response.error).__name__] += 1
    codes[str(response.status_code)] += 1
    latencies.append(response_time)


def sample():
    queued, running, connections = db.execute("""
        select count(*) filter(where status='queued'),count(*) filter(where status='running'),
        (select count(*) from pg_stat_activity where datname='bench' and pid<>pg_backend_pid())
        from analysis_jobs where status in ('queued','running')
    """).fetchone()
    samples.append([queued, running, connections, cache.llen("celery")])


def distribution(values):
    ordered = sorted(values)
    return (
        [round(ordered[math.ceil(p * len(ordered)) - 1], 2) for p in (0.5, 0.95, 0.99)]
        if ordered
        else []
    )


runner = env.create_local_runner()
start = time.time()
runner.start(n, spawn_rate=n / 2)
while time.time() - start < 22:
    sample()
    gevent.sleep(0.5)
runner.stop()
end = time.time()
sample()
deadline = end + 60
while any(samples[-1][:2]) and time.time() < deadline:
    gevent.sleep(0.5)
    sample()
rows = db.execute(
    """select status,extract(epoch from finished_at-created_at)*1000
    from analysis_jobs where id=any(%s::uuid[])""",
    (pending,),
).fetchall()
print(
    json.dumps(
        dict(
            kind=kind,
            users=n,
            start=start,
            end=end,
            seconds=round(end - start, 2),
            graph_bytes=len(warm.content),
            requests=len(latencies),
            rps=round(len(latencies) / (end - start), 2),
            transport=dict(errors),
            status=dict(codes),
            failures=env.stats.total.num_failures,
            http_ms=distribution(latencies),
            peak=list(map(max, zip(*samples, strict=True))),
            drain_s=round(time.time() - end, 2),
            jobs=dict(Counter(row[0] for row in rows)),
            job_ms=distribution([float(t) for state, t in rows if state == "completed"]),
        )
    )
)
runner.quit()
