import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import Home from "./page";

describe("Home page", () => {
  it("renders the PetTrail heading, two main actions, and owner pets link", () => {
    const html = renderToStaticMarkup(Home());
    expect(html).toContain(">PetTrail</h1>");
    expect(html).toContain('href="/lost"');
    expect(html).toContain("Report a lost pet");
    expect(html).toContain('href="/sighting"');
    expect(html).toContain("Saw an animal");
    expect(html).toContain('href="/pet"');
    expect(html).toContain("Go to my pets");
    expect(html).toContain("Test data only");
  });

  it("uses only shared design tokens without hardcoded colours, gradients, shadows, or emoji", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "app/page.tsx"), "utf8");
    const emojiRegex = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
    expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(source).not.toMatch(/gradient\s*\(/i);
    expect(source).not.toMatch(/\b(box|text|drop)-shadow\b/i);
    expect(source).not.toMatch(emojiRegex);
  });
});
