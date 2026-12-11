# Phase 2 — Public GitHub ingestion

## Run locally

Follow the [Phase 1 environment setup](backend-phase-01.md#local-startup) to create `backend/.env` once. Keep the existing database password on upgrades. The example configuration enables local development. A GitHub token is optional. If required, set `GITHUB_TOKEN` to a read-only token limited to public repositories. Compose passes it only to the worker. Keep it out of the frontend and version control.

From `backend/` run these commands using Docker Compose v2. On this Windows checkout, use Ubuntu in WSL and the project-local Docker CLI configuration described in Phase 1.

```sh
docker compose up --build -d --wait
docker compose exec -T api alembic current
docker compose ps
```

The API applies migration `0002_ingestion` on startup. It adds metadata to snapshots, a nullable snapshot reference to jobs and the indexed files table. Historical simulated jobs retain a null snapshot reference. Finish outstanding simulation work before upgrading.

Run `pnpm dev` from the repository root. Open [RepoReady](http://localhost:3000), paste `https://github.com/octocat/Spoon-Knife` and select **Analyze repository**. The result opens a searchable index of relative paths and redacted file contents. The snapshot URL can be reopened while the local API and database are available. Trackline's demo URL stays on the simulated course path.

The frontend defaults to `http://127.0.0.1:8000/api/v1`. To change this, set `NEXT_PUBLIC_API_URL` before building, including the API prefix without a trailing slash. Add the exact frontend origin to `ALLOWED_FRONTEND_ORIGINS` if it differs from the example. The loopback, Host, peer and development-only submission checks still apply.

## API and lifecycle

```sh
base=http://127.0.0.1:8000/api/v1
curl -i "$base/analyses" -H 'Content-Type: application/json' \
  -d '{"repository_url":"https://github.com/octocat/Spoon-Knife"}'
# Use the returned job id, then the completed job's snapshot_id.
curl -N "$base/analyses/JOB_UUID/events"
curl "$base/analyses/JOB_UUID"
curl "$base/snapshots/SNAPSHOT_UUID"
```

- POST returns 202. The only input is an HTTPS GitHub owner/repository URL. An optional trailing slash and `.git` are supported. The API normalizes case and rejects credentials, alternate hosts, ports, query strings, fragments and nested paths. Validation errors return 422 without echoing input.
- Each named SSE `progress` event contains the current job, including status, progress, stage, error and nullable `snapshot_id`. The frontend falls back to GET polling on disconnect. Stopping observation leaves the server job running. Reconnection returns the latest state.
- The snapshot endpoint returns the owner, name, GitHub repository ID, default branch, full commit SHA, description, reported size in KiB, primary language, creation time and a path-sorted `files` array. Each file supplies its path, blob SHA, original byte count, category, language and sanitized UTF-8 text. Directory structure is represented by relative paths. Unknown IDs return 404.
- Missing or private repositories, empty repositories without commits, rate limits, oversized inputs and failed Git integrity checks produce terminal failed jobs with safe messages. A valid commit containing only excluded files yields an empty file list.

## Consistency and safety

The repository upsert holds a PostgreSQL row lock while reserving the job. Concurrent submissions reuse one active job. A later submission retires a reservation with no update for ten minutes. Conditional updates protect terminal jobs from duplicate Celery deliveries.

The worker uses the public metadata and default branch to resolve one commit and its tree. It rechecks visibility and HEAD on each new job. A match on repository identity, GitHub ID and commit SHA reuses the snapshot. A new commit triggers a recursive tree read and bounded blob downloads. Snapshot metadata, files and terminal job state commit together. The index contains metadata as observed at first ingestion of that commit.

Only the fixed HTTPS GitHub API host is contacted. Redirects and environment proxies are disabled. The branch is a query parameter and object identifiers must be 40 lowercase hexadecimal digits. Returned URLs are ignored. No clone, checkout, archive extraction, repository code execution, package installation or markup rendering occurs. The browser displays text through React escaping. See the [GitHub tree](https://docs.github.com/en/rest/git/trees) and [blob contracts](https://docs.github.com/en/rest/git/blobs).

| Resource | Policy |
| --- | --- |
| GitHub reported repository size | Reject above 50 MiB |
| Tree | Reject truncated trees, responses over 5 MiB or more than 10,000 entries |
| Candidate files | Skip individual files over 256 KiB. Reject above 200 candidates or 4 MiB combined before blob downloads |
| Metadata and commit responses | 256 KiB each |
| Network | 5-second connection and 12-second I/O timeouts, up to three attempts on transport failures and selected 5xx responses, with 0.5 and 1 second backoff |
| Rate limiting | Stop on 403/429 and surface retry or reset time when available. Resubmit later. Each uncached index normally uses three REST calls plus one per candidate. Cache hits use two calls |
| Worker | 300-second soft deadline and 330-second hard deadline |

Only regular Git blobs are eligible. The allowlist covers common source languages, manifests, configuration and documentation. The filter skips unsafe paths, symlinks, submodules, dependency and build trees, known generated files, credential filenames, archives, irrelevant assets, binary content and Git LFS pointers. The worker checks each blob's size and Git hash before redaction.

Secret matching covers common credential assignments, private keys, bearer credentials, database URLs and recognizable token formats. This is heuristic. Unusual or encoded credentials can escape detection and matching lines may lose legitimate text. Language detection uses filenames and extensions. The snapshot is a filtered index, and original byte counts and hashes describe the upstream blobs. Stored snapshots remain available locally until removed, even if GitHub visibility later changes. Unauthenticated API quotas can limit eligible repositories. This phase provides no inference, generated lessons or AI processing.

## Verification on 11 December 2026

```sh
# From backend/ with the stack running
docker compose exec -T api ruff check .
docker compose exec -T api ruff format --check .
docker compose exec -T api alembic check
docker compose exec -T -e LIVE_GITHUB=1 api pytest -q
```

Omit `LIVE_GITHUB=1` for the offline GitHub suite. It still uses local PostgreSQL and Redis. The two live tests use public example repositories and retain their indexed snapshots in the development database.

| Check | Observed result |
| --- | --- |
| Compose and migrations | Four services healthy. Alembic at head, no metadata drift, disposable database upgrade and downgrade passed |
| Backend | 38 Pytest cases passed in 7.71 seconds with live GitHub enabled. Ruff lint and formatting passed for 22 Python files |
| Live repositories | Both octocat/Hello-World and octocat/Spoon-Knife returned indexed content through the API and Celery worker |
| Mocked GitHub and failure cases | Passed invalid input, missing/private/empty repositories, rate limits, timeouts, retries, redirects, size limits, excluded paths, redaction, hash mismatch, caching, changed commits, duplicate dispatch and abandoned-job recovery |
| Frontend | Next.js exported 51 pages. TypeScript, ESLint and all seven Playwright tests passed |
| Live browser | Chrome submitted Spoon-Knife from the local frontend, received HTTP 202 and SSE 200, opened three indexed files, displayed HTML as text, reloaded the snapshot and filtered CSS at 390 px without horizontal page overflow |
