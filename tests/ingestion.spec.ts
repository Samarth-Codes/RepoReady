import { expect, test } from "@playwright/test";

test("follows a public job, restores its snapshot and displays untrusted source as text", async ({ page }) => {
  const id = "db8ddd91-501b-4c05-a616-7bbf2eb8a265";
  const headers = { "Access-Control-Allow-Origin": "*" };
  const repository = "https://github.com/octocat/Spoon-Knife";
  await page.route("**/api/v1/analyses", (route) => {
    expect(route.request().postDataJSON()).toEqual({ repository_url: repository });
    return route.fulfill({ headers, status: 202, json: { id, progress: 0, status: "queued", stage: "Waiting for worker" } });
  });
  await page.route("**/api/v1/analyses/*/events", (route) => route.fulfill({
    headers, contentType: "text/event-stream",
    body: `event: progress\ndata: {"status":"completed","progress":100,"snapshot_id":"${id}"}\n\n`,
  }));
  await page.route("**/api/v1/snapshots/*", (route) => route.fulfill({
    headers, json: {
      name: "spoon-knife", owner: "octocat", default_branch: "main", commit_sha: "a".repeat(40),
      files: [
        { path: "README.md", content: "Read me", category: "documentation", language: "Markdown", size_bytes: 7 },
        { path: "src/index.html", content: "<script>window.executed=true</script>", category: "source", language: "HTML", size_bytes: 37 },
      ],
    },
  }));
  await page.goto("/");
  await page.getByLabel("GitHub repository URL").fill(repository);
  await page.getByRole("button", { name: "Analyze repository" }).click();
  await expect(page.getByRole("heading", { name: "octocat/spoon-knife" })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "src/index.html" }).click();
  await expect(page.locator("pre")).toContainText("<script>");
  await expect(page.locator("pre script")).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByLabel("Filter files").fill("readme");
  await expect(page.locator("pre")).toHaveText("Read me");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
