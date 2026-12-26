// HTTP password gate (poc-plan.md A2, P6). When SITE_PASSWORD is set in the
// environment, every request must carry it: as a Basic-auth password, an
// x-site-password header, or the pettrail_gate cookie that an earlier accepted
// request received (an HMAC-signed, expiring, per-browser token — not the
// password digest itself, so changing the password revokes all gate cookies).
// The password is never accepted from the query string: it would leak into
// URLs, browser history, logs and Referer headers. Otherwise the answer is 401,
// including directly at the server's own address. With SITE_PASSWORD unset the
// gate is off entirely (local development and CI).
//
// This is a Next 16 proxy (formerly middleware): the repo-root proxy.ts exporting
// a `proxy` function runs for every request. It uses only Web Crypto, so it can
// run on the proxy runtime.
import { NextResponse, type NextRequest } from "next/server";

const GATE_COOKIE = "pettrail_gate";
const COOKIE_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

async function digestHex(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

/** Constant-time comparison for equal-length strings (digests, signatures). */
function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index++) difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return difference === 0;
}

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key !== name) continue;
    // A malformed value (for example "%") must not crash the request: treat it
    // as absent and let the gate decide on the remaining credentials.
    try {
      return decodeURIComponent(rest.join("="));
    } catch {
      return null;
    }
  }
  return null;
}

async function gateKey(password: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", new TextEncoder().encode(password), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

/**
 * The remembered credential for a browser: expiry, a random nonce and an HMAC
 * of both, keyed by the site password. Random per issue, expiring, and revoked
 * when the password changes.
 */
export async function createGateCookie(password: string, now = Date.now()): Promise<string> {
  const expiry = now + COOKIE_DAYS * DAY_MS;
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");
  const payload = `${expiry}.${nonce}`;
  const signature = await crypto.subtle.sign("HMAC", await gateKey(password), new TextEncoder().encode(payload));
  return `${payload}.${Array.from(new Uint8Array(signature), byte => byte.toString(16).padStart(2, "0")).join("")}`;
}

/** True only for a gate cookie this process issued, unexpired and unmodified. */
export async function gateCookieValid(value: string, password: string, now = Date.now()): Promise<boolean> {
  const parts = value.split(".");
  if (parts.length !== 3) return false;
  const [expiry, nonce, signature] = parts;
  if (!Number.isFinite(Number(expiry)) || Number(expiry) <= now || !nonce) return false;
  const expected = await crypto.subtle.sign("HMAC", await gateKey(password), new TextEncoder().encode(`${expiry}.${nonce}`));
  return constantTimeEqual(
    signature ?? "",
    Array.from(new Uint8Array(expected), byte => byte.toString(16).padStart(2, "0")).join(""),
  );
}

/** Basic credentials are "user:password" in UTF-8; we compare the password part. */
function basicPassword(header: string): string | null {
  const credentials = header.replace(/^basic\s+/i, "");
  if (credentials.toLowerCase() === header.toLowerCase()) return null; // scheme not "Basic"
  let decoded: string;
  try {
    // atob yields Latin-1 characters; rebuild the bytes and decode as UTF-8 so
    // non-ASCII site passwords match what browsers send.
    const latin = atob(credentials);
    decoded = new TextDecoder().decode(Uint8Array.from(latin, character => character.charCodeAt(0)));
  } catch {
    return null;
  }
  const colon = decoded.indexOf(":");
  return colon === -1 ? null : decoded.slice(colon + 1);
}

/**
 * The gate itself, testable without the Next runtime: pass the expected password
 * explicitly instead of reading SITE_PASSWORD. Returns the matching credential
 * source, or null when access must be refused.
 */
async function acceptedCredential(request: Request, expected: string): Promise<"cookie" | "header" | "basic" | null> {
  const expectedDigest = await digestHex(expected);
  const auth = request.headers.get("authorization");
  if (auth?.toLowerCase().startsWith("basic ")) {
    const password = basicPassword(auth);
    if (password && constantTimeEqual(await digestHex(password), expectedDigest)) return "basic";
  }
  const header = request.headers.get("x-site-password");
  if (header && constantTimeEqual(await digestHex(header), expectedDigest)) return "header";
  // The gate cookie holds a signed token, not the password digest.
  const gateCookie = readCookie(request, GATE_COOKIE);
  if (gateCookie && (await gateCookieValid(gateCookie, expected))) return "cookie";
  return null;
}

function requestWasHttps(request: NextRequest): boolean {
  return request.headers.get("x-forwarded-proto") === "https" || new URL(request.url).protocol === "https:";
}

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const expected = process.env.SITE_PASSWORD;
  if (!expected) return NextResponse.next();
  const source = await acceptedCredential(request, expected);
  if (!source) {
    return new NextResponse("This PetTrail prototype needs the site password.", {
      status: 401,
      headers: { "WWW-Authenticate": 'Basic realm="PetTrail", charset="UTF-8"' },
    });
  }
  const response = NextResponse.next();
  if (source !== "cookie") {
    // Remember the accepted browser with a signed, expiring token.
    response.cookies.set({
      name: GATE_COOKIE,
      value: await createGateCookie(expected),
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: COOKIE_DAYS * 24 * 60 * 60,
      secure: requestWasHttps(request),
    });
  }
  return response;
}
