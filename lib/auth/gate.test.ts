import { afterEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { NextRequest } from "next/server";
import { proxy } from "../../proxy";

const PASSWORD = "gate-password-1";

// The cookie value the gate sets is the SHA-256 digest of the site password.
const digest = createHash("sha256").update(PASSWORD).digest("hex");
const basic = (password: string) => `Basic ${btoa(`:${password}`)}`;

const call = (url = "http://localhost:3100/", headers: Record<string, string> = {}) => {
  const request = new NextRequest(url, { headers });
  return proxy(request);
};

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

  it("accepts the password via Basic auth, header, query or accepted cookie", async () => {
    process.env.SITE_PASSWORD = PASSWORD;
    const viaBasic = await call("http://localhost:3100/", { authorization: basic(PASSWORD) });
    expect(viaBasic.status).toBe(200);
    expect(viaBasic.headers.get("x-middleware-next")).toBe("1");
    // First accepted entry sets an HttpOnly, SameSite=Lax gate cookie.
    const cookie = viaBasic.cookies.get("pettrail_gate");
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/" });
    expect(cookie?.value).toBe(digest);
    expect(await call("http://localhost:3100/", { "x-site-password": PASSWORD })).toBeInstanceOf(Response);
    expect((await call(`http://localhost:3100/?password=${PASSWORD}`)).status).toBe(200);
    expect((await call("http://localhost:3100/", { cookie: `pettrail_gate=${digest}` })).status).toBe(200);
  });

  it("refuses a wrong password or a forged cookie", async () => {
    process.env.SITE_PASSWORD = PASSWORD;
    expect((await call("http://localhost:3100/", { authorization: basic("wrong") })).status).toBe(401);
    expect((await call("http://localhost:3100/", { "x-site-password": "wrong" })).status).toBe(401);
    expect((await call("http://localhost:3100/", { cookie: "pettrail_gate=not-the-digest" })).status).toBe(401);
  });

  it("stays off for empty-string SITE_PASSWORD", async () => {
    process.env.SITE_PASSWORD = "";
    expect((await call()).status).toBe(200);
  });
});
