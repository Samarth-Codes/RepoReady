import { files } from "./files";
import { flows } from "./flows";
import type { ArchitectureEdge, ArchitectureNode, EngineeringDecision, InterviewQuestion, Module, Repository, Technology } from "./types";

const technologies = {
  frontend: { name: "React", icon: "react", tone: "blue" },
  backend: { name: "Express", icon: "express", tone: "green" },
  database: { name: "PostgreSQL", icon: "postgresql", tone: "violet" },
  cache: { name: "Redis", icon: "redis", tone: "rose" },
  auth: { name: "JSON Web Tokens", icon: "jwt", tone: "orange" },
  integration: { name: "Label Catalog API", icon: "catalog", tone: "cyan" },
  deployment: { name: "Docker", icon: "docker", tone: "blue" },
  ci: { name: "GitHub Actions", icon: "githubactions", tone: "slate" },
} satisfies Record<string, Technology>;
type Group = keyof typeof technologies;

const component = (id: Group, category: string, description: string): ArchitectureNode =>
  ({ id, category, title: technologies[id].name, description, technology: technologies[id], kind: "architecture" });
const architecture = [
  component("frontend", "Frontend", "React pages for signing in, browsing issues, and managing work."),
  component("backend", "Backend", "Express routes handle application requests and coordinate the services behind Trackline."),
  component("database", "Database", "Relational storage for accounts and issues with indexed author lookups."),
  component("cache", "Caching", "Short-lived, per-user issue lists reduce repeated database reads."),
  component("auth", "Authentication", "Password verification and signed tokens protect access to account data."),
  component("integration", "External API", "An HTTP adapter pulls issue labels from a fictional catalog."),
  component("deployment", "Deployment", "Docker Compose defines the web, API, database, and cache services."),
  component("ci", "CI/CD", "Tests and builds run on pushes and pull requests."),
];

const modules: (Module & { paths: string[] })[] = [];
function module(id: string, parent: Group, title: string, description: string, paths: string[]) {
  modules.push({ id, parent, title, description, category: title, technology: technologies[parent], kind: "module", paths });
}
module("pages", "frontend", "Application pages", "Render client routes and collect inputs for the issue API.", ["web/pages/Login.tsx", "web/pages/Register.tsx", "web/pages/Dashboard.tsx", "web/pages/NewIssue.tsx", "web/pages/Labels.tsx"]);
module("client", "frontend", "API client", "Encodes JSON requests and attaches authorization.", ["web/lib/api.ts"]);
module("session", "frontend", "Session state", "Holds the active bearer token in browser memory.", ["web/lib/session.ts"]);
module("routing", "backend", "HTTP routing", "Dispatches feature endpoints and serializes failures.", ["api/routes.ts", "api/server.ts"]);
module("issues", "backend", "Issue service", "Reads issue lists, creates records, and maintains their cached copies.", ["api/services/issues.ts"]);
module("validation", "auth", "Session middleware", "Validates credentials and verifies signatures.", ["api/middleware/session.ts"]);
module("identity", "auth", "Identity service", "Verifies passwords and issues reusable tokens.", ["api/services/auth.ts"]);
module("schema", "database", "Database schema", "Defines accounts, issues, and their constraints.", ["db/schema.sql"]);
module("pool", "database", "Connection pool", "Reuses PostgreSQL connections for service queries.", ["api/storage/db.ts"]);
module("redis", "cache", "Redis client", "Provides cache read, write, and invalidation operations.", ["api/storage/cache.ts"]);
module("cache-policy", "cache", "Cache policy", "Documents the TTL and key invalidation strategy.", ["docs/architecture.md"]);
module("catalog", "integration", "Catalog adapter", "Fetches issue labels with a bounded request timeout.", ["api/services/catalog.ts"]);
module("containers", "deployment", "Service topology", "Defines container configuration and service dependencies.", ["deploy/compose.yml"]);
module("proxy", "deployment", "Web reverse proxy", "Serves the SPA and forwards API traffic.", ["deploy/web.conf"]);
module("workflow", "ci", "Verification workflow", "Installs dependencies, runs tests, and builds the application.", [".github/workflows/ci.yml"]);

const fileNodes = modules.flatMap(({ paths, id, technology }) => paths.flatMap<ArchitectureNode>((path) => {
  const file = files.find((entry) => entry.path === path)!;
  return [
    { id: path, parent: id, kind: "file", category: "Source file", title: path.split("/").at(-1)!, technology, description: file.description, source: { file: path, line: 1 } },
    ...file.symbols.map<ArchitectureNode>((symbol) => ({
      id: path + "#" + symbol.name, parent: path, kind: "symbol", category: "Code symbol", title: symbol.name,
      description: symbol.explanation, technology, source: { file: path, line: symbol.line },
    })),
  ];
}));

