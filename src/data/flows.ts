import type { RequestFlow, RequestStep } from "./types";
import type { SourcePath } from "./source-text";

const step = (node: string, title: string, explanation: string, reason: string, file: SourcePath, line: number, symbol: string, payload: Partial<Pick<RequestStep, "request" | "response" | "status">> = {}): RequestStep =>
  ({ node, title, explanation, reason, source: { file, line }, symbol, ...payload });

const credentials = { email: "maya@example.test", password: "demo-passphrase" };
const issue = { id: 42, title: "Review onboarding", status: "open" };
const session = { token: "fictional.jwt.token" };
const viewer = { sub: "user-demo-01", role: "editor" };

const loginInput = step("frontend", "Enter credentials", "The user submits the login form.", "A standard form supports keyboard submission.", "web/pages/Login.tsx", 20, "Login", { request: credentials });
const loginValidate = step("frontend", "Check required fields", "The form catches empty fields before sending the request.", "Immediate feedback avoids an unnecessary network round trip.", "web/pages/Login.tsx", 10, "submit");
const loginPost = step("frontend", "Send POST /api/login", "The client encodes the credentials as JSON.", "One client handles encoding and response parsing across screens.", "web/lib/api.ts", 5, "request", { request: credentials });
const loginRoute = step("backend", "Match the Express route", "The reverse proxy strips /api and Express dispatches POST /login.", "Routes centralize the HTTP boundary.", "api/routes.ts", 8, "router");
const validation = step("auth", "Validate credential format", "Middleware checks types, email shape, and password length.", "The route can delegate to the service with a consistent payload shape.", "api/middleware/session.ts", 3, "validateCredentials");
const invokeLogin = step("backend", "Call the login service", "The route passes the validated credentials to login.", "Keeping HTTP handling thin makes the service easier to exercise in isolation.", "api/routes.ts", 9, "router");
const selectUser = step("database", "Look up the account", "PostgreSQL returns the user's ID, password hash, and role.", "An indexed, parameterized email lookup returns only the required columns.", "api/services/auth.ts", 6, "login", { request: { email: credentials.email }, response: { ...viewer, password_hash: "[fictional hash]" } });
const compare = step("auth", "Verify the password", "bcrypt compares the supplied password with the stored hash.", "The database holds a password hash and the check stays in the auth service.", "api/services/auth.ts", 9, "login");
const token = step("auth", "Sign a short-lived JWT", "The service signs the viewer's ID and role with a 15-minute expiration.", "Later requests can verify the signed claims before handling a protected operation.", "api/services/auth.ts", 12, "login", { response: session });
const loginResponse = step("backend", "Return the session", "Express serializes the result as JSON.", "An explicit response payload keeps session state at the client boundary.", "api/routes.ts", 9, "router", { status: 200, response: session });
const saveSession = step("frontend", "Update client session", "The client stores the JWT in memory.", "The token stays scoped to the current page lifetime.", "web/lib/session.ts", 3, "setSession", { response: session });
const redirect = step("frontend", "Navigate to the dashboard", "The form calls navigate once the session is set.", "The first dashboard fetch can immediately attach the bearer token.", "web/pages/Login.tsx", 14, "submit");

const protectedStart = (file: SourcePath, line: number, symbol: string, path: string, method = "GET", body?: object) =>
  step("frontend", "Send " + method + " " + path, "The browser calls the API with the bearer token from client memory.", "The client attaches the session consistently for protected routes.", file, line, symbol, { request: { authorization: "Bearer fictional.jwt.token", ...body } });
const sessionCheck = step("auth", "Verify the session", "Middleware verifies the JWT and makes the viewer's ID and role available to the route.", "Authentication runs before data access.", "api/middleware/session.ts", 12, "requireSession", { response: viewer });
const authorize = step("backend", "Check the editor role", "The route permits writes from an editor.", "The server enforces authorization even for direct HTTP callers.", "api/routes.ts", 18, "router", { request: viewer });
const cacheRead = (hit: boolean) => step("cache", hit ? "Read the cached issue list" : "Check Redis for a cached list", hit ? "Redis returns the cached JSON for this viewer." : "The viewer's key has expired or has never been populated.", "Scoping the key to the viewer keeps cached lists separate.", "api/services/issues.ts", 6, "listIssues", { request: { key: "issues:user-demo-01" }, response: { value: hit ? [issue] : null } });
const queryIssues = step("database", "Query the viewer's issues", "The service selects issues by author and sorts newest IDs first.", "The schema provides a matching index for this lookup.", "api/services/issues.ts", 8, "listIssues", { request: { author_id: viewer.sub }, response: { rows: [issue] } });
const writeCache = step("cache", "Cache the issue list", "Redis stores the serialized list for 60 seconds.", "A bounded TTL limits staleness when callers read repeatedly.", "api/services/issues.ts", 11, "listIssues", { request: { key: "issues:user-demo-01", expiresIn: 60 } });
const listResponse = step("backend", "Return the issue list", "The route sends the list as JSON.", "Both cache branches use the same response shape.", "api/routes.ts", 15, "router", { status: 200, response: [issue] });
const dashboardStart = protectedStart("web/pages/Dashboard.tsx", 8, "Dashboard", "/api/issues");
const dashboardRender = step("frontend", "Render the dashboard", "React updates the issue list from the response.", "The page owns presentation state while the API owns storage.", "web/pages/Dashboard.tsx", 11, "Dashboard", { response: [issue] });

