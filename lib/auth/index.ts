// B1: owner sessions, guest cookies and account upgrade.
// Cookies are first-party and HttpOnly; the raw token lives only in the cookie,
// the database stores its SHA-256 hash (guests.cookie_token_hash, owner_sessions.token_hash).
// Retention for the POC: a guest lasts 30 days, an owner session 7 days.
import type { Authenticate, CurrentOwner, GetOrCreateGuest, SignOut } from "@/contracts/auth";
import { credentials, owner, sessionCookie, guestSession } from "@/contracts/auth";
import { randomToken, hashPassword, verifyPassword, sha256 } from "./password";
import { AuthError } from "./errors";
import { type Db } from "./db";
import type { z } from "zod";

export type Owner = z.infer<typeof owner>;
export type SessionCookie = z.infer<typeof sessionCookie>;
export type Credentials = z.infer<typeof credentials>;

export { AuthError };

const GUEST_COOKIE = "pettrail_guest";
const SESSION_COOKIE = "pettrail_session";
const GUEST_DAYS = 30;
const SESSION_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

const isoIn = (days: number): string => new Date(Date.now() + days * DAY_MS).toISOString();

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

function secureFor(request: Request): boolean {
  const forwarded = request.headers.get("x-forwarded-proto");
  return (forwarded ?? new URL(request.url).protocol.replace(":", "")) === "https";
}

function cookie(name: string, value: string, request: Request, expires: string): SessionCookie {
  return sessionCookie.parse({ name, value, httpOnly: true, sameSite: "lax", path: "/", secure: secureFor(request), expires });
}

async function database(): Promise<Db> {
  return (await import("@/lib/db/client")).pool;
}

/** The guest behind the request's guest cookie, if it is valid and not yet upgraded. */
async function unownedGuest(db: Db, request: Request): Promise<string | null> {
  const token = readCookie(request, GUEST_COOKIE);
  if (!token) return null;
  const found = await db.query(
    "SELECT id FROM guests WHERE cookie_token_hash = $1 AND owner_id IS NULL AND retention_until > now()",
    [sha256(token)],
  );
  return found.rows[0]?.id ?? null;
}

async function startSession(db: Db, request: Request, ownerId: string): Promise<SessionCookie> {
  const value = randomToken();
  const expires = isoIn(SESSION_DAYS);
  await db.query(
    "INSERT INTO owner_sessions (token_hash, owner_id, retention_until) VALUES ($1, $2, $3)",
    [sha256(value), ownerId, expires],
  );
  return cookie(SESSION_COOKIE, value, request, expires);
}

export const currentOwner: CurrentOwner = async request => currentOwnerIn(await database(), request);

export async function currentOwnerIn(db: Db, request: Request): Promise<Owner | null> {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return null;
  const found = await db.query<{ id: string; login: string }>(
    `SELECT o.id, o.login FROM owner_sessions s JOIN owners o ON o.id = s.owner_id
     WHERE s.token_hash = $1 AND s.retention_until > now()`,
    [sha256(token)],
  );
  return found.rows[0] ?? null;
}

export const getOrCreateGuest: GetOrCreateGuest = async request => getOrCreateGuestIn(await database(), request);

export async function getOrCreateGuestIn(db: Db, request: Request): Promise<z.infer<typeof guestSession>> {
  const token = readCookie(request, GUEST_COOKIE);
  if (token) {
    const found = await db.query(
      "SELECT id FROM guests WHERE cookie_token_hash = $1 AND retention_until > now()",
      [sha256(token)],
    );
    if (found.rows[0]) return { guest: { id: found.rows[0].id }, cookie: null };
  }
  const value = randomToken();
  const expires = isoIn(GUEST_DAYS);
  const created = await db.query(
    "INSERT INTO guests (cookie_token_hash, retention_until) VALUES ($1, $2) RETURNING id",
    [sha256(value), expires],
  );
  return {
    guest: { id: created.rows[0].id },
    cookie: cookie(GUEST_COOKIE, value, request, expires),
  };
}

export const signUp: Authenticate = async (request, input) => signUpIn(await database(), request, input);

/**
 * Creates an owner and signs them in. If the request still holds an un-upgraded
 * guest cookie, that guest is linked to the new owner, which carries the guest's
 * relay threads and message balance over: both stay keyed to the guest row, and
 * owner-scoped queries reach them through guests.owner_id.
 */
export async function signUpIn(db: Db, request: Request, input: Credentials) {
  const { login, password } = credentials.parse(input);
  const guestId = await unownedGuest(db, request);
  let created: Owner;
  try {
    const inserted = await db.query<{ id: string; login: string }>(
      "INSERT INTO owners (login, password_hash, retention_until) VALUES ($1, $2, $3) RETURNING id, login",
      [login, hashPassword(password), isoIn(GUEST_DAYS)],
    );
    created = inserted.rows[0];
  } catch (error) {
    if ((error as { code?: string }).code === "23505") {
      throw new AuthError(409, "login_taken", "That login is already registered");
    }
    throw error;
  }
  if (guestId) {
    // Keep the guest row: relay_threads and message_balances point at it. Renew its
    // retention alongside the owner's.
    await db.query(
      `UPDATE guests SET owner_id = $1, retention_until = $2 WHERE id = $3 AND owner_id IS NULL`,
      [created.id, isoIn(GUEST_DAYS), guestId],
    );
  }
  return { owner: created, cookie: await startSession(db, request, created.id) };
}

export const signIn: Authenticate = async (request, input) => signInIn(await database(), request, input);

export async function signInIn(db: Db, request: Request, input: Credentials) {
  const { login, password } = credentials.parse(input);
  const found = await db.query("SELECT id, login, password_hash FROM owners WHERE login = $1", [login]);
  const row = found.rows[0];
  if (!row || !verifyPassword(password, row.password_hash)) {
    throw new AuthError(401, "invalid_credentials", "Wrong login or password");
  }
  return { owner: { id: row.id, login: row.login }, cookie: await startSession(db, request, row.id) };
}

export const signOut: SignOut = async request => signOutIn(await database(), request);

export async function signOutIn(db: Db, request: Request): Promise<void> {
  const token = readCookie(request, SESSION_COOKIE);
  if (token) await db.query("DELETE FROM owner_sessions WHERE token_hash = $1", [sha256(token)]);
}