const entity = (id: string, title: string, description: string, fields: NonNullable<ArchitectureNode["fields"]>, line: number): ArchitectureNode =>
  ({ id, title, description, fields, category: "Table", kind: "entity", technology: technologies.database, source: { file: "db/schema.sql", line } });
const entities = [
  entity("table-issues", "issues", "Each issue belongs to a single author.", [
    { name: "id", type: "bigint", key: "PK" }, { name: "author_id", type: "uuid", key: "FK" },
    { name: "title", type: "text" }, { name: "status", type: "text" },
  ], 8),
  entity("table-users", "users", "An account can author many issues.", [
    { name: "id", type: "uuid", key: "PK" }, { name: "email", type: "text", key: "UQ" },
    { name: "password_hash", type: "text" }, { name: "role", type: "text" },
  ], 1),
];

const edge = (source: string, target: string, label: string): ArchitectureEdge => ({ id: source + ">" + target, source, target, label });
const packages = [...new Set(files.flatMap((file) => file.packages))].map<ArchitectureNode>((name) => ({
  id: "package:" + name, kind: "package", category: "Package", title: name, description: "Used by " + files.filter((file) => file.packages.includes(name)).map((file) => file.path).join(", ") + ".",
  technology: { name, icon: "package", tone: "slate" },
}));
const edges = [
  edge("frontend", "backend", "REST / JSON"),
  edge("backend", "auth", "Verify session"),
  edge("backend", "database", "SQL queries"),
  edge("backend", "cache", "Cache-aside"),
  edge("backend", "integration", "HTTPS"),
  edge("deployment", "backend", "Runs API"),
  edge("ci", "deployment", "Verifies app"),
  edge("pages", "client", "Calls"),
  edge("pages", "session", "Stores token"),
  edge("client", "session", "Reads token"),
  edge("routing", "issues", "Invokes"),
  edge("routing", "validation", "Authorizes"),
  edge("routing", "identity", "Invokes"),
  edge("issues", "pool", "Queries"),
  edge("issues", "redis", "Reads / writes"),
  edge("identity", "pool", "Queries"),
  edge("routing", "catalog", "Fetches labels"),
  edge("proxy", "containers", "Forwards /api"),
  ...files.flatMap((file) => [
    ...file.imports.map((target) => edge(file.path, target, "Imports")),
    ...file.packages.map((name) => edge(file.path, "package:" + name, "Depends on")),
  ]),
  edge("table-issues", "table-users", "N : 1 · author_id"),
];

