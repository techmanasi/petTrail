// The account routes as HTTP: access errors become readable bodies, and attempts are limited.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCommunityHandlers } from "@/app/community/api/handlers";
import { createMatchesHandlers } from "@/app/api/matches/handlers";
import { createRelayHandlers } from "@/app/api/relay/handlers";
import { AuthError } from "@/lib/auth/errors";
import { createIntakeHandlers } from "./handlers";

afterEach(() => vi.unstubAllEnvs());

const owner = { id: "00000000-0000-4000-8000-000000000001", login: "test-owner" };
const post = (login = "test-owner", ip = "192.0.2.1") => new Request("http://test/api/intake/auth/login", {
  method: "POST", headers: { "x-forwarded-for": ip }, body: JSON.stringify({ login, password: "wrong-pass" }),
});
const failWith = (error: AuthError) => async () => { throw error; };

describe("access errors", () => {
  it.each([
    ["signIn", new AuthError(401, "invalid_credentials", "Wrong username or password.")],
    ["signUp", new AuthError(409, "login_taken", "That username is already taken.")],
  ] as const)("%s answers with the status, code and message", async (route, error) => {
    const handlers = createIntakeHandlers({ auth: { [route]: failWith(error) } });
    const response = await handlers[route](post());
    expect(response.status).toBe(error.status);
    expect(await response.json()).toEqual({ code: error.code, message: error.message });
  });

  it("are mapped by the matches, relay and community routes too", async () => {
    const error = new AuthError(403, "forbidden", "Not allowed.");
    const auth = { currentOwner: failWith(error), getOrCreateGuest: failWith(error) };
    const getPool = async () => ({}) as never;
    const request = () => new Request("http://test/");
    for (const response of [
      await createMatchesHandlers({ auth, getPool }).listPets(request()),
      await createRelayHandlers({ auth, getPool }).listThreads(request()),
      await createCommunityHandlers({ auth, getPool }).optOutNearby(request()),
    ]) {
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ code: "forbidden", message: "Not allowed." });
    }
  });
});

describe("account attempt limits", () => {
  const signIn = vi.fn(async () => { throw new AuthError(401, "invalid_credentials", "Wrong username or password."); });
  const signUp = vi.fn(async () => ({
    owner, cookie: { name: "pettrail_session" as const, value: "v", httpOnly: true as const, sameSite: "lax" as const,
      path: "/" as const, secure: false, expires: "2030-01-01T00:00:00Z" },
  }));

  it("limits sign-in by username even when the address changes", async () => {
    vi.stubEnv("TRUST_PROXY", "1");
    vi.stubEnv("AUTH_RATE_LIMIT_LOGIN_MAX", "2");
    signIn.mockClear();
    const handlers = createIntakeHandlers({ auth: { signIn } });
    expect((await handlers.signIn(post("a", "192.0.2.1"))).status).toBe(401);
    expect((await handlers.signIn(post("a", "192.0.2.2"))).status).toBe(401);
    const limited = await handlers.signIn(post("a", "192.0.2.3"));
    expect(limited.status).toBe(429);
    expect((await limited.json()).message).toContain("Too many attempts");
    expect(signIn).toHaveBeenCalledTimes(2);
  });

  it("limits sign-in and sign-up by address, ignoring an untrusted forwarded address", async () => {
    vi.stubEnv("TRUST_PROXY", "");
    vi.stubEnv("AUTH_RATE_LIMIT_IP_MAX", "1");
    vi.stubEnv("AUTH_RATE_LIMIT_SIGNUP_MAX", "1");
    const handlers = createIntakeHandlers({ auth: { signIn, signUp } });
    expect((await handlers.signIn(post("a", "192.0.2.1"))).status).toBe(401);
    expect((await handlers.signIn(post("b", "192.0.2.2"))).status).toBe(429);
    expect((await handlers.signUp(post("c", "192.0.2.1"))).status).toBe(201);
    expect((await handlers.signUp(post("d", "192.0.2.2"))).status).toBe(429);
  });
});