export const flows: RequestFlow[] = [
  { id: "login", title: "User login", method: "POST", path: "/api/login", status: 200, steps: [
    loginInput, loginValidate, loginPost, loginRoute, validation, invokeLogin, selectUser, compare, token, loginResponse, saveSession, redirect,
  ] },
  { id: "register", title: "User registration", method: "POST", path: "/api/register", status: 201, steps: [
    step("frontend", "Submit registration", "The client submits an email and password.", "Registration reuses the JSON API client.", "web/pages/Register.tsx", 3, "registerAccount", { request: credentials }),
    step("backend", "Match the registration route", "Express dispatches POST /register through credential validation.", "Login and registration share the same credential contract.", "api/routes.ts", 11, "router"),
    validation,
    step("auth", "Hash the password", "bcrypt derives a salted password hash.", "The service stores a hash for future verification.", "api/services/auth.ts", 17, "register"),
    step("database", "Insert the account", "PostgreSQL generates a user ID and applies the default role.", "A unique constraint enforces distinct emails.", "api/services/auth.ts", 18, "register", { response: { id: viewer.sub } }),
    step("backend", "Return the new user ID", "The endpoint returns HTTP 201 and the account ID.", "The created resource can be referenced without exposing credentials.", "api/routes.ts", 12, "router", { status: 201, response: { id: viewer.sub } }),
  ] },
  { id: "dashboard", title: "Fetch dashboard data", method: "GET", path: "/api/issues", status: 200, steps: [
    dashboardStart, sessionCheck, cacheRead(false), queryIssues, writeCache, listResponse, dashboardRender,
  ] },
  { id: "create", title: "Create a database record", method: "POST", path: "/api/issues", status: 201, steps: [
    protectedStart("web/pages/NewIssue.tsx", 3, "saveIssue", "/api/issues", "POST", { title: issue.title }),
    sessionCheck, authorize,
    step("database", "Insert the new issue", "The service stores the title and author as query parameters.", "The database enforces the author foreign key.", "api/services/issues.ts", 16, "createIssue", { request: { author_id: viewer.sub, title: issue.title }, response: issue }),
    step("cache", "Invalidate the cached issue list", "Redis deletes the viewer's cached list after the insert.", "The next read can fetch the new issue from PostgreSQL.", "api/services/issues.ts", 20, "createIssue", { request: { key: "issues:user-demo-01" } }),
    step("backend", "Return the created issue", "Express responds with the inserted row and HTTP 201.", "The authoritative row includes the generated identifier and status.", "api/routes.ts", 20, "router", { status: 201, response: issue }),
  ] },
  { id: "external", title: "External API integration", method: "GET", path: "/api/labels", status: 200, steps: [
    protectedStart("web/pages/Labels.tsx", 3, "loadLabels", "/api/labels"), sessionCheck,
    step("backend", "Call the catalog adapter", "The route delegates to the label catalog service.", "One adapter owns the upstream API contract.", "api/routes.ts", 23, "router"),
    step("integration", "Fetch upstream labels", "The adapter requests the catalog with a two-second timeout.", "A deadline bounds how long the downstream response waits.", "api/services/catalog.ts", 2, "lookupLabels", { request: { url: "https://catalog.example.test/labels" }, response: [{ id: "bug", name: "Bug" }] }),
    step("backend", "Return available labels", "Express passes the catalog JSON to the client.", "The browser accesses the catalog through the application API.", "api/routes.ts", 23, "router", { status: 200, response: [{ id: "bug", name: "Bug" }] }),
  ] },
  { id: "authorize", title: "Authorization denied", method: "POST", path: "/api/issues", status: 403, steps: [
    protectedStart("web/pages/NewIssue.tsx", 3, "saveIssue", "/api/issues", "POST", { title: issue.title }),
    { ...sessionCheck, response: { ...viewer, role: "viewer" } },
    step("backend", "Reject the write", "A valid viewer session lacks the required editor role.", "The role check runs before any database writes.", "api/routes.ts", 18, "router", { status: 403, response: { error: "Editor role required" } }),
    step("frontend", "Surface the HTTP error", "The shared API client throws the server's error message.", "Callers can handle authorization failures through the same error path.", "web/lib/api.ts", 14, "request"),
  ] },
  { id: "hit", title: "Cache hit", method: "GET", path: "/api/issues", status: 200, steps: [
    dashboardStart, sessionCheck, cacheRead(true), listResponse, dashboardRender,
  ] },
  { id: "miss", title: "Cache miss", method: "GET", path: "/api/issues", status: 200, steps: [
    dashboardStart, sessionCheck, cacheRead(false), queryIssues, writeCache, listResponse, dashboardRender,
  ] },
  { id: "invalid", title: "Invalid credentials", method: "POST", path: "/api/login", status: 401, steps: [
    loginInput, loginValidate, loginPost, loginRoute, validation, invokeLogin, selectUser, compare,
    step("auth", "Reject the credentials", "bcrypt fails to match the submitted password. The service throws a typed HTTP error.", "A generic message keeps missing users and wrong passwords on the same response path.", "api/services/auth.ts", 10, "login"),
    step("backend", "Send HTTP 401", "The error middleware serializes the failure as JSON.", "One handler keeps the error response shape consistent.", "api/routes.ts", 25, "router", { status: 401, response: { error: "Invalid credentials" } }),
    step("frontend", "Show the login error", "The form catches the client exception and displays the error.", "The user can correct the input and retry the form.", "web/pages/Login.tsx", 15, "submit", { response: { error: "Invalid credentials" } }),
  ] },
];
