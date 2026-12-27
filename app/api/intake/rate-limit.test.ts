import { afterEach, describe, expect, it, vi } from "vitest";
import { createIntakeRateLimiter } from "./rate-limit";

function request(ip: string) {
  return new Request("http://test/api/intake/sightings", { headers: { "x-forwarded-for": ip } });
}

function expectLimited(check: () => void) {
  expect(check).toThrowError(expect.objectContaining({ status: 429, code: "rate_limited" }));
}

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
