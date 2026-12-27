import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { formatViolations, scanFile, scanTree } from "./design-check.mjs";

const tempRoot = await mkdtemp(path.join(os.tmpdir(), "design-check-"));
afterAll(async () => {
  await rm(tempRoot, { recursive: true, force: true });
});

type Violation = { file: string; line: number; rule: string; message: string };

// Write a file under the temporary repository root and scan it with scanTree,
// so the path-based exceptions (ui/tokens.css, ui/MapPin.tsx, ...) are tested
// the same way the workflow runs them.
async function scan(relPath: string, content: string): Promise<Violation[]> {
  const file = path.join(tempRoot, relPath);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content);
  const violations = await scanTree(tempRoot);
  await rm(file);
  return violations;
}

function rules(violations: Violation[]): string[] {
  return violations.map((v) => `${v.rule}@${v.file}:${v.line}`);
}

describe("design check rules", () => {
  it("fails on a hex colour outside the token palette", async () => {
    const violations = await scan("app/widget.tsx", 'export const x = <div style={{ background: "#ff0000" }} />;\n');
    expect(rules(violations)).toContain("colour@app/widget.tsx:1");
    expect(violations[0].message).toContain("#ff0000");
  });

  it("fails on rgb/hsl colour functions outside the tokens", async () => {
    const violations = await scan("ui/widget.tsx", "const style = { color: 'rgb(1, 2, 3)' };\n");
    expect(rules(violations)).toContain("colour@ui/widget.tsx:1");
  });

  it("allows the exact token palette and ui/tokens.css definitions", async () => {
    expect(await scan("app/widget.tsx", "const ink = '#14161a';\n")).toEqual([]);
    expect(
      await scan("ui/tokens.css", ":root {\n  --ink: #14161a;\n  --flyer: #ffe23d;\n}\n"),
    ).toEqual([]);
  });

  it("fails on fonts outside the tokens", async () => {
    const violations = await scan("ui/widget.tsx", ".x { font-family: Roboto, sans-serif; }\n");
    expect(rules(violations)).toContain("font@ui/widget.tsx:1");
    expect(violations[0].message).toContain("Roboto");
  });

  it("fails on a next/font family outside the tokens", async () => {
    const violations = await scan(
      "app/layout.tsx",
      'import { Roboto } from "next/font/google";\nRoboto({ subsets: ["latin"] });\n',
    );
    expect(rules(violations)).toContain("font@app/layout.tsx:1");
    const local = await scan("app/layout.tsx", 'import { Mine } from "next/font/local";\n');
    expect(rules(local)).toContain("font@app/layout.tsx:1");
  });

  it("allows the token font stacks and wired families", async () => {
    expect(await scan("ui/widget.tsx", ".x { font-family: var(--type-display); }\n")).toEqual([]);
    expect(
      await scan(
        "app/layout.tsx",
        'import { Big_Shoulders, IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";\n',
      ),
    ).toEqual([]);
  });

  it("fails on gradients", async () => {
    const violations = await scan("app/widget.tsx", ".x { background: linear-gradient(to right, red, blue); }\n");
    expect(rules(violations)).toContain("gradient@app/widget.tsx:1");
  });

  it("fails on shadows", async () => {
    for (const [rel, css] of [
      ["app/widget.tsx", ".x { box-shadow: 0 0 2px black; }\n"],
      ["ui/widget.tsx", ".y { text-shadow: 1px 1px; }\n"],
      ["app/widget.tsx", ".z { filter: drop-shadow(2px 2px); }\n"],
    ]) {
      expect(rules(await scan(rel, css))).toContain(`shadow@${rel}:1`);
    }
  });

  it("fails on rounded corners outside map pins and search rings", async () => {
    const violations = await scan("app/widget.css", ".card { border-radius: 8px; }\n");
    expect(rules(violations)).toContain("rounded@app/widget.css:1");

    const inline = await scan("ui/widget.tsx", "const style = { borderRadius: '4px' };\n");
    expect(rules(inline)).toContain("rounded@ui/widget.tsx:1");

    const cssRule = await scan("ui/components.css", ".pt-card { border-radius: 50%; }\n");
    expect(rules(cssRule)).toContain("rounded@ui/components.css:1");

    const utility = await scan("app/widget.tsx", 'export const x = <div className="rounded-lg" />;\n');
    expect(rules(utility)).toContain("rounded@app/widget.tsx:1");
  });

  it("allows circular map pins and search rings, and square corners everywhere", async () => {
    expect(
      await scan("ui/MapPin.tsx", 'const style = { width: 32, height: 32, borderRadius: "50%" };\n'),
    ).toEqual([]);
    expect(await scan("ui/SearchRing.tsx", "const style = { borderRadius: '50%' };\n")).toEqual([]);
    expect(
      await scan(
        "ui/components.css",
        ".pt-map-pin { border-radius: 50%; }\n.pt-search-ring-fill { border-radius: 50%; }\n",
      ),
    ).toEqual([]);
    expect(
      await scan("ui/components.css", "*,\n*::before,\n*::after {\n  border-radius: 0;\n}\n"),
    ).toEqual([]);
    expect(await scan("app/widget.tsx", "const style = { borderRadius: 0 };\n")).toEqual([]);
  });

  it("fails on emoji", async () => {
    const violations = await scan("app/widget.tsx", 'export const label = "Lost cat 🐱";\n');
    expect(rules(violations)).toContain("emoji@app/widget.tsx:1");
  });

  it("reports file:line for every violation", async () => {
    const violations = await scan("app/widget.tsx", "const a = 1;\nconst b = '#00ff00';\n");
    expect(formatViolations(violations)).toEqual(["app/widget.tsx:2: [colour] off-token colour #00ff00; use a var(--token) from docs/design.md"]);
  });

  it("scans every code file type in app/ and ui/", async () => {
    expect((await scan("app/x.css", ".a { box-shadow: none; }\n")).length).toBe(1);
    expect((await scan("ui/x.mjs", 'export const p = "hsl(0 0% 0%)";\n')).length).toBe(1);
  });
});

describe("design check on the current repository", () => {
  it("passes on app/ and ui/ as they are now", async () => {
    const violations = await scanTree(process.cwd());
    expect(violations).toEqual([]);
  });

  it("passes for every shared component file", async () => {
    for (const file of ["ui/MapPin.tsx", "ui/SearchRing.tsx", "ui/components.css", "ui/tokens.css", "app/layout.tsx"]) {
      const content = await readFile(path.join(process.cwd(), file), "utf8");
      expect(scanFile(file, content), `${file} must pass the design check`).toEqual([]);
    }
  });
});
