import type { Concept, InteractiveVisualization, KnowledgeCheck, LearningChapter, Lesson, RevisionNote } from "./learning-model";
import { demo } from "./repository";

export const repoPath = "/repo/" + demo.id;
export const architectureNodes = demo.nodes.filter((node) => node.kind === "architecture");
export const lessonPath = (chapter: string, module?: string) => repoPath + "/learn/" + chapter + (module ? "/" + module : "");
const concept = (term: string, explanation: string): Concept => ({ term, explanation });
const check = (question: string, choices: string[], answer: number, explanation: string): KnowledgeCheck => ({ question, choices, answer, explanation });
const sequence = (title: string, entries: [string, string, string?][]): InteractiveVisualization => ({
  kind: "sequence", title, steps: entries.map(([title, detail, node]) => ({ title, detail, node })),
});

const moduleVisuals: Record<string, [string, string, string][]> = {
  pages: [["Open dashboard", "The page mounts and requests issues." ,"frontend"], ["Receive JSON", "The API returns the issues for this user.", "backend"], ["Render list", "React renders one item for each issue.", "frontend"]],
  client: [["Read token", "The helper reads the token from browser memory.", "frontend"], ["Send request", "It includes the token in an Authorization header when one exists.", "backend"], ["Decode result", "It parses JSON and throws for an unsuccessful HTTP response.", "frontend"]],
  session: [["Sign in", "The response contains a signed token.", "auth"], ["Store in memory", "setSession updates a module-level variable.", "frontend"], ["Reload page", "A fresh page starts with an empty session variable.", "frontend"]],
  routing: [["Match path", "Express looks up the method and route.", "backend"], ["Call service", "The route delegates to a feature-specific service.", "backend"], ["Respond", "Express serializes the result or uses shared error middleware.", "backend"]],
  issues: [["Identify author", "The route passes the verified viewer ID.", "backend"], ["Find issue list", "The service checks the author's Redis key.", "cache"], ["Read on miss", "PostgreSQL returns the rows when Redis has no entry.", "database"]],
  validation: [["Read bearer header", "Middleware extracts the scheme and token.", "auth"], ["Verify token", "jwt.verify checks the signature and claims.", "auth"], ["Continue or reject", "Only an authenticated request reaches the protected handler.", "backend"]],
  identity: [["Find account", "Look up the record by email.", "database"], ["Compare password", "bcrypt compares the submission with the stored hash.", "auth"], ["Sign token", "The service signs the account ID and role.", "auth"]],
  schema: [["Start at issues", "Each issue has an author_id.", "database"], ["Follow the key", "author_id references users.id.", "database"], ["Enforce the relation", "The foreign key rejects a missing author.", "database"]],
  pool: [["Ask the pool", "A service calls db.query.", "backend"], ["Use a connection", "The pool handles a PostgreSQL connection.", "database"], ["Return rows", "The caller receives the query result.", "backend"]],
  redis: [["Read config", "The client gets its endpoint from REDIS_URL.", "deployment"], ["Connect at startup", "The API awaits the client connection.", "backend"], ["Use cache operations", "The issue service reads, sets, and deletes keys.", "cache"]],
  "cache-policy": [["Find a key", "A matching key can supply an issue list.", "cache"], ["Update an issue list", "After creating an issue, the service deletes its old key.", "backend"], ["Refill later", "On the next miss, the service gets fresh rows.", "database"]],
  catalog: [["Request labels", "Express calls lookupLabels.", "backend"], ["Wait up to two seconds", "A deadline applies to the fetch.", "integration"], ["Return or signal failure", "Upstream HTTP failures become a 502.", "backend"]],
  containers: [["Web container", "Serves the browser interface.", "deployment"], ["API container", "Express handles API requests.", "backend"], ["Data services", "PostgreSQL persists issues and Redis caches lists.", "database"]],
  proxy: [["Browser calls /api/issues", "The web container receives the request.", "frontend"], ["Proxy strips the prefix", "Nginx forwards /issues to api:3000.", "deployment"], ["API matches /issues", "Express handles the forwarded request.", "backend"]],
  workflow: [["Push or pull request", "The workflow is triggered.", "ci"], ["Install and test", "npm ci installs locked packages, then tests run.", "ci"], ["Build", "The workflow runs the application build.", "ci"]],
};

