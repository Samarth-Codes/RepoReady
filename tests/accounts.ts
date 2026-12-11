import { readFileSync } from "node:fs";
import { test, type Page } from "@playwright/test";

export async function signIn(page: Page, index: number) {
  const path = process.env.REPOREADY_TEST_USERS;
  test.skip(!path,"Requires synthetic development sessions from tests/browser_accounts.py");
  const users = JSON.parse(readFileSync(path!, "utf8"));
  await page.context().addCookies([{ name:"rr_session", value:users[index].raw, url:"http://127.0.0.1:8000", httpOnly:true, sameSite:"Lax" }]);
}
