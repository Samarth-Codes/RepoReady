import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { signIn } from "./accounts";

async function audit(page:Page) {
  const result=await new AxeBuilder({page}).setLegacyMode().withTags(["wcag2a","wcag2aa","wcag21a","wcag21aa"]).analyze();
  return result.violations.map(v=>({rule:v.id,targets:v.nodes.map(node=>node.target)}));
}

test("signed-in public analysis through source, private notes and interview history",async({page})=>{
  test.skip(process.env.REPOREADY_LIVE!=="1","Requires local services and GitHub");
  test.setTimeout(120000);
  await signIn(page,4);
  await page.goto("/");
  await page.getByLabel("GitHub repository URL").fill("https://github.com/sindresorhus/is-plain-obj");
  await page.getByRole("button",{name:"Analyze repository"}).press("Enter");
  const details=page.getByLabel("Node details");
  await expect(details.getByRole("heading",{name:"is-plain-obj"})).toBeVisible({timeout:65000});
  await page.locator(".react-flow__node").filter({hasText:"Testing"}).click();
  await details.getByRole("button",{name:/module Repository root/}).click();
  await details.getByRole("button",{name:/file index\.js$/}).click();
  await details.getByRole("button",{name:/symbol isPlainObject/}).first().click();
  await details.locator(":scope > .proof").first().click();
  await expect(page.locator("#source-evidence")).toContainText("function isPlainObject");
  expect.soft(await audit(page),"Snapshot").toEqual([]);
  await page.getByRole("link",{name:"Learn this repository"}).click();
  await page.getByRole("button",{name:"Read index.js",exact:true}).click();
  const text="<img src=x onerror=alert(1)> Keep this private";
  await page.getByLabel("Personal notes").fill(text);
  await page.getByRole("button",{name:"Save note"}).click();
  await expect(page.getByRole("button",{name:"Note saved"})).toBeVisible();
  expect.soft(await audit(page),"Chapter").toEqual([]);
  await page.getByRole("button",{name:"Back to roadmap"}).click();
  await page.getByText("Read saved notes and cards").click();
  await expect(page.getByText(text)).toBeVisible();
  await expect(page.locator("main img[src=x]")).toHaveCount(0);
  await page.getByRole("link",{name:"Interview preparation"}).click();
  await page.getByRole("button",{name:"Independent practice"}).click();
  await page.getByRole("button",{name:"Start practice"}).click();
  await page.getByLabel("Your answer").fill("I am unsure.");
  await page.getByRole("button",{name:"Assess answer"}).click();
  await expect(page.getByText("Educational assessment")).toBeVisible();
  expect.soft(await audit(page),"Interview").toEqual([]);
  await page.goto("/dashboard/");
  await expect(page.getByRole("heading",{name:"Interview history"})).toBeVisible();
  expect.soft(await audit(page),"Library").toEqual([]);
  await page.getByRole("link",{name:/· practice/}).first().click();
  await expect(page.getByRole("heading",{name:/Question history · 1/})).toBeVisible();
});
