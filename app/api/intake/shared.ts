import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { after, NextResponse } from "next/server";
import type { Pool, PoolClient } from "pg";
import { ZodError } from "zod";
import type { RunAgent } from "@/contracts/agent";
import type { Authenticate, CurrentOwner, GetOrCreateGuest, SignOut } from "@/contracts/auth";
import { httpError } from "@/contracts/http";
import { NotImplemented } from "@/contracts/stub";
import { AuthError } from "@/lib/auth/errors";
import type { Pet } from "@/contracts/domain";

export type Params<P> = { params: Promise<P> };
export type AuthDependencies = {
  currentOwner: CurrentOwner;
  getOrCreateGuest: GetOrCreateGuest;
  signUp: Authenticate;
  signIn: Authenticate;
  signOut: SignOut;
};
export type Reporter =
  | { kind: "owner"; id: string; cookie: null }
  | { kind: "guest"; id: string; cookie: Awaited<ReturnType<GetOrCreateGuest>>["cookie"] };

export type Defer = (task: () => Promise<void>) => void;

/** Runs a task once the response is sent; outside a Next request it starts straight away, unawaited. */
export const afterResponse: Defer = task => {
  try {
    after(task);
  } catch {
    void task();
  }
};

/** A committed report or decision never depends on the agent run, so failures are only logged. */
export async function dispatchSafely(dispatch: RunAgent, event: Parameters<RunAgent>[0]) {
  try {
    await dispatch(event);
  } catch (error) {
    console.error(`Agent dispatch failed for ${event.kind} of sighting ${event.sightingId}`, error);
  }
}

export const DAY_MS = 24 * 60 * 60 * 1000;
export const REPORT_RETENTION_MS = 90 * DAY_MS;
export const PET_RETENTION_MS = 365 * DAY_MS;

export class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
    this.name = "HttpError";
  }
}

export function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status });
}

export function setSessionCookie(response: NextResponse, cookie: Reporter["cookie"] | Awaited<ReturnType<Authenticate>>["cookie"] | null) {
  if (cookie) response.cookies.set({ ...cookie, expires: new Date(cookie.expires) });
  return response;
}

export function expireCookie(response: NextResponse, name: "pettrail_guest" | "pettrail_session" | "pettrail_relay") {
  response.cookies.set({ name, value: "", httpOnly: true, sameSite: "lax", path: "/", secure: process.env.NODE_ENV === "production", expires: new Date(0) });
  return response;
}

export async function getDefaultPool(): Promise<Pool> {
  return (await import("@/lib/db/client")).pool;
}

export async function reporter(request: Request, auth: Pick<AuthDependencies, "currentOwner" | "getOrCreateGuest">): Promise<Reporter> {
  const owner = await auth.currentOwner(request);
  if (owner) return { kind: "owner", id: owner.id, cookie: null };
  const session = await auth.getOrCreateGuest(request);
  return { kind: "guest", id: session.guest.id, cookie: session.cookie };
}

export async function requireOwner(request: Request, auth: Pick<AuthDependencies, "currentOwner">) {
  const owner = await auth.currentOwner(request);
  if (!owner) throw new HttpError(401, "authentication_required", "Sign in to continue.");
  return owner;
}

export async function hasProcessingConsent(pool: Pool | PoolClient, identity: Reporter) {
  const result = await pool.query(
    `SELECT 1 FROM consents c LEFT JOIN guests g ON g.id = c.guest_id
     WHERE c.purpose = 'model_processing' AND c.withdrawn_at IS NULL AND
       (c.owner_id = $1 OR c.guest_id = $1 OR g.owner_id = $1) LIMIT 1`, [identity.id],
  );
  return Boolean(result.rowCount);
}

export const MAX_JSON_BODY_BYTES = 1024 * 1024;
export const MAX_MULTIPART_BODY_BYTES = 11 * 1024 * 1024;

