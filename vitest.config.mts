import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  oxc: { jsx: { runtime: "automatic" } },
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  test: { include: ["**/*.{test,spec}.{ts,tsx}"], exclude: ["e2e/**", "spikes/**", "graft/**", "node_modules/**", ".next/**"], env: { LLM_FAKE: "1" } },
});
