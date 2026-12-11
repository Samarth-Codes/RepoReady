# Phase 8 · Production readiness assessment

**Decision on 11 December 2026 — hold public launch.** Cached reads scaled to 100 simulated users in the local test. Two worker processes could not admit the synthetic analysis workload at 50 or 100 users. Real GitHub latency, live sign-in, paid generation and production TLS still need staging verification. No paid resources were provisioned and no public deployment was made.

See the [deployment, monitoring and recovery guide](production-deployment.md), [release Compose file](../backend/compose.production.yaml), [environment template](../backend/production.env.example) and [raw benchmark data](load-phase-08/).

## Capacity and cost controls

- SQLAlchemy uses six pooled connections and up to four overflow connections per process with pre-ping, recycling, a three-second checkout timeout and hidden SQL parameters. Budget connections across process counts, migrations and admin tools. Snapshot reads join metadata to the repository. Private library and history queries use owner-scoped, deterministic pagination with limit 1–100, default 25, and offset 0–100,000. The UI loads additional pages on demand.
- Redis caches serialized public intelligence and visualization responses up to 2 MiB each for 900 seconds. Locks coalesce cold builds and two slots bound simultaneous projection builds. Courses reuse the graph. Personalized chapter generation remains on demand with a seven-day content cache. Private account, note and interview responses never enter the public cache. Bump the projection namespace on incompatible schema changes. Operator source removals must also invalidate related caches.
- A short PostgreSQL transaction lock serializes deduplication and admission. Concurrent requests for an active repository share a job. Once the default 24 queued/running jobs are occupied, new unique submissions receive HTTP 503 and Retry-After 15. Abandoned records expire on later admission after ten minutes. Celery uses two child processes, one prefetch per slot and 300/330-second soft/hard limits. SSE closes after about ten minutes and the client can poll. Unique jobs resolve the public commit before reusing an indexed snapshot.
- The installation defaults to 600 requests per peer per minute, excluding probes. OAuth starts have a separate ten-per-minute limit. Protected requests allow 120 per user per minute. UTC daily limits are ten analysis submissions, sixty chapter/answer requests combined and twelve interview starts per user. These count attempts, including duplicates and cache hits. Redis counters expire automatically. Limits return 429 and Retry-After. A Redis outage fails requests closed. Redis loss may reset quotas. Production writes need authentication and CSRF. Public snapshot reads and anonymous Trackline remain available. Local development retains its existing anonymous public submission exception.
- AI concurrency defaults to two shared leased slots. A durable PostgreSQL ledger reserves requests and tokens before each attempt, including retries. Paid generation also requires nonzero spend and price settings. See the runbook for how to calculate the ceiling and why independent billing controls are needed.
- The API emits structured JSON for normalized route, status and duration. Workers emit ingestion duration and failure status. Protected metrics include aggregate request latency, errors, slow requests, queue depth, rejections, deduplication, analysis time, cache hit rates and AI usage. The production image excludes tests, test session creation and load fixtures.

## Locust results

Each row is one independent run. HTTP latency includes successful and rejected responses. Error rate counts every failed HTTP request, including intentional capacity rejections. The read task retrieves a warm 175,584-byte visualization. The analysis task submits a new public-format repository URL on every request. Worker end-to-end times appear separately.

| Workload | Users | Requests | RPS | Median ms | p95 ms | p99 ms | Errors |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| [Cached read](load-phase-08/read-10.json) | 10 | 840 | 37.89 | 6.06 | 21.73 | 48.13 | 0% |
| [Cached read](load-phase-08/read-50.json) | 50 | 4,063 | 182.39 | 9.37 | 60.26 | 94.37 | 0% |
| [Cached read](load-phase-08/read-100.json) | 100 | 7,482 | 336.12 | 26.74 | 115.67 | 255.23 | 0% |
| [Analysis POST](load-phase-08/analysis-10.json) | 10 | 50 | 2.26 | 18.08 | 150.02 | 153.53 | 0% |
| [Analysis POST](load-phase-08/analysis-50.json) | 50 | 250 | 11.27 | 110.07 | 242.55 | 278.19 | 35.2% |
| [Analysis POST](load-phase-08/analysis-100.json) | 100 | 486 | 21.87 | 120.93 | 435.69 | 518.38 | 62.76% |

