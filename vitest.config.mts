import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  oxc: { jsx: { runtime: "automatic" } },
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  // Database tests share one database and matching looks at every lost pet in it,
  // so test files run one at a time when a database is configured.
  test: { fileParallelism: !(process.env.TEST_DATABASE_URL || process.env.DATABASE_URL), include: ["**/*.{test,spec}.{ts,tsx}"], exclude: ["e2e/**", "spikes/**", "graft/**", "node_modules/**", ".next/**"], env: { LLM_FAKE: "1" } },
});
