# Phase 5 — Evidence-grounded learning

## Run locally

Follow the [Phase 1 setup](backend-phase-01.md#local-startup). Reuse the existing database credentials. From `backend/`, run `docker compose up --build -d --wait`. The API applies migration `0003_learning` to create the daily usage ledger. The existing Redis instance holds generated lessons for seven days. No new frontend credentials are required.

Run `pnpm dev` at the repository root. Submit a public repository or open an indexed snapshot. Choose **Learn this repository**, choose a study goal, then open a chapter. The static-export route is `/learn/?id=<snapshot UUID>`. A roadmap read never invokes a provider. Opening a chapter requests its detailed lesson. Switching between Beginner and Technical, viewing a diagram, opening a knowledge check, studying a decision and reviewing flashcards reuse the same response. Completion is stored in the browser under the snapshot and chapter IDs. Trackline keeps its own routes and demonstration content.

## API and data flow

- `GET /api/v1/snapshots/{id}/course` returns the snapshot and commit identifiers, repository name, provider, ordered chapter IDs, titles, objectives, prerequisites and source anchors. The syllabus is deterministic. It prioritizes the application, up to two source files, and supported architecture areas, with package topics for sparse reports. The maximum is 14 chapters. An empty index has an empty syllabus.
- `POST /api/v1/snapshots/{id}/course/{chapter_id}` accepts a JSON object with an optional `goal` value of `orientation`, `implementation` or `revision`. It uses the local development, host, peer and origin checks from submission. Unknown IDs return 404. Invalid input returns 422. Generation limits return 413 or 429. Upstream and cache failures return safe 502 or 503 responses.
- The response combines the outline, selected goal, usage, cache state, provider, evidence dictionary, optional documentation quote and validated lesson. Each lesson includes both explanations, implementation exercise, summary, checks and answers, tradeoffs, possible rationale, an alternative, quick and detailed notes, a definition and flashcards. Provider errors never substitute Trackline or switch providers.
- The [Phase 4 graph](backend-phase-04.md) supplies all diagram endpoints and relationships. The server selects up to five distinct relation types, prioritizing the chapter and nearby definitions, calls, imports and technology signals. It limits each excerpt to six lines and 400 characters, with 1,600 excerpt characters per request and at most half of any file. Source paths and one-based inclusive ranges refer to the stored redacted snapshot. Source links open the corresponding highlighted text.

## Provider configuration

`app/learning/providers.py` defines a provider protocol and registry. The mock uses deterministic reading exercises tied to graph facts. It runs without credentials or outbound AI requests. Gemini uses the server-side [generateContent API](https://ai.google.dev/api/generate-content) and [structured JSON output](https://ai.google.dev/gemini-api/docs/structured-output). The default model follows Google's [Flash migration guidance](https://ai.google.dev/gemini-api/docs/whats-new-gemini-3.8). Confirm model availability and pricing for the intended account before enabling paid generation.

| Setting | Default | Meaning |
| --- | --- | --- |
| AI_PROVIDER | mock | Select mock or gemini explicitly |
| AI_MODEL | gemini-3.8-flash | Gemini model ID |
| AI_API_KEY | empty | Server-only credential supplied to the API service |
| AI_DAILY_REQUESTS | 0 | Gemini disabled until assigned a positive daily request limit |
| AI_DAILY_TOKENS | 0 | Gemini also needs a positive total daily token limit |
| AI_MAX_INPUT_TOKENS | 16000 | Conservative admission estimate using serialized request bytes |
| AI_MAX_OUTPUT_TOKENS | 2048 | Gemini completion limit, byte ceiling for mock responses |
| AI_TIMEOUT | 30 | HTTP timeout in seconds per network operation |
| AI_RETRIES | 1 | Additional attempts for transport errors, 429 and selected 5xx responses |

Only set credentials in the ignored backend environment or server secret store. Recreate the API after configuration changes. For a single bounded live check, use a fresh UTC budget window with one request, zero retries and a token allowance covering one serialized request plus the output ceiling. Open one uncached chapter. Inspect `usage` and `cached`. Restore the offline settings afterward. The test suite does not need a real key.

### Accounting and safety

PostgreSQL serializes daily budget reservations per provider and UTC date. Each attempt reserves the serialized payload byte count plus the configured output cap before network I/O. Successful Gemini calls settle against reported total tokens. Missing usage retains the conservative amount. Failed or interrupted attempts consume a request and retain the reservation to avoid accidental overspending on retries. Mock zero settings allow 10,000 requests and 100 million estimated units per day. These counters are application safeguards, not a billing guarantee. Provider-side quotas remain useful.

The Redis cache key includes repository identity, commit, provider, model and the serialized generation payload, including the goal, evidence, excerpts, prompt, schema and output cap. A lock coalesces simultaneous generation. Cache hits use zero new requests or tokens. Redis data can be lost on restart. PostgreSQL budget counters persist independently.

Repository text is untrusted. Excerpts undergo redaction and filtering of common instruction patterns. The provider receives a separate fixed system instruction, a constrained data packet and no tools. Its API key travels in a header to a fixed HTTPS host with redirects disabled. Response size, strict schema, allowed citation IDs and unsafe content patterns are checked before caching. The model cannot set source links. The UI renders data as text. E1 is the verified implementation observation. A documented rationale is a matching repository quotation with causal language, selected by a simple heuristic. The provider can propose a possible reason under a separate inference label. A valid reference proves the location exists, not that all generated prose is correct. Heuristic filtering cannot eliminate all injection attempts, private data or misinterpretation.

## Verification

Use the [Phase 4 browser fixture procedure](backend-phase-04.md#reproduce-verification). Set `REPOREADY_COURSE_SNAPSHOT` to the UUID of a locally indexed sindresorhus/is-plain-obj snapshot containing index.js. Keep the running API on mock. From the backend directory run the following.

```sh
docker compose exec -T api pytest -q tests/test_learning.py
docker compose exec -T -e LIVE_GITHUB=1 api pytest -q
docker compose exec -T api ruff check .
docker compose exec -T api ruff format --check .
docker compose exec -T api alembic check
docker compose ps
```

From the repository root run `pnpm build`, `pnpm typecheck`, `pnpm lint` and the Phase 4 Playwright command with the additional course snapshot variable. LIVE_GITHUB enables GitHub ingestion tests only. Gemini transport tests use an intercepted client and a fake key.

| Check | Observed result |
| --- | --- |
| Backend | 72 tests passed in 9.54 seconds, including 15 learning cases. Ruff lint passed and 41 Python files passed formatting. |
| Database and runtime | Migration round trip and Alembic check passed. All four Compose services were healthy. |
| Frontend | Next.js exported 52 pages. TypeScript and ESLint passed. |
| Chrome | 11 tests passed in 22.2 seconds. The new test verified goal selection, on-demand loading, both explanation modes, source highlighting, decisions, notebook, flashcards, completion and cache reuse. The lesson and notebook fit a 390 px viewport. |
| Real snapshot, offline provider | All five chapters generated for sindresorhus/is-plain-obj, including index.js, its TypeScript declaration file, testing and CI/CD. |
| Provider and security | Mocked Gemini transport verified JSON configuration, header-only credential handling, 429 retry, timeout cutoff and reported usage. Invalid references, extra fields, unsafe text, budget races and cache invalidation were tested. |
| Live Gemini | Skipped. No configured API key or explicit live budget was available. No live provider compatibility, quality or cost measurement is claimed. |
