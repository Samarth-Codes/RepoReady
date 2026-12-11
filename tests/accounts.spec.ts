import { expect, test } from "@playwright/test";
import { signIn } from "./accounts";

test("private study records survive reload and stay isolated on a shared snapshot", async ({page,browser}) => {
  const id = process.env.REPOREADY_COURSE_SNAPSHOT;
  test.skip(!id,"Requires a public snapshot");
  await signIn(page,2);
  await page.goto("/snapshot/?id="+id);
  await page.getByRole("button",{name:"Save repository"}).click();
  await expect(page.getByRole("button",{name:"Saved",exact:true})).toBeVisible();
  await page.getByRole("link",{name:"Learn this repository"}).click();
  const chapter = (target: typeof page) => target.getByRole("button",{name:"Read index.js",exact:true});
  await chapter(page).click();
  await page.getByLabel("Personal notes").fill("Private reminder A");
  for (const [before,after] of [["Save note","Note saved"],["Bookmark","Bookmarked"],["Add to revision","In revision list"],["Save flashcards","Remove saved cards"],["Mark complete","Completed"]]) {
    await page.getByRole("button",{name:before,exact:true}).click();
    await expect(page.getByRole("button",{name:after,exact:true})).toBeVisible();
  }
  await page.reload();
  await expect(page.locator(".roadmap-row").filter({hasText:"Read index.js"})).toContainText("Bookmarked");
  await page.getByText("Read saved notes and cards").click();
  await expect(page.getByText("Private reminder A")).toBeVisible();
  await chapter(page).click();
  await expect(page.getByLabel("Personal notes")).toHaveValue("Private reminder A");
  await expect(page.getByRole("button",{name:"Remove saved cards"})).toBeVisible();
  const other = await browser.newPage();
  try {
    await signIn(other,3);
    await other.goto(page.url());
    await chapter(other).click();
    await expect(other.getByLabel("Personal notes")).toHaveValue("");
    await expect(other.getByRole("button",{name:"Mark complete"})).toBeVisible();
    await other.goto(new URL("/dashboard/",page.url()).href);
    await expect(other.getByRole("link",{name:"Open snapshot"})).toBeVisible();
    await other.getByText("Privacy & deletion").click();
    other.once("dialog", dialog=>dialog.accept());
    await other.getByRole("button",{name:"Delete account"}).click();
    await expect(other.getByRole("button",{name:"Sign out"})).toHaveCount(0);
  } finally { await other.close(); }
  await page.goto("/dashboard/");
  await expect(page.getByRole("link",{name:"Open snapshot"})).toBeVisible();
  await page.getByRole("button",{name:"Sign out"}).click();
  await expect(page.getByRole("button",{name:"Sign out"})).toHaveCount(0);
  await expect(page.getByRole("link",{name:"Open Trackline"})).toBeVisible();
});
