// Place search through OpenStreetMap's Nominatim. Its usage policy sets the shape here:
// no search-as-you-type, at most one request a second, cached results, an identifying
// User-Agent, and a way to switch it off (GEOCODER_URL=off).
import { api, type ApiResponse } from "@/contracts/http";
import { bodyJson, HttpError, json, run } from "../shared";

type Places = ApiResponse<"searchPlaces">;
const DEFAULT_URL = "https://nominatim.openstreetmap.org/search";
const CACHE_LIMIT = 200;

export function createPlaceHandlers(overrides: { fetch?: typeof fetch; now?: () => number } = {}) {
  const cache = new Map<string, Places>();
  let lastCall = 0;

  const search = async (request: Request) => run(async () => {
    const { body } = api.searchPlaces.request.parse({ params: {}, query: {}, body: await bodyJson(request) });
    const base = process.env.GEOCODER_URL?.trim() || DEFAULT_URL;
    if (base === "off") throw new HttpError(503, "search_off", "Place search is switched off. Tap the map instead.");
    // Where the map is, to about 10 km: places there are listed first, others are still found.
    const near = body.near && { lat: Number(body.near.lat.toFixed(1)), lon: Number(body.near.lon.toFixed(1)) };
    const key = `${body.q.toLowerCase()}|${near ? `${near.lat},${near.lon}` : ""}`;
    const cached = cache.get(key);
    if (cached) return json(cached);
    const now = (overrides.now ?? Date.now)();
    if (now - lastCall < 1_000) throw new HttpError(429, "rate_limited", "Search is busy. Try again in a second.");
    lastCall = now;

    const url = new URL(base);
    url.search = new URLSearchParams({ q: body.q, format: "jsonv2", limit: "5", "accept-language": "en",
      ...(near ? { viewbox: `${near.lon - 0.5},${near.lat + 0.5},${near.lon + 0.5},${near.lat - 0.5}` } : {}) }).toString();
    let places: Places;
    try {
      const response = await (overrides.fetch ?? fetch)(url, {
        headers: { "User-Agent": "PetTrail-POC" }, signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) throw new Error(String(response.status));
      const rows = await response.json() as { display_name: string; lat: string; lon: string }[];
      places = api.searchPlaces.response.parse(rows.map(row => ({ name: row.display_name, lat: Number(row.lat), lon: Number(row.lon) })));
    } catch {
      throw new HttpError(502, "search_failed", "Search did not work. Tap the map instead.");
    }
    if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
    cache.set(key, places);
    return json(places);
  });

  return { search };
}