| Workload / users | CPU mean / peak | Peak MiB | Peak DB connections | Peak queued / running | Peak Redis queue |
| --- | ---: | ---: | ---: | ---: | ---: |
| Read 10 | 24.4% / 36.8% | 324.8 | 2 | 0 / 0 | 0 |
| Read 50 | 75.5% / 105.2% | 360.8 | 2 | 0 / 0 | 0 |
| Read 100 | 119.9% / 143.9% | 382.2 | 2 | 0 / 0 | 0 |
| Analysis 10 | 26.9% / 82.0% | 412.3 | 7 | 1 / 2 | 0 |
| Analysis 50 | 62.9% / 124.9% | 414.2 | 12 | 22 / 2 | 20 |
| Analysis 100 | 82.3% / 171.6% | 424.8 | 12 | 22 / 2 | 20 |

| Users | Completed / submitted | Rejected 503 | Job median / p95 / p99 ms | Queue drain after stop |
| --- | ---: | ---: | ---: | ---: |
| 10 | 50 / 50 | 0 | 509 / 837 / 884 | Empty at stop |
| 50 | 162 / 250 | 88 | 2,094 / 3,325 / 3,428 | 3.03 s |
| 100 | 181 / 486 | 305 | 2,346 / 3,367 / 3,530 | 3.52 s |

All 393 admitted jobs completed. PostgreSQL held 394 completed jobs including the warm-up snapshot. Redis recorded 393 capacity rejections and zero worker failures. There were no transport failures on the final runs. Queue depth differs from outstanding work because workers reserve tasks. Use the measured drain and completion times to plan admissions. Increasing the queue alone would increase waiting.

### Conditions and repeatability

- Windows host with Ubuntu WSL reporting 12 logical CPUs and 7,804 MiB RAM. The local development stack was also present. The benchmark used an isolated Docker network, one Uvicorn process, two Celery children, PostgreSQL 17 on tmpfs, Redis 7 without persistence, Python 3.12 and Locust 2.48.0. Production disk durability, edge controls, API memory caps, Internet latency and TLS were outside the benchmark. A local frontend build overlapped the end of the last run.
- Each run lasted about 22 seconds including a two-second ramp. Clients waited 250 ms between reads or five seconds between submissions. Locust recorded HTTP samples with nearest-rank percentiles. The driver sampled PostgreSQL and Redis every 500 ms through queue drain. The JSON peak array lists queued jobs, running jobs, database connections excluding the sampler, and broker depth. Docker stats sampled the four service containers eleven times per run. CPU 100% represents one logical CPU. Memory is the highest sampled sum across those services. The driver is excluded. Short spikes may be missed.
- Real application authentication checks used seeded sessions and CSRF headers. The single driver IP had a 100,000 RPM test allowance. Per-user quotas remained enabled. Each analysis ingested eight generated TypeScript files of 48 functions each through an HTTP mock with 20 ms per upstream call, eleven calls per job. Real validation, file hashing, filtering, PostgreSQL writes, Redis and Celery ran. Graph construction is lazy and excluded from ingestion timing. No GitHub or AI traffic was generated by Locust.
- An exploratory run showed connection failures with five-second keep-alive and five-second think time. It also reused user quotas across cohorts. The repeat used 15-second keep-alive, independent identities and a graceful stop. These changes removed transport failures in this sample. No single cause was isolated.
- From `backend/load`, run `docker build -t repoready-load:8 .`, then `docker compose up --build -d --wait`. Wait for the single seed job to finish and run `python3 run.py ../../docs/load-local` on the Linux Docker host. Finish with `docker compose down`. Start with fresh benchmark containers each time. This network uses trusted disposable PostgreSQL access, simulated responses and short-lived identities. Never expose it or point it at real services.

## Security review

| Area | Controls and checks |
| --- | --- |
| Authentication, ownership and CSRF | Single-use browser-bound state, PKCE, no repo scopes, HttpOnly sessions, production Secure cookies, expiration, logout, exact origins and CSRF headers. Tests cover state theft, replay, excessive grants, stale sessions, ownership across two users, history and deletion. |
| SSRF and path traversal | Full-match GitHub URLs only. Fixed API host, no redirects, public visibility verification, object hash checks, normalized paths and skipped symlinks. Tests include metadata-service hosts, encoded traversal, backslashes and control characters. No archives are expanded or repository code executed. |
| SQL injection and XSS | Bound ORM expressions, constrained pagination, UUID validation and a restricted runtime role. SQL-like and HTML inputs round-trip as data. Chrome checks script-like source and malicious personal notes render as text. CSP and nosniff provide additional controls. |
| AI and credential leakage | Bounded evidence excerpts, prompt separation, response schema and citation checks, injected instruction and secret fixtures. Tokens stay server-side. Logs use route templates and omit query strings, body text and credentials. Redaction and prompt defenses are heuristic. |
| Resource exhaustion | 192 KiB write-body cap, admission lock, throttles, cache leases, API concurrency cap, worker deadlines and provider budgets. GitHub limits remain 50 MiB repository size, 10,000 tree entries, 200 files, 256 KiB per file and 4 MiB selected content. A malicious pathological parser input still warrants isolated stress testing. |