function modulesFor(component: string): Lesson[] {
  return demo.nodes.filter((node) => node.parent === component && node.kind === "module").map((node) => {
    const question = demo.questions.find((entry) => entry.node === node.id)!;
    const fileIds = demo.nodes.filter((child) => child.parent === node.id).map((child) => child.id);
    const file = demo.files.find((entry) => fileIds.includes(entry.path));
    const symbol = file?.symbols[0];
    const illustration = moduleVisuals[node.id];
    const contrast = demo.decisions.find((entry) => entry.node === component);
    return {
      id: node.id, title: node.title, minutes: 4, introduction: node.description, implementation: question.answer,
      objectives: [{ text: "Explain the responsibility of " + node.title.toLowerCase() + " within Trackline." }],
      concepts: [concept(node.title, question.answer)], visualization: sequence("Follow the implementation", illustration),
      check: check(question.prompt, [contrast?.alternative ?? "The caller handles the entire workflow directly.", question.answer], 1, question.answer),
      source: file && { file: file.path, line: symbol?.line ?? 1, length: 6 },
      summary: [question.answer, question.followUp],
    };
  });
}

const chapterRoles: Record<string, string> = {
  project: "The browser is where you work. The API checks who can see or change an issue, and the database remembers the changes for the next visit.",
  frontend: "Trackline uses React for the screens you interact with. The dashboard remembers the latest issue list and redraws when the API returns new data.",
  backend: "The browser asks Express for issues rather than opening the database. Express checks who is asking before handing the work to the issue service.",
  database: "Trackline keeps accounts and issues in separate tables. An issue stores a reference to its author, so the app can retrieve the right list for each signed-in user.",
  auth: "Trackline checks the password during login. Later, the browser presents the signed pass, and the server also checks whether the user is allowed to create issues.",
  integration: "The app can offer a catalog of labels maintained elsewhere. Its own API acts as the contact point when the browser asks for those labels.",
  cache: "When the same person opens the dashboard again, Trackline can reuse a recent copy of their issue list. A new issue makes the previous copy obsolete.",
  deployment: "The browser talks to the web service. The web service forwards API requests to Express, which can reach the database and cache on the Compose network.",
  ci: "A change triggers an automated recipe that installs packages, runs tests and checks whether the project builds.",
  walkthrough: "Creating an issue touches several parts of Trackline. Following that one action ties together the access check, the stored record and the next dashboard refresh.",
  interview: "Explain what you can see in the code first. Use a recorded design note when you want to explain why a decision was made.",
};

function chapter(input: Omit<LearningChapter, "modules" | "objectives" | "role">): LearningChapter {
  return { ...input, role: chapterRoles[input.id], modules: input.component ? modulesFor(input.component) : [], objectives: [{ text: input.summary[0] }] };
}

