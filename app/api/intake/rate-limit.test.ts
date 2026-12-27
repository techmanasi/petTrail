import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAuthRateLimiter, createIntakeRateLimiter } from "./rate-limit";

function request(ip: string) {
  return new Request("http://test/api/intake/sightings", { headers: { "x-forwarded-for": ip } });
}

function expectLimited(check: () => void) {
  expect(check).toThrowError(expect.objectContaining({ status: 429, code: "rate_limited" }));
}

beforeEach(() => vi.stubEnv("TRUST_PROXY", "1"));
afterEach(() => vi.unstubAllEnvs());

describe("intake rate limiter", () => {
  it("limits each IP without blocking other IPs", () => {
    const limiter = createIntakeRateLimiter({ ipMax: 1, guestMax: 10 });
    limiter.checkIp(request("192.0.2.1"));
    expectLimited(() => limiter.checkIp(request("192.0.2.1")));
    limiter.checkIp(request("192.0.2.2"));
  });

  it("limits each guest independently of the source IP", () => {
    const limiter = createIntakeRateLimiter({ ipMax: 10, guestMax: 1 });
    limiter.checkIp(request("192.0.2.1"));
    limiter.checkGuest("guest-one");
    limiter.checkIp(request("192.0.2.2"));
    expectLimited(() => limiter.checkGuest("guest-one"));
    limiter.checkGuest("guest-two");
  });

  it("ignores caller-supplied forwarding entries ahead of the proxy's", () => {
    const limiter = createIntakeRateLimiter({ ipMax: 1, guestMax: 10 });
    limiter.checkIp(request("198.51.100.1, 192.0.2.1"));
    expectLimited(() => limiter.checkIp(request("198.51.100.2, 192.0.2.1")));
  });

  it("opens a fresh fixed window after the configured interval", () => {
    let now = 1_000;
    const limiter = createIntakeRateLimiter({ ipMax: 1, guestMax: 1, windowMs: 500, now: () => now });
    limiter.checkIp(request("192.0.2.1"));
    expectLimited(() => limiter.checkIp(request("192.0.2.1")));
    now = 1_499;
    expectLimited(() => limiter.checkIp(request("192.0.2.1")));
    now = 1_500;
    limiter.checkIp(request("192.0.2.1"));
  });

  it("reads its limits from the environment", () => {
    vi.stubEnv("INTAKE_RATE_LIMIT_IP_MAX", "1");
    vi.stubEnv("INTAKE_RATE_LIMIT_GUEST_MAX", "2");
    vi.stubEnv("INTAKE_RATE_LIMIT_WINDOW_MS", "1000");
    const limiter = createIntakeRateLimiter();
    limiter.checkIp(request("192.0.2.1"));
    expectLimited(() => limiter.checkIp(request("192.0.2.1")));
  });
});

describe("forwarding headers without a trusted proxy", () => {
  it("ignores X-Forwarded-For and X-Real-IP, so changing them does not reset the limit", () => {
    vi.stubEnv("TRUST_PROXY", "");
    const limiter = createIntakeRateLimiter({ ipMax: 1, guestMax: 10 });
    limiter.checkIp(request("192.0.2.1"));
    expectLimited(() => limiter.checkIp(request("192.0.2.2")));
    expectLimited(() => limiter.checkIp(new Request("http://test/", { headers: { "x-real-ip": "192.0.2.3" } })));
  });
});

describe("account rate limiter", () => {
  it("limits sign-in by address and by username, and sign-up by address, separately", () => {
    const limiter = createAuthRateLimiter({ signInIpMax: 2, loginMax: 1, signUpIpMax: 1 });
    limiter.checkSignInIp(request("192.0.2.1"));
    limiter.checkSignInIp(request("192.0.2.1"));
    expectLimited(() => limiter.checkSignInIp(request("192.0.2.1")));
    limiter.checkSignInIp(request("192.0.2.2"));
    limiter.checkLogin("owner-a");
    expectLimited(() => limiter.checkLogin("owner-a"));
    limiter.checkLogin("owner-b");
    limiter.checkSignUp(request("192.0.2.1"));
    expectLimited(() => limiter.checkSignUp(request("192.0.2.1")));
  });
});
