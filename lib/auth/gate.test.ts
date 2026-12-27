import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { createGateCookie, gateCookieValid, proxy } from "../../proxy";

const DAY_MS = 24 * 60 * 60 * 1000;
const PASSWORD = "gate-password-1";
const UTF8_PASSWORD = "pässwörd-1";

const call = (url = "http://localhost:3100/", headers: Record<string, string> = {}) => {
  const request = new NextRequest(url, { headers });
  return proxy(request);
};

// Browsers send Basic credentials as base64 of UTF-8 "user:password".
const basic = (password: string) => `Basic ${Buffer.from(`:${password}`, "utf8").toString("base64")}`;

afterEach(() => { delete process.env.SITE_PASSWORD; });

describe("HTTP password gate", () => {
  it("lets every request through when SITE_PASSWORD is unset", async () => {
    const response = await call();
    expect(response.status).toBe(200);
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("refuses a request without the password on any path, including the server address", async () => {
    process.env.SITE_PASSWORD = PASSWORD;
    for (const url of ["http://localhost:3100/", "http://10.0.0.5:3100/api/intake/auth/me"]) {
      const response = await call(url);
      expect(response.status).toBe(401);
      expect(response.headers.get("www-authenticate")).toContain("Basic");
    }
  });

  it("never accepts the password from the query string", async () => {
    process.env.SITE_PASSWORD = PASSWORD;
    // A password in a URL leaks into browser history, logs and Referer headers.
    expect((await call(`http://localhost:3100/?password=${PASSWORD}`)).status).toBe(401);
  });

  it("accepts the password via Basic auth or header and remembers the browser with a signed cookie", async () => {
    process.env.SITE_PASSWORD = PASSWORD;
    const viaBasic = await call("http://localhost:3100/", { authorization: basic(PASSWORD) });
    expect(viaBasic.status).toBe(200);
    expect(viaBasic.headers.get("x-middleware-next")).toBe("1");
    // The first accepted entry sets an HttpOnly, SameSite=Lax gate cookie holding
    // a signed token, not the password or its digest.
    const cookie = viaBasic.cookies.get("pettrail_gate");
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/", secure: false });
    expect(cookie?.value).not.toContain(PASSWORD);
    expect(await gateCookieValid(cookie!.value, PASSWORD)).toBe(true);
    expect(await gateCookieValid(cookie!.value, "another-password")).toBe(false);
    // A remembered browser passes without the password and is not re-issued a cookie.
    const remembered = await call("http://localhost:3100/", { cookie: `pettrail_gate=${cookie!.value}` });
    expect(remembered.status).toBe(200);
    expect(remembered.cookies.get("pettrail_gate")).toBeUndefined();
    expect((await call("http://localhost:3100/", { "x-site-password": PASSWORD })).status).toBe(200);
  });

  it("marks the gate cookie Secure over https, however the https arrives", async () => {
    process.env.SITE_PASSWORD = PASSWORD;
    expect((await call("https://pettrail.example/", { "x-site-password": PASSWORD })).cookies.get("pettrail_gate")?.secure).toBe(true);
    const forwarded = await call("http://pettrail.example/", { "x-site-password": PASSWORD, "x-forwarded-proto": "https" });
    expect(forwarded.cookies.get("pettrail_gate")?.secure).toBe(true);
  });

  it("refuses an expired, tampered or foreign gate cookie", async () => {
    process.env.SITE_PASSWORD = PASSWORD;
    const expired = await createGateCookie(PASSWORD, Date.now() - 31 * DAY_MS);
    expect(await gateCookieValid(expired, PASSWORD)).toBe(false);
    expect((await call("http://localhost:3100/", { cookie: `pettrail_gate=${expired}` })).status).toBe(401);
    const valid = await createGateCookie(PASSWORD);
    const tampered = `${valid.slice(0, -2)}${valid.endsWith("ff") ? "00" : "ff"}`;
    expect(await gateCookieValid(tampered, PASSWORD)).toBe(false);
    expect((await call("http://localhost:3100/", { cookie: `pettrail_gate=${tampered}` })).status).toBe(401);
  });

  it("refuses a wrong password, a colon-less Basic header and malformed cookies", async () => {
    process.env.SITE_PASSWORD = PASSWORD;
    expect((await call("http://localhost:3100/", { authorization: basic("wrong") })).status).toBe(401);
    // No colon in the decoded credentials means they are not a user:password pair.
    const colonless = `Basic ${Buffer.from("just-a-password", "utf8").toString("base64")}`;
    expect((await call("http://localhost:3100/", { authorization: colonless })).status).toBe(401);
    expect((await call("http://localhost:3100/", { "x-site-password": "wrong" })).status).toBe(401);
    // A malformed cookie value must be treated as absent, not crash the request.
    expect((await call("http://localhost:3100/", { cookie: "pettrail_gate=%" })).status).toBe(401);
    expect((await call("http://localhost:3100/", { cookie: "pettrail_gate=notatoken" })).status).toBe(401);
  });

  it("matches a non-ASCII site password sent as UTF-8 Basic auth", async () => {
    process.env.SITE_PASSWORD = UTF8_PASSWORD;
    expect((await call("http://localhost:3100/", { authorization: basic(UTF8_PASSWORD) })).status).toBe(200);
    expect((await call("http://localhost:3100/", { authorization: basic("wrong") })).status).toBe(401);
  });

  it("stays off for empty-string SITE_PASSWORD", async () => {
    process.env.SITE_PASSWORD = "";
    expect((await call()).status).toBe(200);
  });
});
