import { defineConfig } from "@playwright/test";

// The scenario in e2e/ needs a migrated database in DATABASE_URL. Set E2E_BASE_URL
// to test a server you started yourself instead of port 3100.
const external = process.env.E2E_BASE_URL;
const baseURL = external ?? "http://127.0.0.1:3100";

export default defineConfig({
  testDir: "./e2e",
  timeout: 180_000,
  expect: { timeout: 30_000 },
  use: {
    browserName: "chromium", baseURL, trace: "retain-on-failure",
    // CI machines have no GPU; software WebGL lets the map draw.
    launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] },
  },
  webServer: external || process.env.PLAYWRIGHT_COMPOSE === "1" ? undefined : {
    // The dev server reloads pages while compiling and wipes half-filled forms, so CI tests the built app.
    command: process.env.CI ? "npx next build && npx next start -H 127.0.0.1 -p 3100" : "npm run dev",
    url: baseURL, timeout: 240_000,
    reuseExistingServer: !process.env.CI, env: { LLM_FAKE: "1" },
  },
});
