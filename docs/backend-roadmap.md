# RepoReady backend roadmap

| Phase | Status | Exit criteria |
| --- | --- | --- |
| 1. Foundation | Implemented | Local submission reaches Celery through Redis and streams progress. PostgreSQL retains jobs across restarts. See [Phase 1 verification](backend-phase-01.md). |
| 2. GitHub ingestion | Implemented | A public URL produces a searchable, commit-pinned snapshot through the asynchronous API. See [Phase 2 results and limits](backend-phase-02.md). |
| 3. Deterministic code intelligence | Implemented | Snapshot reports expose technology evidence, symbols, imports, exports, file and module dependencies, and partial call graphs. See [Phase 3 contracts and verification](backend-phase-03.md). |
| 4. Architecture and visualization | Implemented | Explore four evidence-backed graph levels, supported database declarations and static request flows in a real snapshot. See [Phase 4 verification and limits](backend-phase-04.md). |
| 5. AI learning engine | Implemented, live Gemini unverified | A snapshot opens an evidence-linked roadmap and on-demand chapters with diagrams, engineering decisions and revision materials. See [Phase 5 controls and verification](backend-phase-05.md). |
| 6. Interview intelligence | Implemented locally | Source-backed questions, independent practice, mock sessions, educational feedback and revision links. See [Phase 6 verification and limits](backend-phase-06.md). |
| 7. Authentication and persistence | Implemented, live OAuth unverified | GitHub sign-in, private libraries, progress, notes, cards, interview history and deletion. See [Phase 7 setup and verification](backend-phase-07.md). |
| 8. Production readiness | Hardened and tested locally. Launch on hold | [Load results and remaining gates](backend-phase-08.md) and [deployment runbook](production-deployment.md). Queue saturation, live identity, TLS and operational checks remain. |
| Later phases | Awaiting scope | Use a staging capacity target and rollout decision before public availability. |

Public repository indexing, visualization, course generation and interview practice are available in local development. The learning engine defaults to an offline mock. Gemini requires explicit configuration and budgets. Trackline remains a separate demo. Interview sessions require a signed-in owner. Local development still supports anonymous public analysis and chapter generation. Private repositories remain unsupported.
