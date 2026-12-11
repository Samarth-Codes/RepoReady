import { defineConfig } from "@playwright/test";

const port = process.env.REPOREADY_PORT ?? "43173";
const baseURL = process.env.REPOREADY_TEST_URL ?? "http://127.0.0.1:" + port;

export default defineConfig({
  testDir: "./tests",
  timeout: 45_000,
  workers: 2,
  use: {
    baseURL,
    channel: process.env.REPOREADY_BROWSER || undefined,
    viewport: { width: 1440, height: 1000 },
    reducedMotion: "reduce",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: process.env.REPOREADY_TEST_URL ? undefined : {
    command: "node scripts/serve.mjs",
    url: baseURL,
    env: { REPOREADY_PORT: port },
    reuseExistingServer: false,
  },
});