async function boundedBody(request: Request, maximum: number, tooLarge: () => HttpError) {
  const declared = Number(request.headers.get("content-length"));
  if (declared > maximum) throw tooLarge();
  if (!request.body) return new Uint8Array();

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (total + value.byteLength > maximum) {
        await reader.cancel().catch(() => undefined);
        throw tooLarge();
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export async function bodyJson(request: Request): Promise<unknown> {
  try {
    const bytes = await boundedBody(request, MAX_JSON_BODY_BYTES,
      () => new HttpError(413, "request_too_large", "JSON request exceeds the 1 MB size limit."));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, "invalid_json", "Request body must be valid JSON.");
  }
}

export async function bodyMultipart(request: Request): Promise<unknown> {
  let form: FormData;
  try {
    const bytes = await boundedBody(request, MAX_MULTIPART_BODY_BYTES,
      () => new HttpError(413, "photo_too_large", "Upload exceeds the request size limit."));
    form = await new Response(bytes, { headers: { "content-type": request.headers.get("content-type") ?? "" } }).formData();
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, "invalid_multipart", "Request body must be multipart form data.");
  }
  if ([...form.keys()].some(key => key !== "metadata" && key !== "file") || form.getAll("metadata").length !== 1 || form.getAll("file").length > 1) {
    throw new HttpError(400, "invalid_multipart", "Supply one metadata part and at most one file.");
  }
  const metadata = form.get("metadata");
  const file = form.get("file");
  if (typeof metadata !== "string") throw new HttpError(400, "invalid_metadata", "Supply a JSON metadata part.");
  if (file !== null && !(file instanceof File)) throw new HttpError(400, "invalid_photo", "The file part must be binary.");
  let decoded: unknown;
  try {
    decoded = JSON.parse(metadata);
  } catch {
    throw new HttpError(400, "invalid_metadata", "Metadata must be valid JSON.");
  }
  return { metadata: decoded, file: file instanceof File ? file : undefined };
}

export async function photoMultipart(request: Request): Promise<unknown> {
  const body = await bodyMultipart(request);
  if (typeof body !== "object" || body === null || !("file" in body) || !body.file) {
    throw new HttpError(400, "photo_required", "Supply one photo.");
  }
  return body;
}

export async function run(route: () => Promise<Response>): Promise<Response> {
  try {
    return await route();
  } catch (error) {
    if (error instanceof HttpError || error instanceof AuthError) return json(httpError.parse({ code: error.code, message: error.message }), error.status);
    if (error instanceof ZodError) {
      return json(httpError.parse({ code: "invalid_input", message: error.issues[0]?.message ?? "Invalid input." }), 400);
    }
    if (error instanceof NotImplemented || (error instanceof Error && error.name === "NotImplemented")) {
      return json(httpError.parse({ code: "unavailable", message: "This service is not available yet." }), 503);
    }
    if (typeof error === "object" && error !== null && "code" in error && error.code === "23505") {
      return json(httpError.parse({ code: "conflict", message: "The request conflicts with an existing record." }), 409);
    }
    console.error(error);
    return json(httpError.parse({ code: "internal_error", message: "The request could not be completed." }), 500);
  }
}

export function retentionDate(now = new Date(), periodMs = REPORT_RETENTION_MS) {
  return new Date(now.getTime() + periodMs);
}

export function iso(value: Date | string) {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function petFromRow(row: Record<string, unknown>): Pet {
  return {
    id: String(row.id), ownerId: String(row.owner_id), name: String(row.name), species: row.species as Pet["species"],
    outdoorAccess: row.outdoor_access as Pet["outdoorAccess"], description: String(row.description),
    attributes: row.attributes as Pet["attributes"], lastSeen: { lat: Number(row.lat), lon: Number(row.lon) },
    lastSeenAt: iso(row.last_seen_at as Date), generalArea: String(row.general_area), status: row.status as Pet["status"],
    falseAlertRate: Number(row.false_alert_rate), retentionUntil: iso(row.retention_until as Date),
  };
}

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function tokenHashMatches(token: string, stored: string | undefined) {
  if (!stored || !/^[a-f\d]{64}$/i.test(stored)) return false;
  const actual = Buffer.from(hashToken(token), "hex");
  const expected = Buffer.from(stored, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Ownership answers match regardless of case and surrounding spaces. */
function normaliseAnswer(answer: string) {
  return answer.trim().toLowerCase();
}

export function hashAnswer(answer: string) {
  const salt = randomBytes(16);
  const hash = scryptSync(normaliseAnswer(answer), salt, 32);
  return `${salt.toString("hex")}:${hash.toString("hex")}`;
}

export function verifyAnswer(answer: string, stored: string) {
  const [salt, expected] = stored.split(":");
  if (!salt || !expected) return false;
  const actual = scryptSync(normaliseAnswer(answer), Buffer.from(salt, "hex"), 32);
  const expectedBytes = Buffer.from(expected, "hex");
  return actual.length === expectedBytes.length && timingSafeEqual(actual, expectedBytes);
}

export function rounded(value: number) {
  return Number(value.toFixed(2));
}
