import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  use: { browserName: "chromium", baseURL: "http://127.0.0.1:3100" },
  webServer: process.env.PLAYWRIGHT_COMPOSE === "1" ? undefined : {
    command: "npm run dev", url: "http://127.0.0.1:3100",
    reuseExistingServer: !process.env.CI, env: { LLM_FAKE: "1" },
  },
});