const decisions: EngineeringDecision[] = [
  { node: "frontend", title: "Shared API client", evidence: "Verified",
    observation: "Page modules call the same request helper for JSON and HTTP errors.",
    rationale: "Centralizing request mechanics may reduce repeated code and inconsistent error handling.",
    advantage: "Pages share a single response and authentication contract.",
    disadvantage: "A single client requires a deliberate design for cancellation and response typing.",
    alternative: "Use a typed client generated from an OpenAPI contract.",
    scale: "A generated client can become more attractive as endpoint count grows.",
    security: "Attaching the token in one helper makes authorization headers easier to audit.",
    source: { file: "web/lib/api.ts", line: 3 } },
  { node: "backend", title: "Thin route handlers", evidence: "Verified",
    observation: "Express handlers delegate data access and business logic to service functions.",
    rationale: "This separation may make it easier to test service logic independently of HTTP.",
    advantage: "Services can be exercised with fixtures and mocked dependencies.",
    disadvantage: "Tracing a feature can require following several modules.",
    alternative: "Co-locate handlers and service logic in feature modules.",
    scale: "Clear service boundaries give teams a place to split complex feature logic.",
    security: "Authentication and role checks remain visible at the HTTP boundary.",
    source: { file: "api/routes.ts", line: 14 } },
  { node: "database", title: "Author-based relational model", evidence: "Verified",
    observation: "Issues reference users through a foreign key and have an author-and-ID index.",
    rationale: "The index aligns with the issue-list query's filter and ordering.",
    advantage: "The constraint prevents issues with missing authors.",
    disadvantage: "Maintaining the index adds write overhead.",
    alternative: "Add keyset pagination or a separate read model as lists grow.",
    scale: "Pagination bounds response size for users with many issues.",
    security: "Storage constraints are complemented by a viewer-scoped query.",
    source: { file: "db/schema.sql", line: 8 } },
  { node: "cache", title: "Per-user cache-aside", evidence: "Documented",
    observation: "The design note records a 60-second TTL and deletion after a write.",
    rationale: "The documented goal is to keep repeat dashboard reads off PostgreSQL.",
    advantage: "Repeat visits can reuse the same serialized issue list.",
    disadvantage: "Concurrent fills and writes may briefly produce a stale result.",
    alternative: "Use versioned cache keys or query PostgreSQL directly.",
    scale: "High-traffic keys may need request coalescing on cache misses.",
    security: "Cache keys include the authenticated author ID to isolate results.",
    source: { file: "docs/architecture.md", line: 3 } },
  { node: "auth", title: "Short-lived bearer sessions", evidence: "Inferred",
    observation: "The service signs tokens for 15 minutes and the browser keeps them in memory.",
    rationale: "The short lifetime may have been chosen to bound the useful lifetime of a leaked token.",
    advantage: "A signature can be verified on any API instance with the signing secret.",
    disadvantage: "A page reload removes the session, and issued tokens remain valid until expiration.",
    alternative: "Use a server-side session with an HttpOnly cookie and explicit revocation.",
    scale: "Verification requires local computation and shared secret management.",
    security: "Protect the signing secret and keep permission changes in mind when selecting a token lifetime.",
    source: { file: "api/services/auth.ts", line: 12 } },
  { node: "integration", title: "Bounded upstream calls", evidence: "Verified",
    observation: "The adapter uses a two-second timeout and maps upstream HTTP failures to 502.",
    rationale: "A deadline may prevent a slow upstream from holding the application response indefinitely.",
    advantage: "Callers get a bounded wait when the catalog is slow.",
    disadvantage: "Transient upstream failures still reach the caller.",
    alternative: "Use a fallback from a short-lived label cache.",
    scale: "A fallback can reduce synchronized upstream retries during an outage.",
    security: "The upstream URL is fixed in the fixture.",
    source: { file: "api/services/catalog.ts", line: 2 } },
  { node: "deployment", title: "Compose service boundaries", evidence: "Verified",
    observation: "The manifest defines separate web, API, database, and cache services.",
    rationale: "A local service topology may make the application's dependencies easier to reproduce.",
    advantage: "The API can address Redis and PostgreSQL by service name.",
    disadvantage: "Startup ordering alone does not establish application readiness.",
    alternative: "Add service health checks and explicit startup probes.",
    scale: "Production scheduling and managed data stores need their own deployment decisions.",
    security: "Database credentials and JWT signing material are passed through the environment.",
    source: { file: "deploy/compose.yml", line: 1 } },
  { node: "ci", title: "Verification on pull requests", evidence: "Insufficient evidence",
    observation: "The workflow runs tests and builds. The fixture contains no branch protection configuration.",
    rationale: "The available files cannot establish whether merge approval depends on the check.",
    advantage: "Contributors can see failing builds before merging.",
    disadvantage: "A workflow may report failure without preventing a merge.",
    alternative: "Require the verification job in repository protection settings.",
    scale: "Splitting independent jobs can improve feedback time on larger projects.",
    security: "Production release controls cannot be inferred from this workflow.",
    source: { file: ".github/workflows/ci.yml", line: 2 } },
];

