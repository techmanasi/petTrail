import { describe, expect, it } from "vitest";
import { hashPassword, randomToken, sha256, verifyPassword } from "./password";
import { createHash } from "node:crypto";

describe("scrypt password hashing", () => {
  it("round-trips a password through a scrypt hash", () => {
    const stored = hashPassword("Correct horse battery staple");
    expect(stored.startsWith("scrypt$")).toBe(true);
    expect(verifyPassword("Correct horse battery staple", stored)).toBe(true);
  });

  it("refuses a wrong password, another hash and a malformed string", () => {
    const stored = hashPassword("test-password-1");
    expect(verifyPassword("test-password-2", stored)).toBe(false);
    expect(verifyPassword("test-password-1", "fixture-hash")).toBe(false);
    expect(verifyPassword("test-password-1", "")).toBe(false);
  });

  it("salts, so two hashes of the same password differ", () => {
    expect(hashPassword("same")).not.toBe(hashPassword("same"));
  });
});

describe("cookie tokens", () => {
  it("hashes a token deterministically and generates unique tokens", () => {
    expect(sha256("token")).toBe(createHash("sha256").update("token").digest("hex"));
    expect(randomToken()).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomToken()).not.toBe(randomToken());
  });
});
