# Phase 3 — Deterministic code intelligence

## Read a report

Follow the [local setup](backend-phase-01.md#local-startup), keep the existing database volume and run `docker compose up --build -d --wait` from `backend/`. The rebuilt image includes the pinned Python bindings for Tree-sitter, JavaScript, TypeScript, TSX and Python, plus NetworkX. No database migration, new credential or frontend change is required.

Use the [Phase 2 submission flow](backend-phase-02.md#api-and-lifecycle) or reuse a successful job. Copy its `snapshot_id` into the following command.

```sh
base=http://127.0.0.1:8000/api/v1
snapshot_id=REPLACE_WITH_SNAPSHOT_UUID
curl -fsS "$base/snapshots/$snapshot_id/intelligence"
```

The synchronous GET loads the stored redacted files, closes the database session and computes the report in memory. It never checks out files, imports repository code, installs repository dependencies, contacts GitHub or calls a model. The separate endpoint keeps the Phase 2 file browser, job progress and Trackline contracts unchanged. An unknown snapshot returns 404. An invalid UUID returns 422. Unsupported files remain visible in successful responses.

## Response contract

The response includes `snapshot_id`, `commit_sha` and the collections below. OpenAPI exposes the typed schema at `/docs`. Every evidence object uses a snapshot-relative `path` with inclusive, one-based `start_line` and `end_line`. Look up the same path in the snapshot response. Redaction may have removed lines from the original GitHub file.

| Collection | Interpretation |
| --- | --- |
| files | Stable ID, path, indexed language, containing directory as module (`.` for root), and parsing status. |
| symbols | ID, file ID, parent file or symbol ID, kind, name, parameters, decorators and declaration evidence. Anonymous functions have synthetic labels. |
| imports | One record per binding or side effect. Source and resolved target are file IDs. Scope, module specifier, imported name, alias, type-only flag, loader and evidence retain import details. |
| exports | File to local symbol, with public name, local name and evidence. Python uses public top-level declarations or a literal `__all__` list or tuple. |
| calls | Enclosing symbol or file to callee symbol, with the call expression and call-site evidence. |
| file_dependencies | Directed importer to imported file, with all distinct import ranges per pair. |
| module_dependencies | Same projection across directories. Within-directory imports remain in the file graph. |
| technologies | Name, category and separate evidence lists for `declared`, `referenced` and `configured`. Empty lists mean no matching signal was found. |

Imports, exports and calls carry a null target and an `unresolved` reason when the analyzer cannot establish a link. External packages, missing paths, dynamic imports, ambiguous bindings and re-exports can therefore be inspected without creating phantom graph nodes.

## Analysis decisions and limits

- `app/intelligence/parser.py` walks Tree-sitter nodes iteratively. File IDs hash the numeric GitHub repository ID and case-sensitive path. Symbol IDs hash the parent ID, kind, name and occurrence within that scope. Line shifts preserve identity. Renames, moves and reordering duplicate or anonymous declarations can change it.
- `graph.py` looks up relative JS/TS modules, directory indexes, common .js to .ts mappings and Python packages at the root or under src. It checks lexical definitions, named and default imports, namespaces and simple method receivers. NetworkX directed graphs aggregate the import evidence. Directory relationships describe source layout only.
- `technologies.py` recognizes a finite registry of exact package names across npm manifests, requirements files, PEP 621 dependencies and external import roots. Dockerfile stages, Compose services and known images, and GitHub Actions jobs provide configuration signals. An import establishes a source reference. It cannot establish runtime use, database connectivity or successful authentication. An ORM alone supplies no database engine evidence.
- Unsupported languages such as Java receive `unsupported`. Metadata and prose receive `data`. Grammar errors yield `partial` and error subtrees are skipped. Files exceeding 60,000 syntax nodes, depth 256 or the remaining 30,000-record snapshot budget receive `limit` and contribute no syntax facts. The earlier ingestion size caps still apply. Individual syntax labels are capped at 512 bytes.
- Resolution is partial. Bundler aliases, arbitrary re-exports, dynamic dispatch, full block and type inference, computed package configuration and runtime mutations are outside these rules. Reports are recomputed per request. Keep the service local until access controls and CPU budgets are in place.
- A new language needs a pinned grammar, a mapping from its nodes into the shared facts, language-specific resolution and package rules, and positive and negative fixtures. The evidence schema and graph projections can be reused.

## Verification

```sh
docker compose exec -T api pytest -q tests/test_intelligence.py
docker compose exec -T -e LIVE_GITHUB=1 api pytest -q
docker compose exec -T api ruff check .
docker compose exec -T api ruff format --check .
docker compose exec -T api alembic check
docker compose ps
```

The default suite uses local PostgreSQL and Redis. Setting `LIVE_GITHUB=1` also exercises the worker and SSE through the two Phase 2 public repositories. The Phase 3 fixtures cover React and Next.js without a backend or database, Express with CommonJS, FastAPI, decorators, type declarations, ambiguous imports, shadowing, unsupported Java, malformed input and evidence bounds. The mocked ingestion test checks the HTTP report against persisted redacted data.

### Observed results

All 52 backend tests passed in 8.67 seconds with live GitHub enabled. Ruff lint passed and all 28 Python files passed formatting. Alembic reported no pending schema operations. API, worker, database and Redis all reported healthy.

A separate live submission of [sindresorhus/is-plain-obj](https://github.com/sindresorhus/is-plain-obj/tree/666df7c10035f7e26f27ec214fe5ae3173435f34) produced a 12-file snapshot. Two HTTP requests returned byte-identical 200 responses. The report identified AVA, tsd and GitHub Actions, 13 symbols, eight import bindings, two exports, two local dependencies and 76 calls. It resolved 29 calls and explicitly left 47 unresolved. Both local imports target index.js within the root directory, so there were no cross-directory edges. All 106 evidence occurrences were checked against persisted paths and line counts. This validates range bounds and determinism for that snapshot. It does not measure recall across other projects.
