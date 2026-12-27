import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

describe("push key", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("gives the public key only when both keys are set", async () => {
    vi.stubEnv("VAPID_PUBLIC_KEY", "public-test");
    vi.stubEnv("VAPID_PRIVATE_KEY", "");
    expect(await GET().json()).toEqual({ publicKey: null });
    vi.stubEnv("VAPID_PRIVATE_KEY", "private-test");
    expect(await GET().json()).toEqual({ publicKey: "public-test" });
  });
});
