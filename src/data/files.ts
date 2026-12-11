import { sourceText, type SourcePath } from "./source-text";
import type { CodeSymbol, SourceFile } from "./types";

const symbol = (name: string, line: number, parameters: string, returns: string, explanation: string): CodeSymbol =>
  ({ name, line, parameters, returns, explanation });

function file(path: SourcePath, description: string, symbols: CodeSymbol[] = [], imports: SourcePath[] = [], packages: string[] = []): SourceFile {
  const extension = path.split(".").at(-1);
  const languages = { tsx: "tsx", ts: "typescript", yml: "yaml", sql: "sql", conf: "nginx", md: "markdown" } as const;
  return { path, description, code: sourceText[path], language: languages[extension as keyof typeof languages], symbols, imports, packages };
}

export const files = [
  file("web/pages/Login.tsx", "Validates credentials, establishes a session, and navigates to the dashboard.", [
    symbol("Login", 5, "navigate(path)", "JSX form", "Owns the form and renders errors beside the submit button."),
    symbol("submit", 7, "Form submit event", "Promise<void>", "Checks inputs, submits credentials, saves the returned token, then invokes navigate."),
  ], ["web/lib/api.ts", "web/lib/session.ts"], ["react"]),
  file("web/pages/Dashboard.tsx", "Loads the current user's issues and renders the list.", [
    symbol("Dashboard", 4, "None", "JSX section", "Fetches issues on mount and stores them in local state."),
  ], ["web/lib/api.ts"], ["react"]),
  file("web/pages/Register.tsx", "Submits an account registration request.", [
    symbol("registerAccount", 3, "email, password", "Promise<user>", "Passes credentials to the shared client."),
  ], ["web/lib/api.ts"]),
  file("web/pages/NewIssue.tsx", "Submits the title for a new issue.", [
    symbol("saveIssue", 3, "title", "Promise<issue>", "Uses the shared client to create an issue."),
  ], ["web/lib/api.ts"]),
  file("web/pages/Labels.tsx", "Loads available issue labels.", [
    symbol("loadLabels", 3, "None", "Promise<labels>", "Calls the API proxy for the label catalog."),
  ], ["web/lib/api.ts"]),
  file("web/lib/api.ts", "Builds JSON requests and attaches the current bearer token.", [
    symbol("request", 3, "path, method, body", "Promise<JSON>", "Attaches the token, decodes the response and propagates HTTP errors."),
  ], ["web/lib/session.ts"]),
  file("web/lib/session.ts", "Keeps the bearer token in memory for the current page lifetime.", [
    symbol("getSession", 2, "None", "string | undefined", "Reads the active token."),
    symbol("setSession", 3, "value", "void", "Updates the token used by subsequent API requests."),
  ]),
  file("api/server.ts", "Starts Express after the Redis connection is ready.", [], ["api/routes.ts", "api/storage/cache.ts"], ["express"]),
  file("api/routes.ts", "Registers Express endpoints, authorization checks, and a shared error handler.", [
    symbol("router", 7, "HTTP request", "HTTP response", "Dispatches requests to an endpoint and serializes errors centrally."),
  ], ["api/services/auth.ts", "api/middleware/session.ts", "api/services/issues.ts", "api/services/catalog.ts"], ["express"]),
  file("api/middleware/session.ts", "Validates credential shape and verifies bearer sessions.", [
    symbol("validateCredentials", 3, "req, res, next", "400 or next()", "Checks email and password format before executing auth handlers."),
    symbol("requireSession", 12, "req, res, next", "401 or next()", "Checks the bearer scheme, verifies the signature and attaches viewer claims."),
  ], [], ["jsonwebtoken"]),
  file("api/services/auth.ts", "Checks passwords, issues short-lived JWTs, and registers users.", [
    symbol("login", 5, "{ email, password }", "Promise<{ token }>", "Looks up the account by email, verifies its password hash and signs viewer claims."),
    symbol("register", 16, "{ email, password }", "Promise<{ id }>", "Hashes the password and inserts the account with a parameterized query."),
  ], ["api/storage/db.ts"], ["bcrypt", "jsonwebtoken"]),
  file("api/services/issues.ts", "Reads and creates issues with per-user cache keys.", [
    symbol("listIssues", 4, "userId", "Promise<issue[]>", "Checks Redis, queries PostgreSQL on a miss, and caches the result for 60 seconds."),
    symbol("createIssue", 15, "userId, title", "Promise<issue>", "Inserts an issue and deletes the author's cached issue list."),
  ], ["api/storage/db.ts", "api/storage/cache.ts"]),
  file("api/services/catalog.ts", "Fetches labels from the fictional catalog with a two-second deadline.", [
    symbol("lookupLabels", 1, "None", "Promise<labels>", "Proxies labels and turns an upstream HTTP error into a 502."),
  ]),
  file("api/storage/db.ts", "Shares a PostgreSQL connection pool across services.", [
    symbol("db", 3, "Connection string", "pg.Pool", "Reuses database connections across parameterized queries."),
  ], [], ["pg"]),
  file("api/storage/cache.ts", "Creates the Redis client for per-user issue lists.", [
    symbol("cache", 3, "Redis URL", "Redis client", "Provides the shared get, set and delete operations."),
  ], [], ["redis"]),
  file("db/schema.sql", "Defines users, issues, the author foreign key, and the author lookup index."),
  file("deploy/compose.yml", "Defines the web, API, database, and cache container topology."),
  file("deploy/web.conf", "Serves the browser app and forwards /api traffic to Express."),
  file(".github/workflows/ci.yml", "Installs dependencies, runs tests, and builds on pushes and pull requests."),
  file("docs/architecture.md", "Records the rationale and bounds for the issue-list cache."),
];

export const sourceFile = (path: string) => files.find((entry) => entry.path === path);
