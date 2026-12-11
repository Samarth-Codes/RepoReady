# RepoReady deployment runbook

The release targets a single Linux host with Docker Engine, Compose v2 and host Caddy. It has no high availability. The example is for planning and local verification. Public rollout needs separate approval and the [Phase 8 launch checks](backend-phase-08.md).

## Prepare the release

1. Allocate a dedicated database and private Docker network. Confirm that subnet 172.29.233.0/24 is unused. The API listens on host loopback port 8100. PostgreSQL and Redis publish no host ports. Deny external access to 8100, 5432 and 6379. Only the approved TLS proxy should face the Internet.
2. Copy [production.env.example](../backend/production.env.example) outside the repository to `/etc/repoready/runtime.env` with permissions 0600. Set a unique release tag and the public hostname. Generate separate random values using `openssl rand -hex 32` for both database passwords and the metrics token. Never print interpolated Compose configuration in CI. Limit Docker access to administrators.
3. Register a dedicated public-profile-only GitHub OAuth App with callback `https://HOST/api/v1/auth/callback`. Store the ID and secret only on the server. Use a separate public-only ingestion token if needed. Confirm sign-in, denial, CSRF errors, session expiration and logout in staging. Private repositories are excluded.
4. Build the static frontend in a clean checkout using the locked pnpm dependencies. Run `pnpm install --frozen-lockfile` and `NEXT_PUBLIC_API_URL=/api/v1 pnpm build`. The same-origin setting must be present at build time. Copy only `out/` to a versioned directory served through `/srv/repoready/out`. Keep the previous directory for rollback. Do not use the development build with a loopback API baked in.
5. Install [Caddyfile](../backend/Caddyfile) on the host, supply PUBLIC_HOST to the Caddy service, and validate the file before enabling it. The proxy overwrites forwarded IPs. Uvicorn trusts only the configured Linux bridge gateway. Verify that the host's actual Docker source address matches and two different browsers receive independent IP budgets. If routing differs, update the trusted address explicitly. Avoid wildcard proxy trust. Restrict request rates and simultaneous streams at the edge. Do not log OAuth query strings, cookies, submitted code, notes, answers or Authorization headers. HSTS affects the configured host. The CSP permits inline scripts for Next.js hydration. A hash-based policy needs separate testing.

## Start and migrate

Run in `backend/` with the dedicated environment file. Check the migration against a restored copy of the database first. Drain submissions and stop old workers before an incompatible migration.

```sh
release() {
  docker compose --env-file /etc/repoready/runtime.env -f compose.production.yaml "$@"
}
release config --quiet
release build migrate
release up -d --wait --wait-timeout 180
release ps -a
curl -fsS http://127.0.0.1:8100/api/v1/ready
```

The one-shot migrate service applies Alembic head, creates or rotates rr_app and grants data access. It must exit successfully before the API starts. Only migration and database containers receive administrator credentials. The API and worker run without Linux capabilities on a read-only filesystem with tmpfs for temporary files. The API has 1,400 MiB and the worker 900 MiB of container memory. Set worker concurrency to a positive integer, initially 2. Each worker child takes at most 50 tasks before recycling. Readiness checks the database and Redis. Inspect the worker heartbeat separately. The liveness endpoint is `GET /api/v1/health`. The validated release used revision `0004_accounts`.

The sample assumes a fresh volume. Changing POSTGRES_PASSWORD in the environment does not rotate an existing database password. Plan rotation inside PostgreSQL and restart services with matching values. Pin audited base image digests and sign the release artifact before deploying it.

## Monitor and control spending

From the host, fetch `GET /internal/metrics` on port 8100 with the metrics bearer credential from a protected secret store. This endpoint is disabled without a configured token and excluded from the public proxy. Export deltas at 15–60 second intervals. Counters are installation-wide and reset if Redis data is lost. The JSON stream uses route templates and durations in milliseconds. Use the API logs for percentiles and exclude long-lived event streams when computing interactive latency.

- Watch queue_depth, queue_rejected, deduplicated, analyses, analysis_failures, analysis_ms and the job status table. Redis depth excludes reserved and running tasks. Investigate sustained rejection or oldest queued age above 60 seconds. Reduce admissions if GitHub reports rate limits. Raising queue capacity increases wait time.
- Watch api_requests, api_ms, api_over_250ms, api_over_1s, errors, server_errors and throttled. Compare 503s with queue_rejected and dependency health. Alert on unexpected 5xx above 1% for five minutes. Inspect projection, commit and lesson hit rates separately.
- Watch ai_attempts, ai_success, ai_reserved_tokens and ai_tokens. Reservations here are cumulative. Use PostgreSQL generation_usage for authoritative UTC daily commitments. Configure provider billing alerts and a vendor-side hard ceiling where available. Keep mock enabled until prices, model access and explicit budget approval are confirmed.
- Each paid attempt reserves payload bytes plus maximum output tokens before network I/O. Failed requests retain their reservation. The lower of AI_DAILY_TOKENS and floor(AI_DAILY_CENTS × 1,000,000 / AI_CENTS_PER_MILLION) sets the daily token ceiling. Use the highest applicable input, output or reasoning rate in US cents and keep it fixed through the UTC day. A zero budget, zero unit price or zero request cap blocks paid calls. This estimates spend and cannot guarantee a provider invoice. Taxes, exceptional pricing and usage above estimates need independent safeguards.
- Monitor disk, database connections, Redis memory, AOF growth and container restarts. Redis has AOF and a 384 MiB no-eviction policy to protect queued work and quotas. Alert before 75% usage. Cache and broker contention can interrupt service. Separate them before scaling. Never flush Redis to resolve an alert. Enforce retention for public snapshots and backups before launch.

## Backups, restore and rollback

Take an encrypted off-host PostgreSQL backup before migrations and at least daily. A starting policy is seven daily and four weekly copies, subject to the approved privacy policy. Keep encryption keys separate. A server snapshot alone cannot verify logical recovery.

```sh
umask 077
release exec -T db pg_dump -U postgres -Fc repoready > repoready.dump
release exec -T db pg_restore --list < repoready.dump
```

Transfer the dump to encrypted storage, verify checksums and restrict access. Use an isolated PostgreSQL instance for recovery. Create an empty restore database and use `pg_restore --exit-on-error --no-owner --no-acl` with an administrator. Reapply the migration grants, validate row counts, migrations and sample ownership checks, revoke restored login sessions and reconcile any deletion requests since the backup. Verify before switching traffic. Maintain an encrypted Redis recovery plan if queued work must survive host loss. Avoid replaying stale OAuth state or blindly resubmitting tasks. An abandoned job is marked failed on subsequent admission after ten minutes.

For rollback, pause writes, drain workers, switch back to the previous static artifact and container tag if the schema is compatible. Otherwise restore the pre-migration backup into a new database and reconcile intervening writes. Never downgrade the only live copy. Test recovery regularly and record actual recovery time and acceptable data loss.
