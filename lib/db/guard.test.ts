import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { assertLocalDatabase } from "./guard";

const at = (DATABASE_URL?: string, ALLOW_DB_RESET?: string) => () => assertLocalDatabase({ DATABASE_URL, ALLOW_DB_RESET });
const address = (host: string, query = "") => `postgresql://user:pass@${host}:5432/pettrail${query}`;

describe("seed and reset guard", () => {
  it("allows local databases only", () => {
    for (const host of ["127.0.0.1", "localhost", "db"]) expect(at(address(host))).not.toThrow();
    for (const url of [undefined, "", "not a url", address("db.example.invalid"), address("localhost.example.invalid"),
      address("127.0.0.1", "?host=db.example.invalid")]) expect(at(url), url).toThrow("Refusing");
  });

  it("can be overridden explicitly", () => {
    expect(at(address("db.example.invalid"), "1")).not.toThrow();
    expect(at(address("db.example.invalid"), "0")).toThrow("Refusing");
  });

  it.each([["db/migrate.ts", "--reset"], ["seed/index.ts"]])("stops %s before it connects", (...script) => {
    const result = spawnSync(process.execPath, ["--import", "tsx", ...script], {
      env: { ...process.env, DATABASE_URL: address("db.example.invalid"), ALLOW_DB_RESET: "" }, encoding: "utf8",
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Refusing to seed or reset");
  }, 30_000);
});
