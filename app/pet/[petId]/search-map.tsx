"use client";

// U3: the owner HQ map. Renders trail, search ring and sighting pins from the
// real ownerHq response on an OpenFreeMap style. If tiles fail (offline, style
// error, load timeout or repeated tile errors) it degrades to a readable list
// built from the shared ui/ components, with a way to try the map again.
import { useEffect, useMemo, useRef, useState } from "react";
import type { Map as MaplibreMap } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { loadMaplibre } from "@/app/_components/maplibre";
import type { ApiResponse } from "@/contracts/http";
import { MapPin, SearchRing, Trail } from "@/ui";

export type Diary = ApiResponse<"ownerHq">;
export type DiaryCandidate = Diary["candidates"][number];

// Diary order for numbering, shared with the owner HQ screen.
export function sortBySeenAt(candidates: DiaryCandidate[]): DiaryCandidate[] {
  return [...candidates].sort((a, b) => Date.parse(a.sighting.seenAt) - Date.parse(b.sighting.seenAt));
}

// Once the pet is home, nothing is waiting for the owner any more.
const isReunited = (data: Diary) => data.pet.status === "reunited" || data.pet.status === "found";

const MAP_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
const MAP_HEIGHT_PX = 320;
const STYLE_TIMEOUT_MS = 10000;
const TILE_ERROR_LIMIT = 3;

type LatLon = { lat: number; lon: number };

function asLngLat(point: LatLon): [number, number] {
  return [point.lon, point.lat];
}

function readTokenColour(token: string): string | null {
  const value = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  return value.length > 0 ? value : null;
}

// Local circle in degrees around a centre, sized in metres.
function ringPolygonCoords(centre: LatLon, radiusMetres: number): number[][] {
  const latDegPerMetre = 1 / 111320;
  const lonDegPerMetre = 1 / (111320 * Math.cos((centre.lat * Math.PI) / 180));
  const steps = 64;
  const coords: number[][] = [];
  for (let step = 0; step <= steps; step += 1) {
    const angle = (step / steps) * Math.PI * 2;
    coords.push([
      centre.lon + radiusMetres * lonDegPerMetre * Math.cos(angle),
      centre.lat + radiusMetres * latDegPerMetre * Math.sin(angle),
    ]);
  }
  return coords;
}

type AreaFeature =
  | { type: "Feature"; properties: { kind: "ring" }; geometry: { type: "Polygon"; coordinates: [number[][]] } }
  | { type: "Feature"; properties: { kind: "trail" | "connector" }; geometry: { type: "LineString"; coordinates: number[][] } };

function areaFeatureCollection(data: Diary, candidates: DiaryCandidate[]) {
  const features: AreaFeature[] = [];  if (data.radiusMetres !== null && data.radiusMetres > 0) {
    features.push({
      type: "Feature",
      properties: { kind: "ring" },
      geometry: { type: "Polygon", coordinates: [ringPolygonCoords(data.center, data.radiusMetres)] },
    });
  }
  const trailPoints = data.confirmedTrail.map(point => asLngLat(point));
  if (trailPoints.length >= 2) {
    features.push({
      type: "Feature",
      properties: { kind: "trail" },
      geometry: { type: "LineString", coordinates: trailPoints },
    });
  }
  const trailEnd = trailPoints[trailPoints.length - 1] ?? asLngLat(data.center);
  for (const candidate of candidates) {
    if (candidate.sighting.decision !== "pending") continue;
    features.push({
      type: "Feature",
      properties: { kind: "connector" },
      geometry: { type: "LineString", coordinates: [trailEnd, asLngLat(candidate.sighting.location)] },
    });
  }
  return { type: "FeatureCollection", features } as const;
}

// South-west and north-east corners holding the centre, the whole search ring,
// the trail and every pin that is drawn (rejected sightings are not).
export function mapBounds(data: Diary): [[number, number], [number, number]] {
  const points: number[][] = [
    asLngLat(data.center),
    ...(data.radiusMetres ? ringPolygonCoords(data.center, data.radiusMetres) : []),
    ...data.confirmedTrail.map(asLngLat),
    ...data.candidates.filter(c => c.sighting.decision !== "rejected").map(c => asLngLat(c.sighting.location)),
  ];
  const lons = points.map(point => point[0]);
  const lats = points.map(point => point[1]);
  return [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]];
}
// Room for half a 44 px pin button, the ring label at the top and the map credit below.
const FIT_OPTIONS = { padding: { top: 56, bottom: 80, left: 32, right: 32 }, maxZoom: 16 };