export const chapters = [
  chapter({
    id: "project", title: "Understanding the project", minutes: 5, prerequisites: [],
    introduction: "Trackline is a small issue tracker. A person signs in, sees their own work, and creates an issue so it can be tracked.",
    implementation: "React sends JSON requests. The Express API verifies sessions and delegates to services that query PostgreSQL, consult Redis, or call a label catalog.",
    concepts: [concept("System boundary", "The browser handles interaction. The server enforces access and coordinates persistent storage.")],
    visualization: sequence("Follow an issue", [["Add a title", "The client sends the new issue through the API helper.", "frontend"], ["Check access", "Express verifies the session and requires an editor role.", "backend"], ["Store the issue", "PostgreSQL records the title and author.", "database"]]),
    check: check("Where is an issue durably stored?", ["The React component", "PostgreSQL", "The label catalog"], 1, "PostgreSQL persists issues and links them to their authors."),
    summary: ["Explain how a browser action becomes a stored issue.", "Separate presentation, server rules and persistence."], flow: "create",
  }),
  chapter({
    id: "frontend", component: "frontend", title: "Frontend architecture", minutes: 9, prerequisites: ["project"],
    introduction: "React describes what a screen looks like for its current data. Think of state as the page’s working memory.",
    implementation: "Trackline’s dashboard fetches issues in an effect and stores the result in component state. The shared request helper encodes JSON and attaches the in-memory bearer token.",
    concepts: [concept("Component", "A function that describes a piece of the screen."), concept("State", "Information React remembers between renders."), concept("Effect", "Code that synchronizes a component with an external system, such as a network request.")],
    visualization: sequence("The dashboard render cycle", [["Mount", "The dashboard first renders with an empty issue list.", "frontend"], ["Request", "The effect calls the shared API client.", "backend"], ["Render data", "The resolved issues update state and React renders the list again.", "frontend"]]),
    source: { file: "web/pages/Dashboard.tsx", line: 4, length: 8 },
    check: check("What fills the issue list on the dashboard?", ["A browser request updates component state", "A direct SQL query in React", "The JWT contains the issues"], 0, "The mount effect calls the API client and updates local state with the response."),
    summary: ["Describe how the dashboard loads and renders issues.", "The API helper owns JSON requests and token headers."], flow: "dashboard",
  }),
  chapter({
    id: "backend", component: "backend", title: "Backend architecture", minutes: 10, prerequisites: ["frontend"],
    introduction: "Express is the dispatcher for incoming requests. It matches a request to the right handler and sends back the result.",
    implementation: "Trackline routes chain middleware before invoking a service. The issue service owns PostgreSQL and Redis access. A final Express handler formats known errors and shields unexpected error details.",
    concepts: [concept("Middleware", "A function that can inspect a request, end it, or pass it to the next handler."), concept("REST endpoint", "Here, an HTTP method and path used to access resources such as issues."), concept("Service boundary", "The route handles HTTP while the service handles application and data logic.")],
    visualization: sequence("The request lifecycle", [["Match route", "Express selects the handler for GET /issues.", "backend"], ["Verify the viewer", "Session middleware validates the bearer token.", "auth"], ["Load issues", "The service reads Redis or falls back to PostgreSQL.", "cache"], ["Return JSON", "The route sends the result.", "backend"]]),
    source: { file: "api/routes.ts", line: 14, length: 7 },
    check: check("Which layer decides whether an issue list comes from Redis or PostgreSQL?", ["The React view", "The Express router", "The issue service"], 2, "The route delegates to listIssues, which owns cache and database access."),
    summary: ["Follow a request across a route, middleware and service.", "HTTP status and JSON serialization sit at the route boundary."], flow: "create",
  }),
  chapter({
    id: "database", component: "database", title: "Database and data modeling", minutes: 10, prerequisites: ["backend"],
    introduction: "PostgreSQL stores related information in tables. A user can author many issues, and each issue points back to one author.",
    implementation: "The schema uses users.id as a primary key and issues.author_id as a foreign key. The (author_id, id DESC) index follows the issue-list filter and order. Routes pass values as SQL parameters.",
    concepts: [concept("Primary key", "A column value that uniquely identifies a row."), concept("Foreign key", "A reference that requires a matching row in another table."), concept("Index", "An additional structure that can speed lookups and ordering at the cost of extra write work.")],
    visualization: { ...sequence("Connect issues to their authors", [["Issue 42", "This issue contains an author reference.", "database"], ["Follow author_id", "The foreign key points to an existing user.", "database"], ["Read newest issues", "The composite index matches author filtering and descending ID order.", "database"]]), kind: "entities" },
    source: { file: "db/schema.sql", line: 8, length: 8 },
    check: check("What prevents an issue from referring to a missing author?", ["The foreign key constraint", "The React form", "The cache TTL"], 0, "issues.author_id references users.id in PostgreSQL."),
    summary: ["Read the users-to-issues relationship and its constraints.", "The author-and-ID index serves the list query."], flow: "create",
  }),
  chapter({
    id: "auth", component: "auth", title: "Authentication and security", minutes: 10, prerequisites: ["backend", "database"],
    introduction: "Signing in proves who the user is. A signed token works like a short-lived pass the browser can present with later requests.",
    implementation: "The identity service uses bcrypt to compare a password hash and signs a JWT with the user ID, role and a 15-minute expiration. The editor check separately decides whether a write is allowed.",
    concepts: [concept("JWT", "A signed container for claims such as a user ID and expiration."), concept("Authorization", "Deciding whether an authenticated person may carry out an action.")],
    visualization: sequence("From sign-in to a protected route", [["Look up user", "A parameterized query finds the email record.", "database"], ["Verify password", "bcrypt checks the stored hash.", "auth"], ["Issue token", "The service signs expiring claims.", "auth"], ["Check role", "The write route requires an editor.", "backend"]]),
    source: { file: "api/services/auth.ts", line: 9, length: 6 },
    check: check("Why can a valid token still lead to HTTP 403?", ["The user can be signed in without the required role", "A valid token is always expired", "PostgreSQL requires an HTTP token"], 0, "Authentication identifies the viewer. Authorization checks editor permission separately."),
    summary: ["Distinguish signing in from permission to write.", "The browser stores the token in memory for this page lifetime."], flow: "login",
  }),
  chapter({
    id: "integration", component: "integration", title: "APIs and external integrations", minutes: 7, prerequisites: ["backend"],
    introduction: "The label catalog is a separate service. Trackline asks it for the labels it can offer beside an issue.",
    implementation: "The Express route calls a small catalog adapter. It fetches from a fixed fictional URL with a two-second deadline and maps upstream HTTP failures to 502.",
    concepts: [concept("Adapter", "A small module that provides a boundary around an external service."), concept("Deadline", "A limit on how long a request can wait for an external result.")],
    visualization: sequence("Look up available labels", [["Request labels", "The browser calls /api/labels.", "frontend"], ["Call catalog", "The API performs the upstream fetch.", "integration"], ["Return labels", "The browser gets the catalog result via Express.", "backend"]]),
    source: { file: "api/services/catalog.ts", line: 2, length: 7 },
    check: check("What does Trackline return for an upstream HTTP failure?", ["A 201", "A 502", "A cached issue list"], 1, "The adapter throws a 502 for an unsuccessful upstream HTTP response."),
    summary: ["Explain why the catalog request goes through an adapter.", "The fetch has a two-second deadline."], flow: "external",
  }),
  chapter({
    id: "cache", component: "cache", title: "Caching and performance", minutes: 8, prerequisites: ["database"],
    introduction: "Redis keeps a temporary copy of the issue list. Think of it as a working copy the server can read before opening the permanent record.",
    implementation: "listIssues first checks the viewer’s key in Redis. On a miss it reads PostgreSQL and populates the cache for 60 seconds. createIssue deletes that author’s key after inserting a row.",
    concepts: [concept("Cache-aside", "The application checks the cache and fills it itself on a miss."), concept("TTL", "How long a cache entry can remain before it expires."), concept("Invalidation", "Removing a cached copy when its underlying data changes.")],
    visualization: { ...sequence("Compare the paths through Redis", [["Check key", "The service reads the viewer’s Redis key.", "cache"], ["Return cached list", "A hit skips PostgreSQL.", "backend"]]), kind: "cache", alternate: sequence("", [["Check key", "The key is missing or expired.", "cache"], ["Query PostgreSQL", "The service loads this author’s issues.", "database"], ["Refill Redis", "A fresh copy lives for 60 seconds.", "cache"]]).steps },
    source: { file: "api/services/issues.ts", line: 4, length: 9 },
    check: check("Why is an issue-list key deleted after a write?", ["To remove the newly created issue", "To make the next read fetch the updated list", "To invalidate the JWT"], 1, "The database stores the new row. Invalidating Redis prevents reusing the previous list."),
    summary: ["Trace cache-hit, cache-miss and invalidation behavior.", "The TTL limits how long a cached result can remain."], flow: "miss",
  }),
  chapter({
    id: "deployment", component: "deployment", title: "Deployment and infrastructure", minutes: 8, prerequisites: ["backend"],
    introduction: "Docker Compose describes the services needed to run Trackline together. Each service has its own job and can reach other services by name.",
    implementation: "Compose declares web, API, PostgreSQL and Redis services. The web container serves the React app and its Nginx rule forwards requests starting with /api/ to the Express service.",
    concepts: [concept("Container", "An isolated process environment that packages a service with its runtime."), concept("Reverse proxy", "A frontend server that forwards some requests to another service.")],
    visualization: sequence("Follow the container network", [["Browser", "Requests /api/issues at the web container.", "frontend"], ["Web proxy", "Forwards /issues to api:3000.", "deployment"], ["API", "Connects to PostgreSQL and Redis.", "backend"]]),
    source: { file: "deploy/web.conf", line: 4, length: 6 },
    check: check("What receives /issues after Nginx forwards /api/issues?", ["The Express API container", "The Redis service", "GitHub Actions"], 0, "The proxy passes the request to the API container and strips the /api prefix."),
    summary: ["Describe the container and proxy boundaries.", "Compose supplies configuration through the environment."],
  }),
  chapter({
    id: "ci", component: "ci", title: "Verifying changes with CI", minutes: 5, prerequisites: ["deployment"],
    introduction: "GitHub Actions runs the same project checks for each push or pull request.",
    implementation: "The workflow checks out the repository, sets up Node, installs dependencies with npm ci, runs tests, and builds. The fixture shows no production deployment or enforced merge policy.",
    concepts: [concept("Continuous integration", "Automatically verifying changes as they are proposed or added.")],
    visualization: sequence("Read the workflow", moduleVisuals.workflow),
    source: { file: ".github/workflows/ci.yml", line: 8, length: 7 },
    check: check("Which action follows the tests?", ["Deploy to production", "Run the application build", "Clear Redis"], 1, "The workflow runs npm run build after npm test."),
    summary: ["Explain what the workflow checks.", "The workflow file alone cannot establish merge protection."],
  }),
  chapter({
    id: "walkthrough", title: "Complete system walkthrough", minutes: 8, prerequisites: ["auth", "cache", "integration"],
    introduction: "Put the pieces together by following a signed-in person from their dashboard to an issue write and the next read.",
    implementation: "The browser carries a bearer token, the router checks the viewer, the service inserts an author-scoped row, and the cache is invalidated before the response.",
    concepts: [concept("End-to-end flow", "The complete path an action takes across technical boundaries.")],
    visualization: sequence("Create an issue end to end", [["Submit title", "React sends the title and bearer token.", "frontend"], ["Authorize", "Express checks the editor role.", "auth"], ["Write", "PostgreSQL inserts a row with the author ID.", "database"], ["Invalidate", "The service deletes the viewer’s issue-list key.", "cache"]]),
    source: { file: "api/services/issues.ts", line: 15, length: 8 },
    check: check("What does the issue service invalidate after a successful insert?", ["The viewer’s Redis issue-list key", "All browser sessions", "The PostgreSQL index"], 0, "The write path deletes issues:<userId> using the author ID."),
    summary: ["Narrate an issue write and the next dashboard read.", "Connect each boundary to its concrete responsibility."], flow: "create",
  }),
  chapter({
    id: "interview", title: "Interview preparation", minutes: 8, prerequisites: ["walkthrough"],
    introduction: "Practice describing a feature as a sequence of decisions. Name the boundary, point to an implementation detail, and explain a trade-off.",
    implementation: "Use the decision notes to distinguish verified code behavior, documented intent and inferred rationale. Back up an answer with a specific file or function.",
    concepts: [concept("Trade-off", "A benefit gained alongside a cost or limitation.")],
    visualization: sequence("Build a clear explanation", [["Describe behavior", "The issue service reads Redis first.", "cache"], ["Explain the benefit", "Repeat reads can skip the SQL query.", "database"], ["Name a cost", "Invalidation and concurrent fills can briefly return stale data.", "backend"]]),
    check: check("What is strongest evidence for why Trackline uses cache-aside?", ["The Redis logo", "The documented cache policy", "A guess about the original developer"], 1, "The architecture note explicitly describes the cache policy and its goal."),
    summary: ["Support a design explanation with a repository reference.", "Practice describing both benefits and limitations."],
  }),
];

