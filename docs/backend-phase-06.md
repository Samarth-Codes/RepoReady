# Phase 6 — Interview intelligence

## Start a session

Use the [Phase 5 setup](backend-phase-05.md) with `APP_ENV=development` and `AI_PROVIDER=mock`. From `backend/`, run `docker compose up --build -d --wait`. Run `pnpm dev` from the repository root. No database migration or AI credential is needed for this phase's offline workflow.

Open a real indexed repository or its learning roadmap and select **Interview preparation**. The page at `/interview/?id=<snapshot UUID>` reuses the interview workspace and the course's chapter and revision reader. The Trackline interview and mock routes keep their demonstration content.

| Mode | Behavior |
| --- | --- |
| Learn answers | Filter by topic and difficulty, read expected concepts, inspect the reference answer and open highlighted source. |
| Independent practice | Select a question, write an answer before seeing feedback, then try a targeted follow-up. |
| Mock interview | Start with the selected question, then cover up to three other topics at the same difficulty. An incomplete or unsupported response can add one follow-up per main question. |

The sidebar retains answered questions and review topics. Open the related chapter or revision notes from feedback, then return to the same interview. Accessing a lesson uses the existing course cache and generation budget. Refreshing the tab restores the latest session through a tab-scoped session ID. A new session replaces the tab's pointer. Old records expire in Redis.

## Grounding and evaluation

The question bank uses the Phase 5 course and Phase 4 graph. Questions are assembled deterministically from typed relationships, source symbols, modules, schema keys and inferred request evidence. Each question has a stable identifier, difficulty, category, expected concepts, reference answer, chapter ID and title, and a fact with an indexed file and inclusive line range. The server selects the references. A model cannot redirect a learner to a different file or chapter.

The full-stack fixture covers project overview, technology fundamentals, implementation details, architecture, database, authentication, APIs, security, performance, scalability and engineering trade-offs. Only supported categories are offered. Performance, scaling and security questions ask how to investigate or verify a property. They do not claim measured outcomes. Beginner tasks focus on explanation, intermediate tasks add verification, and advanced tasks ask about a failure mode and supporting evidence.

The deterministic mock checks expected terms, selected synonyms, relationship wording, simple contradictions and response length. It can miss paraphrases, unsupported claims and subtle technical errors. The Gemini option uses the existing server-only transport with a separate JSON rubric. It receives the selected question, its small evidence packet and the submitted answer. It has no tools. The server validates concept indices, checks the response for unsafe content and computes missing concepts, completeness, revision topics and the improved answer. Common unverified achievement claims and grading-instruction patterns receive zero completeness and an unsupported rating. All feedback is an educational assessment. It is unsuitable for hiring decisions or verifying an individual's contributions.

Follow-ups are generated locally from the previous assessment. Unsupported claims trigger an evidence check, missing concepts trigger focused questions, and a well-supported practice answer leads to a verification exercise. Feedback and history link to the same source-backed lesson.

## API and limits

All routes below use the prefix `/api/v1/snapshots/{id}/interview`. Local development, host, peer and origin checks apply to the entire router. Successful responses carry `Cache-Control: no-store`.

| Method and suffix | Contract |
| --- | --- |
| GET at the prefix | Read the filtered question bank, provider and repository name. No provider call. |
| POST `/sessions` | Supply `{"mode":"practice","question_id":"<bank ID>"}` or use `mock`. Returns 201 and an ordered session with a random UUID. |
| GET `/sessions/{sid}` | Restore the current question, remaining queue count, attempts left and completed turns. |
| POST `/sessions/{sid}/answers` | Supply `{"question_id":"<current ID>","answer":"..."}`. Returns the new state, including the assessed turn and any follow-up. |

- The session store expires one hour after creation. It retains submitted answer text and assessments during that period. Redis loss can end a session early. There is no authenticated ownership. Local users with a session ID and its snapshot ID can read that record. Do not enter secrets or private information.
- A Redis lock serializes submissions. Stale or duplicate questions return 409. Expired or mismatched sessions return 404. Non-local access returns 403. Blank, oversized or credential-like answers are rejected with 422. Answer length is capped at 1,600 characters.
- Each session permits eight assessment attempts, including failures. There is one provider attempt per submission with no automatic retries. The Gemini completion cap is the lower of 900 and the configured output limit. PostgreSQL enforces shared daily provider request and token limits as described in [Phase 5](backend-phase-05.md). Exhausted budgets return 429. Question assembly, history and follow-up selection do not spend provider tokens.
- The question bank intentionally includes answers for studying. The practice interface hides them until submission. This is a study tool with no exam anti-cheating guarantees.

## Verification

From `backend/` with the development stack running, execute the following.

```sh
docker compose exec -T api pytest -q tests/test_interview.py
docker compose exec -T -e LIVE_GITHUB=1 api pytest -q
docker compose exec -T api ruff check .
docker compose exec -T api ruff format --check .
docker compose exec -T api alembic check
docker compose ps
```

Use the [Phase 4 fixture procedure](backend-phase-04.md#reproduce-verification) and [Phase 5 browser variables](backend-phase-05.md#verification). Set `REPOREADY_COURSE_SNAPSHOT` to an indexed sindresorhus/is-plain-obj snapshot. The live switches enable public GitHub checks. Assessment tests require the deterministic mock. No live AI requests were made.

### Observed results

| Check | Result |
| --- | --- |
| Backend | 80 tests passed in 10.29 seconds, including eight interview tests. Ruff lint passed and formatting passed for 47 Python files. Alembic reported no pending operations. All four services were healthy. |
| Fixtures | All 33 reference answers across 11 topics and three levels passed the offline rubric. Reversed relationships, unsupported outcomes, injected instructions, duplicate submissions, snapshot mismatches and session limits were tested. |
| Real snapshot | The local is-plain-obj bank contained 24 questions across eight topics. It omitted unsupported database, authentication and API categories. |
| Frontend | Next.js exported 53 pages. TypeScript and ESLint passed. All 12 Chrome tests passed in 30.1 seconds. The interview test covered practice, assessment, refresh, source-linked lesson and notebook review, a follow-up and mock mode. Width checks passed at 320, 768, 1024 and 1440 pixels. |
| Repeatability | The first full run exposed a Phase 5 test reusing a cached second commit. The test now gives both fixture commits fresh IDs. The final run passed without flushing Redis. |
