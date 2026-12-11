# Phase 4 — Architecture and visualization engine

## Explore a repository

Use the [Phase 1 local setup](backend-phase-01.md#local-startup). In `backend/`, run `docker compose up --build -d --wait` with the existing environment and database. No new secret, schema migration or installed repository dependency is needed. Start the frontend with `pnpm dev` from the repository root and open [RepoReady](http://localhost:3000).

Paste a public GitHub URL and select **Analyze repository**. The completed job opens `/snapshot/?id=<snapshot_id>`. The visualization and file reader share the same stored, redacted commit. Existing snapshots can be reopened directly. Select a node to see adjacent modules, technologies, files and evidence. Follow a connection to change focus or open a source reference to highlight its line range. Double-click or press Shift+Enter on a node to open its first contained item or source. The graph supports zoom, pan, search and pages of 30 nodes. Connections to off-page nodes remain accessible in the inspector.

**Database** displays table cards with a four-field preview and all fields in the inspector. **Request flows** lists statically inferred steps and marks partial results. Failure to load a report leaves indexed files available and offers a retry. Trackline continues to use its dedicated demonstration and learning routes.

## API

```sh
curl -fsS "http://127.0.0.1:8000/api/v1/snapshots/$snapshot_id/visualizations"
```

This read-only GET projects [Phase 3](backend-phase-03.md) on demand. It accepts the snapshot UUID from a completed job. It returns 404 for an unknown snapshot, 422 for a malformed ID, and a typed report on success. The browser verifies both snapshot ID and commit SHA. The report contains `snapshot_id`, `commit_sha`, `nodes`, `edges`, `flows`, `unresolved_imports` and `unresolved_calls`. OpenAPI documents the full response at `/docs`.

| View | Evidence and relationships |
| --- | --- |
| Application | Root and supported areas. Referenced imports, configuration, schema declarations, test paths and HTTP operations supply evidence. Manifest declarations alone never activate an area. Larger overviews keep membership links in the inspector and draw inferred requests and queries on the canvas. |
| Technologies and modules | Directory nodes, technology nodes, import edges and separate declared, referenced and configured links. |
| Dependencies | Indexed files, resolved imports and matching HTTP requests. File and directory membership use the beginning of the indexed file as the navigation anchor. |
| Functions and classes | Symbol declarations, parent-child containment and resolved calls. Unresolved calls are counted without creating synthetic targets. |
| Database | Entity nodes carry field types, primary-key flags and literal foreign-key targets. A foreign-key edge requires a single matching table and a declared target column. |
| Request flows | Stable workflow and step IDs, HTTP method and path, static inference marker, partial flag and source-linked steps. Branch labels distinguish explicit success and failure statuses. |

Node kinds and edge types distinguish membership, definitions, usage, imports, calls, requests and foreign keys. IDs use the repository identity and logical keys, reusing Phase 3 file and symbol IDs. References contain relative paths and one-based inclusive lines in the stored files. Changes to anonymous declaration order or repeated endpoint occurrences can change their IDs.

## Coverage and limits

- SQL support covers simple CREATE TABLE statements in indexed SQL files, including migrations, inline constraints and single-column foreign keys. The Python reader handles SQLAlchemy Column and mapped_column declarations with literal table names, Table calls and Alembic create_table. It never applies a migration. This is a view of declarations across files. Historical duplicates remain separate. ALTER TABLE, migration ordering, schema-qualified names, composite foreign keys and dynamic model factories are outside this subset.
- The HTTP reader uses Tree-sitter for literal fetch and Axios requests, Express method registrations and FastAPI or Flask method decorators. It joins a relative request to a unique route by method and exact path, ignoring the query string for matching. Ambiguous, external and unmatched endpoints remain separate. Mounted routers, dynamic URLs, framework rewrites and global middleware chains may be missed.
- Route-local handlers and resolved calls provide candidate execution steps. Database operations use recognized driver imports and receiver/method patterns. Status codes are syntax evidence. Source order and branch markers cannot establish runtime order, reachability or the result of a request. Following calls stops at cycles, depth eight or the step guard, and considers at most 20 route handlers.
- All projections use local data. No model, remote analysis service, repository checkout or repository code execution is involved. Processing remains subject to the ingestion and syntax limits. These reports are computed per request and intended for the local development stack.

## Reproduce verification

From `backend/`, with the stack running, run the following in a POSIX shell. The last command creates a browser fixture directly from the backend's controlled source files.

```sh
docker compose exec -T api ruff check .
docker compose exec -T api ruff format --check .
docker compose exec -T api alembic check
docker compose exec -T -e LIVE_GITHUB=1 api pytest -q
docker compose exec -T -e PYTHONPATH=/service/tests:/service api python -c 'import json
from test_visualization import SOURCES, make_snapshot, visualize
s=make_snapshot(SOURCES)
print(json.dumps({"snapshot":s.model_dump(mode="json"),"report":visualize(s).model_dump(mode="json")}))' > /tmp/repoready-graph.json
```

From the repository root, use a browser-accessible fixture path and an API-allowed origin. The following example uses Chrome and port 3000. Stop any other server on that port before starting the Playwright web server.

```sh
pnpm build
pnpm typecheck
pnpm lint
REPOREADY_GRAPH_FIXTURE=/tmp/repoready-graph.json REPOREADY_LIVE=1 \
  REPOREADY_BROWSER=chrome REPOREADY_PORT=3000 pnpm test --workers=2
```

The live test submits a public URL through the landing page and uses the running worker, API, database and graph. The full-stack fixture test intercepts the two snapshot reads with the generated backend data. A separate failed-response test checks the retry state and absence of fictional content.

### Observed results

| Check | Result |
| --- | --- |
| Backend | 57 tests passed in 7.72 seconds with live GitHub enabled. Ruff lint and formatting passed for 34 files. |
| Runtime | API, worker, PostgreSQL and Redis healthy. Alembic reported no pending operations. |
| Frontend | Next.js exported 51 pages. TypeScript and ESLint passed. |
| Chrome | All 10 Playwright tests passed in 21.6 seconds. The live is-plain-obj submission opened the Testing category, root module, index.js and isPlainObject declaration. Unsupported database and flow views showed empty states. |
| Full-stack fixture | Verified the React to Express request, controller, middleware, database call, HTTP 401 and 200 branches, table relationship, evidence navigation and 390 px viewport. The mobile document width stayed at 390 px. |
| Compatibility | Trackline navigation, learning progress, notes, interview answers, graph controls, demo sequences, themes, snapshot filtering and failure handling passed. |
