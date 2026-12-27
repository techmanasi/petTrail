import { HttpError } from "./shared";

const DEFAULT_WINDOW_MS = 10 * 60 * 1000;
const DEFAULT_IP_MAX = 60;
const DEFAULT_GUEST_MAX = 30;
const MAX_BUCKETS = 10_000;

type Bucket = { resetAt: number; count: number };
export type IntakeRateLimitOptions = {
  ipMax?: number;
  guestMax?: number;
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
  // A proxy appends the address it saw, so only the last entry is not caller-supplied.
  const forwarded = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || "unknown";
}

/** Process-local fixed-window limits for the anonymous, model-consuming intake routes. */
export function createIntakeRateLimiter(options: IntakeRateLimitOptions = {}) {
  const ipMax = positiveInteger(options.ipMax ?? environmentInteger("INTAKE_RATE_LIMIT_IP_MAX", DEFAULT_IP_MAX), "ipMax");
  const guestMax = positiveInteger(options.guestMax ?? environmentInteger("INTAKE_RATE_LIMIT_GUEST_MAX", DEFAULT_GUEST_MAX), "guestMax");
  const windowMs = positiveInteger(options.windowMs ?? environmentInteger("INTAKE_RATE_LIMIT_WINDOW_MS", DEFAULT_WINDOW_MS), "windowMs");
  const now = options.now ?? Date.now;
  const buckets = new Map<string, Bucket>();

  function take(key: string, maximum: number) {
    const timestamp = now();
    let bucket = buckets.get(key);
    if (!bucket || timestamp >= bucket.resetAt) {
      bucket = { resetAt: timestamp + windowMs, count: 0 };
      buckets.set(key, bucket);
    }
    if (bucket.count >= maximum) {
      throw new HttpError(429, "rate_limited", "Too many intake requests. Please try again later.");
    }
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
  }

  return {
    checkIp(request: Request) {
      take(`ip:${clientIp(request)}`, ipMax);
    },
    checkGuest(guestId: string) {
      take(`guest:${guestId}`, guestMax);
    },
  };
}

export type IntakeRateLimiter = ReturnType<typeof createIntakeRateLimiter>;