export function SearchMap({ data, candidates }: { data: Diary; candidates: DiaryCandidate[] }) {
  const [tilesFailed, setTilesFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const sorted = useMemo(() => sortBySeenAt(candidates), [candidates]);

  useEffect(() => {
    if (tilesFailed) return;
    // Recompute here so the map only re-initialises when the data changes,
    // not on every owner HQ state change.
    const candidates = sortBySeenAt(data.candidates);
    let map: MaplibreMap | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    let styleLoaded = false;
    let tileErrors = 0;

    const degrade = () => setTilesFailed(true);

    void (async () => {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        degrade();
        return;
      }
      let maplibre: typeof import("maplibre-gl");
      try {
        maplibre = await loadMaplibre();
      } catch {
        degrade();
        return;
      }
      if (cancelled || !containerRef.current) return;
      try {
        map = new maplibre.Map({
          container: containerRef.current,
          style: MAP_STYLE_URL,
          bounds: mapBounds(data),
          fitBoundsOptions: FIT_OPTIONS,
          attributionControl: { compact: true },
        });
      } catch {
        degrade();
        return;
      }
      map.on("error", () => {
        if (cancelled) return;
        if (!styleLoaded) {
          degrade();
          return;
        }
        tileErrors += 1;
        if (tileErrors >= TILE_ERROR_LIMIT) degrade();
      });
      map.once("load", () => {
        if (cancelled) return;
        styleLoaded = true;
        addAreaLayers();
        addSightingPins();
      });
      timeout = setTimeout(() => {
        if (!cancelled && !styleLoaded) degrade();
      }, STYLE_TIMEOUT_MS);

      function addAreaLayers() {
        const current = map;
        if (!current || !current.isStyleLoaded()) return;
        const trailColour = readTokenColour("--trail");
        const ringFill = readTokenColour("--flyer");
        const ringLine = readTokenColour("--ink");
        if (!trailColour || !ringFill || !ringLine) return;
        current.addSource("search-area", { type: "geojson", data: areaFeatureCollection(data, candidates) });
        current.addLayer({
          id: "ring-fill",
          type: "fill",
          source: "search-area",
          filter: ["==", ["get", "kind"], "ring"],
          paint: { "fill-color": ringFill, "fill-opacity": 0.2 },
        });
        current.addLayer({
          id: "ring-line",
          type: "line",
          source: "search-area",
          filter: ["==", ["get", "kind"], "ring"],
          paint: { "line-color": ringLine, "line-width": 2, "line-dasharray": [2, 2] },
        });
        current.addLayer({
          id: "trail-line",
          type: "line",
          source: "search-area",
          filter: ["==", ["get", "kind"], "trail"],
          paint: { "line-color": trailColour, "line-width": 3 },
        });
        current.addLayer({
          id: "connector-line",
          type: "line",
          source: "search-area",
          filter: ["==", ["get", "kind"], "connector"],
          paint: { "line-color": trailColour, "line-width": 2, "line-dasharray": [2, 2] },
        });
      }

      function addSightingPins() {
        const current = map;
        if (!current) return;
        candidates.forEach((candidate, index) => {
          // Rejected sightings are unlisted, so they stay off the map.
          if (candidate.sighting.decision === "rejected") return;
          const status = candidate.sighting.decision === "pending" ? "pending" : "confirmed";
          const number = index + 1;
          const waiting = status === "pending" && !isReunited(data);
          const statusText = status === "confirmed" ? "confirmed" : waiting ? "waiting for owner" : "not checked";
          const marker = document.createElement(waiting ? "a" : "span");
          marker.className = "pt-map-pin-button";
          if (marker instanceof HTMLAnchorElement) {
            marker.href = `/match/${candidate.id}`;
            marker.setAttribute("aria-label", `Sighting ${number}, waiting for owner. Check sighting ${number}.`);
          } else {
            marker.setAttribute("aria-label", `Sighting ${number}, ${status === "confirmed" ? "confirmed sighting" : statusText}.`);
          }
          marker.title = `Sighting ${number}: ${statusText}`;
          const pin = document.createElement("span");
          pin.className = `pt-map-pin pt-map-pin-${status}`;
          pin.textContent = String(number);
          marker.appendChild(pin);
          new maplibre.Marker({ element: marker, anchor: "center" })
            .setLngLat(asLngLat(candidate.sighting.location))
            .addTo(current);
        });
      }
    })();

    return () => {
      cancelled = true;
      if (timeout) clearTimeout(timeout);
      map?.remove();
    };
  }, [data, tilesFailed, attempt]);

  if (tilesFailed) {
    return <SearchAreaList data={data} candidates={sorted} onRetry={() => {
      setTilesFailed(false);
      setAttempt(count => count + 1);
    }} />;
  }

  return (
    <>
    <figure
      style={{
        position: "relative",
        margin: 0,
        border: "var(--border-width) solid var(--ink)",
        backgroundColor: "var(--map-ground)",
      }}
    >
      <div
        ref={containerRef}
        style={{ height: MAP_HEIGHT_PX, width: "100%" }}
        role="region"
        aria-label={`Map of the search area around ${data.pet.generalArea} with the search ring, confirmed trail and sighting pins.`}
      />
      <figcaption style={{ position: "absolute", top: "8px", left: "8px" }}>
        <span className="pt-search-ring-label">
          {data.radiusMetres === null ? "No search ring yet" : `Search ring ${Math.round(data.radiusMetres)} m`}
        </span>
      </figcaption>
    </figure>
    {sorted.some(c => c.sighting.decision !== "rejected") && <p className="pt-data" style={{ margin: 0 }}>
      Numbered pins: solid edge is confirmed, dashed edge is not yet confirmed.
    </p>}
    </>
  );
}

