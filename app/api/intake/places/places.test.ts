import { afterEach, describe, expect, it, vi } from "vitest";
import { createPlaceHandlers } from "./handlers";

const ask = (q: string) => new Request("http://test/api/intake/places", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ q }),
});
const answer = () => new Response(JSON.stringify([{ display_name: "Paper Park", lat: "25.2", lon: "55.27" }]));

describe("place search", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("returns places, serves repeats from the cache and keeps to one request a second", async () => {
    const fetchMock = vi.fn(async () => answer());
    const { search } = createPlaceHandlers({ fetch: fetchMock, now: () => 5_000 });
    expect(await (await search(ask("Paper Park"))).json()).toEqual([{ name: "Paper Park", lat: 25.2, lon: 55.27 }]);
    expect((await search(ask("paper park"))).status).toBe(200);
    expect((await search(ask("another place"))).status).toBe(429);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("favours places near the map", async () => {
    const fetchMock = vi.fn(async (...args: Parameters<typeof fetch>) => (void args, answer()));
    const { search } = createPlaceHandlers({ fetch: fetchMock });
    await search(new Request("http://test", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ q: "Marina", near: { lat: 25.197, lon: 55.274 } }) }));
    const url = new URL(String(fetchMock.mock.calls[0][0]));
    const box = url.searchParams.get("viewbox")!.split(",").map(Number);
    expect(box.map(n => Number(n.toFixed(1)))).toEqual([54.8, 25.7, 55.8, 24.7]);
  });

  it("can be switched off, and reports a failing provider", async () => {
    const failing = createPlaceHandlers({ fetch: vi.fn(async () => new Response("", { status: 500 })) });
    expect((await failing.search(ask("Paper Park"))).status).toBe(502);
    vi.stubEnv("GEOCODER_URL", "off");
    expect((await createPlaceHandlers().search(ask("Paper Park"))).status).toBe(503);
  });
});
