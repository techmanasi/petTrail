import { describe, expect, it } from "vitest";
import { hashPassword, randomToken, sha256, verifyPassword } from "./password";
import { createHash } from "node:crypto";

describe("scrypt password hashing", () => {
  it("round-trips a password through a scrypt hash", async () => {
    const stored = await hashPassword("Correct horse battery staple");
    expect(stored.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("Correct horse battery staple", stored)).toBe(true);
  });

  it("refuses a wrong password, another hash, a malformed string and unusable parameters", async () => {
    const stored = await hashPassword("test-password-1");
    expect(await verifyPassword("test-password-2", stored)).toBe(false);
    expect(await verifyPassword("test-password-1", "fixture-hash")).toBe(false);
    expect(await verifyPassword("test-password-1", "")).toBe(false);
    // Tampered or truncated parameters must return false, not throw.
    const tamperedHash = `${stored.slice(0, -1)}${stored.endsWith("0") ? "1" : "0"}`;
    expect(await verifyPassword("test-password-1", tamperedHash)).toBe(false);
    expect(await verifyPassword("test-password-1", "scrypt$notanumber$8$1$ab$cd")).toBe(false);
  });

  it("salts, so two hashes of the same password differ", async () => {
    expect(await hashPassword("same")).not.toBe(await hashPassword("same"));
  });
});

describe("cookie tokens", () => {
  it("hashes a token deterministically and generates unique tokens", () => {
    expect(sha256("token")).toBe(createHash("sha256").update("token").digest("hex"));
    expect(randomToken()).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomToken()).not.toBe(randomToken());
  });
});