## Verification


- The full FastAPI suite passed **101 tests in 11.32 s** with live public GitHub checks enabled. An independent run of the account, ingestion, learning and operations modules passed **53 tests in 3.56 s**. These overlap the full suite. Ruff checks and formatting passed for 59 files including benchmark tooling. Alembic found no pending schema changes.
- Next.js exported 53 pages for both the local API and same-origin release configuration. TypeScript and ESLint passed. A production dependency audit initially found four PostCSS advisories under Next.js. The pnpm override reuses 8.5.34. The repeat production npm audit and pip-audit of pinned requirements reported no known vulnerabilities. Neither scan certifies the operating system images or application code.
- **14 Playwright tests passed in 20.6 s** on the patched local export in Chrome. A signed-in synthetic session submitted [is-plain-obj](https://github.com/sindresorhus/is-plain-obj), explored the Testing module and isPlainObject source, opened a lesson, saved and reread a private note, practiced an answer and reopened history. Other cases cover account isolation, deletion, demo access, keyboard controls, narrow screens and failure handling. Axe checks using WCAG 2.0/2.1 A and AA tags found no violations in the tested states, including the real snapshot, chapter, interview and library. Manual screen-reader testing is outstanding.
- The separate production Compose smoke test used disposable credentials, loopback only and an empty database. Migration, API, worker, Redis and PostgreSQL succeeded. Readiness and protected metrics responded. The runtime identity was rr_app with no schema creation privilege. A custom-format dump restored to a second database at revision 0004_accounts. Caddy validated offline. The disposable stack and test identities were removed. This check did not exercise production volumes under load or a full disaster recovery drill.

## Hosting and monthly estimates

Prices checked on 11 December 2026 in USD. These are planning figures. Region, tax, egress, domain registration, off-host backups, monitoring and administrator time can increase the total.

| Option | Base estimate | Use |
| --- | ---: | --- |
| [DigitalOcean Basic](https://www.digitalocean.com/pricing/droplets), 2 vCPU / 4 GiB | $24 | Small private pilot with strict admission limits. [Weekly backups](https://www.digitalocean.com/pricing/backups) add 20%, for $28.80 total before independent database backup storage. |
| [DigitalOcean Basic](https://www.digitalocean.com/pricing/droplets), 4 vCPU / 8 GiB | $48 | Preferred staging baseline to test higher concurrency and persistent I/O. $57.60 with weekly backups. |
| [AWS Lightsail Linux public IPv4](https://aws.amazon.com/lightsail/pricing/), 2 vCPU / 4 or 8 GB | $24 or $44 | Alternative for an existing AWS operator. Add snapshot and archive storage. |

Mock generation has no AI provider charge. An illustrative AI_DAILY_CENTS of 50 adds up to $15.50 of estimated generation allowance over 31 days. That makes the smaller DigitalOcean example $44.30 with weekly images, before other costs. No live AI price or throughput has been assumed. Validate current provider pricing and configure the highest relevant unit rate before enabling Gemini. A single VM remains a single point of failure.

## Gates before launch

1. Define expected read/write mix, acceptable queue delay and rejection rate. Run a longer staging soak on the intended host with durable PostgreSQL, Redis persistence, reverse proxy, realistic file sizes, SSE consumers and bounded real GitHub traffic. Increase workers only when memory, DB pool and upstream limits allow. At the tested burst rate even 50 users saturated two slots.
2. Register live OAuth credentials and test callback, TLS, proxy IP attribution, cross-browser cookie behavior and deletion on the intended domains. Configure and verify vendor spending controls before a bounded live Gemini test. Current assessments and browser flows used the deterministic mock.
3. Set up encrypted off-host backups, deletion and retention schedules for shared public source, disk and spend alerts, abuse escalation and restore drills with representative private data. The application currently retains public source until operator removal. Test loss of Redis and slow or hostile repositories. Arrange independent security and accessibility review before broad availability.
