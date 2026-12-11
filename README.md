# RepoReady

RepoReady indexes public GitHub repositories for browsing in Next.js. The bundled Trackline demo provides a separate interactive course about a fictional issue tracker.

## Run locally

Requires Node.js 20 or later and pnpm.

```sh
pnpm install
pnpm dev
```

Open [localhost:3000](http://localhost:3000) and select **Explore Trackline demo** to use the course locally. **Use demo URL** runs the cancellable simulation. For a real public GitHub URL, start the [Phase 2 backend](docs/backend-phase-02.md), paste the URL and select **Analyze repository** to open the indexed files.

## Learn Trackline

- **Overview and roadmap** introduce the project and recommend a next chapter. Prerequisite links explain the suggested order. Any chapter can be opened directly.
- **Learn** includes 11 chapters and 15 module lessons, with interactive explanations, short source excerpts and knowledge checks. Check an answer correctly to complete a lesson.
- **Architecture** preserves the detailed React Flow explorer, including dependencies, the database diagram, source and engineering decision inspection. Use Ctrl+K or Command+K to search the graph. Give a node focus and press Enter to inspect or Shift+Enter to expand it.
- **Visual playground** has nine simulated trace routes. Choose a sequence or architecture view, play or step through the request, and inspect source, payloads and HTTP status. The successful and failed login traces link to each other.
- **Notes** distinguishes repository material from personal writing. Search, bookmark, mark topics for revision, review flashcards, copy sections or export the full notebook as Markdown.
- **Interview** offers learning, independent practice and a dedicated mock interview. Suggestions and follow-ups come from the fixture. Review flags are self-assessments.
- **Progress** shows completed chapters and modules, sessions in progress, and revision recommendations.

The explanation depth preference controls how much implementation detail is displayed by default. Theme, chapter completion, resume position, personal notes, bookmarks, revision flags and interview answers are stored in the current browser. The Trackline source links open bundled example files.

## Routes

| Route | Experience |
| --- | --- |
| `/` and `/dashboard/` | Landing page and repository library |
| `/snapshot/?id=<uuid>` | Searchable, commit-pinned source snapshot |
| `/repo/trackline/` | Project overview |
| `/repo/trackline/roadmap/` | Learning roadmap |
| `/repo/trackline/architecture/` | Advanced explorer |
| `/repo/trackline/learn/` | Chapter directory |
| `/repo/trackline/learn/[component]/[module]/` | Chapter or module lesson |
| `/repo/trackline/flows/[flowId]/` | Flow library and individual traces |
| `/repo/trackline/notes/` | Revision notebook |
| `/repo/trackline/interview/` and `/repo/trackline/interview/mock/` | Interview preparation and mock interview |
| `/repo/trackline/progress/` | Progress and revision topics |

`src/data/learning-model.ts` defines the learning contracts. `src/data/learning.ts` connects the course to the existing repository, source and request fixtures. `src/data/service.ts` routes public repository requests to `src/data/ingestion.ts` and keeps the Trackline simulation local.

## Verification

```sh
pnpm typecheck
pnpm lint
pnpm build
pnpm exec playwright install chromium
pnpm test
```

The build exports pages into `out/` for static hosting. Playwright serves the export on loopback. Set `REPOREADY_BROWSER=chrome` or `REPOREADY_BROWSER=msedge` to use an installed Chromium browser. The suite tests static route navigation, learning progress, analysis states, graph controls, trace playback, notes and Markdown export, practice, responsive layouts and automated accessibility checks in both themes.
