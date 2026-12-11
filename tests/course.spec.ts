import { signIn } from "./accounts";
import { expect, test } from "@playwright/test";

test("studies a real repository with the local mock, source links and cached lessons", async ({ page, request }) => {
  await signIn(page,0);
  const id = process.env.REPOREADY_COURSE_SNAPSHOT;
  test.skip(!id, "Requires an indexed public snapshot and local mock provider");
  const url = "http://127.0.0.1:8000/api/v1/snapshots/" + id + "/course";
  const course = await (await request.get(url)).json();
  expect(course.provider).toBe("mock");
  const target = course.chapters.find((item: {title: string}) => item.title === "Read index.js");
  expect(target).toBeTruthy();
  let requests = 0;
  page.on("request", (req) => {
    if (req.method() === "POST" && req.url().includes("/course/")) requests++;
    expect(req.url()).not.toContain("generativelanguage.googleapis.com");
  });
  await page.goto("/snapshot/?id=" + id);
  await page.getByRole("link", {name: "Learn this repository"}).click();
  await expect(page.getByRole("heading",{name:"Learning roadmap"})).toBeVisible();
  await page.getByLabel("Study goal").selectOption("implementation");
  expect(requests).toBe(0);
  await page.getByRole("button", {name:target.title,exact:true}).click();
  await expect(page.getByRole("heading",{name:"Beginner explanation"})).toBeVisible();
  await expect(page.getByLabel("Evidence diagram")).toContainText("isPlainObject");
  await page.getByLabel("Explanation depth").selectOption("Technical");
  await expect(page.getByRole("heading",{name:"Technical explanation"})).toBeVisible();
  await page.locator(".recall summary").first().click();
  await expect(page.locator(".recall details[open]")).toContainText("isPlainObject");
  const popup = page.waitForEvent("popup");
  await page.locator(".study-proof a").click();
  const source = await popup;
  await expect(source.locator("#source-evidence")).toContainText("isPlainObject");
  await source.close();
  await page.getByRole("button",{name:"Engineering decisions"}).click();
  for (const label of ["Verified implementation","Documented rationale","Inferred rationale"]) {
    await expect(page.getByRole("heading",{name:label})).toBeVisible();
  }
  await page.getByRole("button",{name:"Revision notebook"}).click();
  await page.getByRole("button",{name:"Quick revision"}).click();
  await expect(page.locator(".notebook-reading")).toContainText("isPlainObject");
  await page.getByRole("button",{name:"Detailed notes"}).click();
  await page.getByRole("button",{name:"Flashcards",exact:true}).click();
  await page.locator(".recall summary").first().click();
  await expect(page.locator(".recall details[open]")).toContainText("isPlainObject");
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  expect(requests).toBe(1);
  await page.getByRole("button",{name:"Mark complete"}).click();
  await expect(page.getByRole("button",{name:"Completed",exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Back to roadmap"}).click();
  await expect(page.locator(".roadmap-row").filter({hasText:target.title})).toContainText("Complete");
  const repeated = page.waitForResponse((response) => response.url() === url + "/" + target.id && response.request().method() === "POST");
  await page.getByRole("button",{name:target.title,exact:true}).click();
  expect((await (await repeated).json()).cached).toBe(true);
  await expect(page.locator("main")).not.toContainText("Trackline");
});
