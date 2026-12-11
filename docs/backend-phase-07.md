# Phase 7 · Authentication and user persistence

## Sign in

1. Register a dedicated [GitHub OAuth App](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app) with home page `http://127.0.0.1:3000` and authorization callback `http://127.0.0.1:8000/api/v1/auth/callback`.
2. In the ignored `backend/.env`, set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`. Use the matching `OAUTH_CALLBACK_URL`, `FRONTEND_URL` and explicit `ALLOWED_FRONTEND_ORIGINS` from `.env.example`. Keep the separate ingestion credential `GITHUB_TOKEN` independent. Never put OAuth secrets in Next.js variables.
3. From `backend`, run `docker compose up --build -d --wait`. The API applies migration `0004_accounts`. From the project root run `pnpm dev` and open [the library](http://127.0.0.1:3000/dashboard/). Use the same hostname for both services. Switching between localhost and 127.0.0.1 breaks same-site cookies.
4. Sign in, analyze a public repository and choose **Save repository**. Opening a chapter or starting an interview also saves its snapshot. Use **Progress & notes** to reopen saved notes and cards without generating another lesson. Use **Interview history** to revisit answers and revision topics.

Without credentials the login endpoint returns 503 and the library explains that sign-in is unavailable. Anonymous Trackline stays usable, including its existing browser-local demo state. Earlier local progress and anonymous interview IDs are never attached to an account.

## Identity and request security

The [GitHub web flow](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps) requests [public profile access with no scopes](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps). Redis binds a random state to an HttpOnly browser nonce and a PKCE S256 verifier for ten minutes. The callback consumes the verifier once and exchanges the code server-side. Grants reporting additional scopes are rejected. The access token is used for GitHub's user endpoint and discarded. Login upserts the immutable numeric GitHub identity, refreshing the display name and login. No email or private repository access is requested.

PostgreSQL stores only a SHA-256 digest of the random session identifier, along with owner, expiry and a separate [CSRF token](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html). Login rotates the browser session. The default absolute lifetime is 24 hours. Set `SESSION_HOURS` from 1 through 168. Expired sessions fail immediately and are pruned at login. Logout revokes the current session. Cookies are host-only, HttpOnly, SameSite=Lax and use Path=/. HTTPS uses Secure and the __Host- prefix. HTTP is for loopback development only.

For deployment set `APP_ENV=production`, use same-site HTTPS for both origins, set `NEXT_PUBLIC_API_URL` to the API base including `/api/v1` before building, and restrict credentialed CORS to trusted HTTPS frontend origins. Exclude callback queries, cookies, CSRF headers and request bodies from proxy and telemetry logs. Compose disables API access logs. Provision TLS, rate limits, storage quotas and backup expiry before an internet rollout.

## API

Paths below are relative to `/api/v1`. Send credentials with account requests. Writes require the session's `X-CSRF-Token` and enforce the origin allowlist when Origin is present. The client keeps the CSRF value in memory. Owner IDs always come from the authenticated session. Missing or expired sessions fail with 401 on private account routes. Invalid CSRF returns 403 and another user's interview returns 404.

| Method and path | Behavior |
| --- | --- |
| GET /auth/github, GET /auth/callback | Start sign-in and return to the configured library |
| GET /auth/session | Login availability and nullable profile, plus CSRF and expiry when signed in |
| POST /auth/logout | Revoke the current cookie |
| GET /me/library | Saved public commits for this user |
| PUT or DELETE /me/library/{snapshot} | Save once, or remove this user's library entry, study data and interviews for the snapshot |
| GET /me/study/{snapshot} | Private chapter records |
| PATCH /me/study/{snapshot}/{chapter} | An empty object marks a chapter started. Supply any subset of completed, bookmarked, revision, note and flashcards. Up to 12,000 note characters and 50 question/answer cards |
| GET /me/interviews | Interview IDs, snapshots, modes, times, turn counts and revision topics |
| POST /snapshots/{snapshot}/interview/sessions | Start private practice or a mock interview |
| GET /snapshots/{snapshot}/interview/sessions/{id}, POST …/{id}/answers | Read history or answer as the owner. The one-hour answer window and eight-attempt cap remain |
| DELETE /me/data | Clear all study data and interviews, retaining profile and sessions |
| DELETE /me/account | Delete profile, all sessions and all owned content |

## Retention and AI processing

Public jobs, metadata, commit-pinned snapshots and filtered, redacted source are shared. The cache matches repository identity, GitHub ID and commit. They remain in PostgreSQL until an operator removes them, even if the upstream repository changes visibility. Never submit sensitive content. Source redaction is best effort. Public artifacts contain no account IDs or study data. Public snapshot reads remain accessible. Outside local development, submissions, chapter generation and the question bank also require login.

PostgreSQL keeps each user's library, chapter records, submitted answers, assessments and revision topics until removed. Redis locks serialize answer submissions. Account deletion cascades through private tables and leaves shared artifacts and other users intact. The library's **Privacy & deletion** controls affect the active database. They do not purge external backups, GitHub authorizations, browser-local Trackline data or provider logs. GitHub authorizations can be revoked in GitHub settings.

The default mock runs locally. When explicitly configured and budgeted, Gemini receives bounded public evidence and lesson context for generation, or the question, supporting evidence and submitted answer for assessment. Account details and personal notes are excluded. Public generated lessons cache for seven days in Redis. Shared daily usage counters contain aggregate counts. Provider retention depends on the operator's Google agreement.

## Verification


Verified on 11 December 2026 with PostgreSQL, Redis, FastAPI and Celery healthy in Compose.

- `docker compose exec -T -e LIVE_GITHUB=1 api pytest -q` passed all 85 tests in 8.83 seconds. These include live public ingestion, disposable database migration round trips, intercepted OAuth HTTP exchanges, PKCE, state replay and browser binding, rejection of elevated grants, secure cookie flags, session expiry, logout, CSRF, cross-user access attempts and deletion.
- `alembic check` reported no schema drift. Ruff lint and formatting passed for all 52 Python files.
- `pnpm build` exported 53 pages. TypeScript and ESLint passed.
- Chrome Playwright passed all 13 tests in 25.3 seconds. Two independent browser contexts used the same indexed public commit. Saved notes, flashcards and progress survived reload, stayed isolated and remained accessible after the second account was deleted. Interview history, logout and anonymous Trackline flows passed.

The signed-in browser tests use four temporary development identities through `tests/browser_accounts.py` inside the API container with `PYTHONPATH=/service`. Redirect its JSON to an ignored local file, set `REPOREADY_TEST_USERS` to its absolute path, and use the Phase 6 public snapshot fixture with `REPOREADY_COURSE_SNAPSHOT` and frontend port 3000. Run Playwright with traces disabled. Feed the same JSON to the helper's `clean` command on stdin and remove the file afterward. The helper has no HTTP route. Test accounts and the temporary session file were removed after verification.

Live GitHub OAuth was not exercised because OAuth App credentials were unavailable. Verify the registered redirect and cookie behavior on the intended HTTPS domains before rollout. Tests used the mock learning provider. No live Gemini calls were made.
