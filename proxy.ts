// HTTP password gate (poc-plan.md A2, P6). When SITE_PASSWORD is set in the
// environment, every request must carry it: as a Basic-auth password, an
// x-site-password header, a ?password= query parameter, or the pettrail_gate
// cookie set by an earlier accepted request. Otherwise the answer is 401,
// including directly at the server's own address. With SITE_PASSWORD unset the
// gate is off entirely (local development and CI).
//
// This is a Next 16 proxy (formerly middleware): the repo-root proxy.ts exporting
// a `proxy` function runs for every request. It uses only Web Crypto, so it can
// run on the proxy runtime.
import { NextResponse, type NextRequest } from "next/server";

const GATE_COOKIE = "pettrail_gate";
const COOKIE_DAYS = 30;

async function digestHex(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

/** Constant-time comparison for equal-length strings (digests). */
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
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

/**
 * The gate itself, testable without the Next runtime: pass the expected password
 * explicitly instead of reading SITE_PASSWORD. Returns the matching credential
 * source, or null when access must be refused.
 */
async function acceptedCredential(request: Request, expectedDigest: string): Promise<"cookie" | "header" | "basic" | "query" | null> {
  const auth = request.headers.get("authorization");
  if (auth?.startsWith("Basic ")) {
    try {
      const decoded = atob(auth.slice("Basic ".length));
      if (constantTimeEqual(await digestHex(decoded.slice(decoded.indexOf(":") + 1)), expectedDigest)) return "basic";
    } catch {
      // Malformed Basic credentials: fall through to the other sources.
    }
  }
  const header = request.headers.get("x-site-password");
  if (header && constantTimeEqual(await digestHex(header), expectedDigest)) return "header";
  const query = new URL(request.url).searchParams.get("password");
  if (query && constantTimeEqual(await digestHex(query), expectedDigest)) return "query";
  // The gate cookie already holds the digest, so compare it directly.
  const gateCookie = readCookie(request, GATE_COOKIE);
  if (gateCookie && constantTimeEqual(gateCookie, expectedDigest)) return "cookie";
  return null;
}

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const expected = process.env.SITE_PASSWORD;
  if (!expected) return NextResponse.next();
  const expectedDigest = await digestHex(expected);
  const source = await acceptedCredential(request, expectedDigest);
  if (!source) {
    return new NextResponse("This PetTrail prototype needs the site password.", {
      status: 401,
      headers: { "WWW-Authenticate": 'Basic realm="PetTrail", charset="UTF-8"' },
    });
  }
  const response = NextResponse.next();
  if (source !== "cookie") {
    // Remember the accepted password for the browser's later requests.
    response.cookies.set({
      name: GATE_COOKIE,
      value: expectedDigest,
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: COOKIE_DAYS * 24 * 60 * 60,
      secure: request.headers.get("x-forwarded-proto") === "https",
    });
  }
  return response;
}
