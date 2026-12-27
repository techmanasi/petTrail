import { createHash } from "node:crypto";
import { HttpError } from "./shared";

const DEFAULT_WINDOW_MS = 10 * 60 * 1000;
const DEFAULT_IP_MAX = 60;
const DEFAULT_GUEST_MAX = 30;
const DEFAULT_SIGN_IN_IP_MAX = 100;
const DEFAULT_LOGIN_MAX = 20;
const DEFAULT_SIGN_UP_IP_MAX = 50;
const MAX_BUCKETS = 10_000;

type Bucket = { resetAt: number; count: number };
export type IntakeRateLimitOptions = {
  ipMax?: number;
  guestMax?: number;
  windowMs?: number;
  now?: () => number;
};
export type AuthRateLimitOptions = {
  signInIpMax?: number;
  loginMax?: number;
  signUpIpMax?: number;
  windowMs?: number;
  now?: () => number;
};

function positiveInteger(value: number, name: string) {
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`${name} must be a positive integer.`);
  return value;
}

function environmentInteger(name: string, fallback: number) {
  const configured = process.env[name];
  return configured ? positiveInteger(Number(configured), name) : fallback;
}

function clientIp(request: Request) {
  // Forwarding headers are caller-supplied unless a proxy we run writes them. Without
  // TRUST_PROXY=1 a route cannot tell callers apart, so they all share one bucket.
  if (process.env.TRUST_PROXY !== "1") return "direct";
  // A proxy appends the address it saw, so only the last entry is not caller-supplied.
  const forwarded = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || "unknown";
}

/** Process-local fixed-window counters. */
function fixedWindow(windowMs: number, now: () => number, message: string) {
  const buckets = new Map<string, Bucket>();
  return function take(key: string, maximum: number) {
    const timestamp = now();
    let bucket = buckets.get(key);
    if (!bucket || timestamp >= bucket.resetAt) {
      bucket = { resetAt: timestamp + windowMs, count: 0 };
      buckets.set(key, bucket);
    }
    if (bucket.count >= maximum) throw new HttpError(429, "rate_limited", message);
    bucket.count += 1;

    if (buckets.size > MAX_BUCKETS) {
      for (const [candidate, value] of buckets) {
        if (timestamp >= value.resetAt) buckets.delete(candidate);
      }
      while (buckets.size > MAX_BUCKETS) {
        const oldest = buckets.keys().next().value as string | undefined;
        if (!oldest) break;
        buckets.delete(oldest);
      }
    }
  };
}

function configured(value: number | undefined, name: string, environment: string, fallback: number) {
  return positiveInteger(value ?? environmentInteger(environment, fallback), name);
}

/** Limits for the anonymous, model-consuming intake routes. */
export function createIntakeRateLimiter(options: IntakeRateLimitOptions = {}) {
  const ipMax = configured(options.ipMax, "ipMax", "INTAKE_RATE_LIMIT_IP_MAX", DEFAULT_IP_MAX);
  const guestMax = configured(options.guestMax, "guestMax", "INTAKE_RATE_LIMIT_GUEST_MAX", DEFAULT_GUEST_MAX);
  const windowMs = configured(options.windowMs, "windowMs", "INTAKE_RATE_LIMIT_WINDOW_MS", DEFAULT_WINDOW_MS);
  const take = fixedWindow(windowMs, options.now ?? Date.now, "Too many intake requests. Please try again later.");
  return {
    checkIp(request: Request) {
      take(`ip:${clientIp(request)}`, ipMax);
    },
    checkGuest(guestId: string) {
      take(`guest:${guestId}`, guestMax);
    },
  };
}

/** Limits on password guessing and bulk account creation. */
export function createAuthRateLimiter(options: AuthRateLimitOptions = {}) {
  const signInIpMax = configured(options.signInIpMax, "signInIpMax", "AUTH_RATE_LIMIT_IP_MAX", DEFAULT_SIGN_IN_IP_MAX);
  const loginMax = configured(options.loginMax, "loginMax", "AUTH_RATE_LIMIT_LOGIN_MAX", DEFAULT_LOGIN_MAX);
  const signUpIpMax = configured(options.signUpIpMax, "signUpIpMax", "AUTH_RATE_LIMIT_SIGNUP_MAX", DEFAULT_SIGN_UP_IP_MAX);
  const windowMs = configured(options.windowMs, "windowMs", "AUTH_RATE_LIMIT_WINDOW_MS", DEFAULT_WINDOW_MS);
  const take = fixedWindow(windowMs, options.now ?? Date.now, "Too many attempts. Wait a few minutes, then try again.");
  return {
    checkSignInIp(request: Request) {
      take(`signin:${clientIp(request)}`, signInIpMax);
    },
    checkLogin(login: string) {
      // Hashed so a very long username cannot occupy memory.
      take(`login:${createHash("sha256").update(login).digest("base64")}`, loginMax);
    },
    checkSignUp(request: Request) {
      take(`signup:${clientIp(request)}`, signUpIpMax);
    },
  };
}

export type IntakeRateLimiter = ReturnType<typeof createIntakeRateLimiter>;
