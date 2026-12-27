/**
 * Loads MapLibre with its worker URL set. Under a bundler the library cannot
 * find the worker by itself; `new URL` makes Turbopack emit it as an asset.
 */
export async function loadMaplibre() {
  const maplibre = await import("maplibre-gl");
  maplibre.setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).toString());
  return maplibre;
}