// Readable fallback list shown when map tiles fail.
export function SearchAreaList({ data, candidates, onRetry }: {
  data: Diary;
  candidates: DiaryCandidate[];
  onRetry?: () => void;
}) {
  const { pet, center, radiusMetres, confirmedTrail } = data;
  const hasTrail = confirmedTrail.length >= 2;
  const reunited = isReunited(data);
  return (
    <div className="pt-stack" role="group" aria-label="Search area as a list">
      <p role="status" className="pt-data">
        Map tiles are unavailable, so the search area is shown as a list.
      </p>
      <div className="pt-row">
        {radiusMetres !== null && <SearchRing radiusMetres={Math.round(radiusMetres)} sizePx={120} />}
        <p className="pt-data">
          {radiusMetres === null
            ? "No search ring yet. The zone moves only on a confirmed sighting."
            : `Search ring ${Math.round(radiusMetres)} m, centred on ${pet.generalArea} at ${center.lat.toFixed(2)}, ${center.lon.toFixed(2)}.`}
        </p>
      </div>
      {hasTrail && (
        <div className="pt-stack">
          <div className="pt-row">
            <Trail confirmed lengthPx={110} />
            <span className="pt-data">Confirmed trail</span>
          </div>
          <div className="pt-row">
            <Trail confirmed={false} lengthPx={110} />
            <span className="pt-data">{reunited ? "Possible sighting, not checked" : "Possible sighting, waiting for you"}</span>
          </div>
        </div>
      )}
      <ul className="pt-stack" style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {candidates.map((candidate, index) => {
          if (candidate.sighting.decision === "rejected") return null;
          const status = candidate.sighting.decision === "pending" ? "pending" : "confirmed";
          const { location } = candidate.sighting;
          return (
            <li key={candidate.id} className="pt-row">
              <MapPin number={index + 1} status={status}
                {...(reunited && status === "pending" ? { showStatus: false, label: `Sighting ${index + 1}, not checked` } : {})} />
              <span className="pt-data">
                Sighting {index + 1} · {pet.generalArea} · {location.lat.toFixed(2)}, {location.lon.toFixed(2)}
                {status === "pending" ? (reunited ? " · not checked" : " · point rounded until you confirm") : ""}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="pt-data">
        {pet.name} was last seen at {new Date(pet.lastSeenAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}.
      </p>
      {onRetry && <button type="button" className="pt-btn pt-btn-secondary" onClick={onRetry}>Try map again</button>}
    </div>
  );
}