function question(node: string, difficulty: InterviewQuestion["difficulty"], prompt: string, hint: string, answer: string, followUp: string): InterviewQuestion {
  return { id: node + "-" + difficulty, node, difficulty, prompt, hint, answer, followUp };
}
const questions = [
  question("frontend", "Beginner", "What happens between submitting the login form and seeing the dashboard?", "Follow Login.tsx to the API client and back.", "The form checks the inputs, posts to /login, stores the token in memory, and navigates to the dashboard.", "What happens after a full page refresh?"),
  question("backend", "Intermediate", "Where does Trackline draw the line between HTTP handling and issue logic?", "Read the /issues route and listIssues together.", "The route validates the session and responds with JSON. The issue service decides how to read and write the database and cache.", "Where would you put pagination validation?"),
  question("database", "Advanced", "How does the schema support the issue-list query?", "Compare the WHERE and ORDER BY clauses to the index columns.", "The composite index starts with author_id and sorts by id descending, matching the author-scoped newest-first lookup.", "How would you paginate with that index?"),
  question("cache", "Advanced", "When can a newly created issue be missing from the next cached list?", "Consider the timing of a cache fill during a write.", "A reader can fetch an old result before the insert and cache it after the writer invalidates the key. The TTL bounds its lifetime.", "How could versioned keys change that race?"),
  question("auth", "Intermediate", "How does Trackline distinguish authentication from authorization?", "Compare requireSession with the editor check.", "Middleware verifies the token to authenticate the caller. The write handler checks the authenticated viewer's role before creating a record.", "What happens if the role is changed while a JWT is still valid?"),
  question("integration", "Intermediate", "How does the application handle a slow label provider?", "Find the deadline in the catalog adapter.", "The adapter sets a two-second abort deadline. A timeout reaches the generic route error handler; upstream HTTP failures are mapped to 502.", "How would a label cache change the failure behavior?"),
  question("deployment", "Beginner", "What services does the Compose stack start?", "Read the service names in compose.yml.", "Web, API, PostgreSQL and Redis. The web container proxies /api to the Express service.", "How would you check that the dependencies are ready?"),
  question("pages", "Beginner", "Which state belongs to the dashboard page?", "Read the hooks in Dashboard.tsx.", "The dashboard owns the issues and error messages it renders. It delegates the HTTP request and token handling to the API client.", "Where would you add a loading state?"),
  question("client", "Intermediate", "What contract does request expose to callers?", "Trace fetch, response.json, and the status check.", "Callers pass a path and optional method and body. The helper handles JSON and the bearer header, then resolves with parsed data or throws an error.", "How would you handle a response with an empty body?"),
  question("session", "Beginner", "Where is the active bearer token stored?", "Read the module-level variable in session.ts.", "The token lives in memory and can be read by the API client. A full reload clears it.", "What would change with cookie-based sessions?"),
  question("routing", "Intermediate", "How does the router represent service errors?", "Read the final router.use handler.", "Known errors supply an HTTP status and a message. Unexpected errors get a generic 500 response.", "How would you add structured logging for unexpected errors?"),
  question("issues", "Advanced", "Which operations in createIssue can fail independently?", "Separate the PostgreSQL insert from the Redis delete.", "The insert can succeed while the cache deletion fails. A caller may see an error even though the issue exists, and the previous cached list can survive until expiration.", "How would you design safe retries?"),
  question("validation", "Intermediate", "Which inputs are checked before reaching the login service?", "Read validateCredentials and requireSession separately.", "Credential validation checks input types, email shape, and minimum password length. Protected routes use separate token verification.", "How would you share validation with the browser?"),
  question("identity", "Advanced", "What data is returned from registration, and what data stays in storage?", "Read the INSERT RETURNING clause.", "The service returns the generated ID. The email and derived password hash remain in PostgreSQL, where a uniqueness constraint protects the account identity.", "How should duplicate emails be represented at the HTTP boundary?"),
  question("schema", "Intermediate", "How does the schema enforce the relationship between users and issues?", "Find the author_id reference.", "The foreign key requires a valid users.id for every issue. A user can author multiple issues.", "What happens when deleting a user who still has issues?"),
  question("pool", "Beginner", "Why is the exported PostgreSQL pool shared?", "Find the modules importing db.", "The identity and issue services reuse the same connection pool instead of opening a connection for each query.", "Which settings would you tune with multiple API replicas?"),
  question("redis", "Beginner", "Where does the Redis client get its connection settings?", "Follow cache.ts to the Compose environment.", "The client reads REDIS_URL. Compose supplies the internal Redis service address to the API.", "Where does the API wait for the cache connection?"),
  question("cache-policy", "Advanced", "Why does the cache policy combine deletion with expiration?", "Read the architecture note and createIssue.", "Deletion makes the next read fetch fresh data after a normal write. Expiration limits how long an old key can persist when invalidation races or fails.", "What would you monitor to quantify stale reads?"),
  question("catalog", "Intermediate", "What outcome does the catalog adapter return for an upstream HTTP error?", "Read the response.ok check.", "It throws an error with status 502, which the shared Express error handler sends to the client.", "How does a network timeout differ from an upstream HTTP error here?"),
  question("containers", "Beginner", "How does the API resolve the cache service?", "Read the service name and REDIS_URL.", "Compose exposes services on a shared network, so the API can use cache:6379 as the Redis address.", "What additional settings would production Redis need?"),
  question("proxy", "Intermediate", "What path does Express receive when the browser calls /api/issues?", "Compare the location prefix to the proxy_pass URL.", "The trailing slash on proxy_pass replaces /api/ with /. Express receives /issues.", "How could you expose the API under a different prefix?"),
  question("workflow", "Beginner", "What does the CI check do before building?", "Read the ordered workflow steps.", "It checks out the repository, sets up Node, installs locked dependencies, and runs tests before building.", "Which step would catch a broken lockfile?"),
  question("ci", "Beginner", "Which events run the verification workflow?", "Check the workflow trigger.", "A push or pull request triggers dependency installation, tests and the build.", "Where would you require the check to pass before merging?"),
];

export const demo: Repository = {
  id: "trackline", name: "trackline", owner: "repoready-demo", branch: "main", demo: true,
  description: "A full-stack issue tracker with authenticated workspaces, Redis-backed reads, and an external label catalog.",
  nodes: [...architecture, ...modules, ...fileNodes, ...entities, ...packages], edges, files, decisions, questions, flows,
};