export const chapterById = new Map(chapters.map((entry) => [entry.id, entry]));
export const courseMinutes = chapters.reduce((sum, entry) => sum + entry.minutes, 0);

export const revisionNotes: RevisionNote[] = [
  { id: "project", title: "What Trackline does", category: "Project overview", chapter: "project", quick: "Trackline lets a signed-in user read and create issues.", detailed: chapters[0].implementation },
  { id: "stack", title: "The Trackline stack", category: "Technology stack", chapter: "project", quick: "React, Express, PostgreSQL, Redis, JWT, Docker and GitHub Actions.", detailed: "The browser renders screens, Express handles API requests, and PostgreSQL stores user and issue records. Redis caches private issue lists. Docker connects services and GitHub Actions verifies changes." },
  ...chapters.filter((entry) => entry.component).map((entry): RevisionNote => ({
    id: entry.id, title: entry.title,
    category: architectureNodes.find((node) => node.id === entry.component)?.category ?? "Architecture",
    chapter: entry.id, quick: entry.introduction, detailed: entry.implementation, source: entry.source,
  })),
  { id: "architecture", title: "The boundary for an issue write", category: "Architecture", chapter: "walkthrough", quick: "Browser → HTTP route → service → PostgreSQL → Redis invalidation.", detailed: "The route checks permission before the issue service inserts an author-scoped record. It invalidates the viewer’s issue-list cache and returns the new record.", source: { file: "api/services/issues.ts", line: 15, length: 8 } },
  ...demo.decisions.map((entry): RevisionNote => ({
    id: "decision-" + entry.node, title: entry.title, category: "Engineering decisions", chapter: entry.node,
    quick: entry.observation, detailed: entry.evidence + ". " + entry.rationale + " Trade-off: " + entry.disadvantage + " Alternative: " + entry.alternative,
    source: { ...entry.source, length: 6 },
  })),
  { id: "concepts", title: "Primary keys and foreign keys", category: "Important technical concepts", chapter: "database", quick: "Primary keys identify rows. Foreign keys link rows.", detailed: "In Trackline, issues.author_id refers to users.id. Several issues can refer to the same user.", source: { file: "db/schema.sql", line: 8, length: 7 } },
  { id: "interview", title: "Explain a decision with evidence", category: "Interview revision", chapter: "interview", quick: "Name the observed behavior, its reason if documented, and one trade-off.", detailed: "For cache-aside, cite the documented reason of reducing repeated reads and discuss the risk of temporarily stale results.", source: { file: "docs/architecture.md", line: 3, length: 4 } },
];

export function chapterForNode(nodeId: string): string {
  const node = demo.nodes.find((entry) => entry.id === nodeId);
  if (node?.kind === "module" && node.parent) return lessonPath(node.parent, node.id);
  if (chapterById.has(nodeId)) return lessonPath(nodeId);
  return lessonPath(node?.kind === "entity" ? "database" : "project");
}
