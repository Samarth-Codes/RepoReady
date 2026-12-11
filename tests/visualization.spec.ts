import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const fixture = process.env.REPOREADY_GRAPH_FIXTURE;
const headers = { "Access-Control-Allow-Origin": "*" };

test("explores an indexed public repository through the live API", async ({ page }) => {
  test.skip(process.env.REPOREADY_LIVE !== "1", "Requires the local stack and public GitHub");
  test.setTimeout(90_000);
  await page.goto("/");
  await page.getByLabel("GitHub repository URL").fill("https://github.com/sindresorhus/is-plain-obj");
  await page.getByRole("button", { name: "Analyze repository" }).click();
  const details = page.getByLabel("Node details");
  await expect(details.getByRole("heading", { name: "is-plain-obj" })).toBeVisible({ timeout: 65000 });
  await page.locator(".react-flow__node").filter({ hasText: "Testing" }).click();
  await expect(details.getByRole("heading", { name: "Testing" })).toBeVisible();
  await details.getByRole("button", { name: /module Repository root/ }).click();
  await expect(details.getByRole("heading", { name: "Repository root" })).toBeVisible();
  await details.getByRole("button", { name: /file index\.js$/ }).click();
  await details.getByRole("button", { name: /symbol isPlainObject/ }).first().click();
  await details.locator(":scope > .proof").first().click();
  await expect(page.locator("#source-evidence")).toContainText("function isPlainObject");
  await page.getByRole("button", { name: "Database", exact: true }).click();
  await expect(page.getByText("No supported table declarations", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Request flows" }).click();
  await expect(page.getByText("No supported HTTP requests", { exact: false })).toBeVisible();
});

test("displays generated ERD, request branches, module evidence and mobile navigation", async ({ page }) => {
  test.skip(!fixture, "Requires the generated Phase 4 report");
  const { snapshot, report } = JSON.parse(readFileSync(fixture!, "utf8"));
  await page.route("**/api/v1/snapshots/*", route => route.fulfill({ headers, json: snapshot }));
  await page.route("**/api/v1/snapshots/*/visualizations", route => route.fulfill({ headers, json: report }));
  await page.goto("/snapshot/?id=" + snapshot.id);
  const details = page.getByLabel("Node details");
  await page.locator(".react-flow__node").filter({ hasText: "Frontend" }).click();
  await expect(details.getByRole("button", {name: /module web/})).toBeVisible();
  await details.locator(":scope > .proof").first().click();
  await expect(page.locator("#source-evidence")).toContainText("import React");
  await page.getByRole("button", {name:"Dependencies",exact:true}).click();
  await expect(page.locator(".react-flow__edge")).not.toHaveCount(0);
  await page.getByRole("button", { name: "Database", exact: true }).click();
  await page.locator(".react-flow__node").filter({ hasText: "posts" }).click();
  await expect(details).toContainText("users.id");
  await expect(details).toContainText("user_id → id");
  await page.getByRole("button", { name: "Request flows" }).click();
  await page.getByRole("button", {name:/GET.*users/}).click();
  await expect(page.locator(".real-flows article")).toContainText("Statically inferred");
  await expect(page.locator('[data-branch="failure"]')).toContainText("HTTP 401");
  await expect(page.locator('[data-branch="success"]')).toContainText("HTTP 200");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator(".real-flows li").filter({hasText:"pool.query"}).getByRole("button").click();
  await expect(page.locator("#source-evidence")).toContainText("pool.query");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("does not fall back to Trackline when visualization fails", async ({ page }) => {
  const id = "db8ddd91-501b-4c05-a616-7bbf2eb8a265";
  await page.route("**/api/v1/snapshots/*", route => route.fulfill({ headers, json: {
    owner: "sample", name: "empty", default_branch: "main", commit_sha: "d".repeat(40), files: [],
  } }));
  await page.route("**/api/v1/snapshots/*/visualizations", route => route.fulfill({ headers, status: 503 }));
  await page.goto("/snapshot/?id=" + id);
  await expect(page.getByText("Architecture analysis unavailable", {exact:false})).toBeVisible();
  await expect(page.locator(".real-map")).not.toContainText("Trackline");
  await expect(page.getByText("Indexed files (0)")).toBeVisible();
});
