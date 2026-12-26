import { describe, expect, it } from "vitest";
import { scrubPersonalData } from "./redact";

describe("scrubPersonalData", () => {
  it("removes emails, phone numbers and URLs while keeping the pet description", () => {
    const scrubbed = scrubPersonalData(
      "Grey cat, white chest. Mail finder@example.invalid, call +1 (202) 555-0148 or 555-0148, "
      + "see https://example.invalid/lost?x=1 and www.example.invalid.",
    );
    expect(scrubbed).toContain("Grey cat, white chest.");
    expect(scrubbed).not.toMatch(/finder@example\.invalid|example\.invalid|555-0148/);
  });

  it("keeps ordinary words, short numbers and ISO dates", () => {
    const text = "Saw 2 cats near 3 trees on 2026-12-27.";
    expect(scrubPersonalData(text)).toBe(text);
  });
});
