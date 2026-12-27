export const OPENFREEMAP_LIBERTY_STYLE = "https://tiles.openfreemap.org/styles/liberty";

export interface Coordinates {
  lat: number;
  lon: number;
}

export interface ParsedCoordinates {
  point: Coordinates | null;
  missingError?: string;
  latError?: string;
  lonError?: string;
}

export function isNullIsland(point: Coordinates): boolean {
  return point.lat === 0 && point.lon === 0;
}

export function parseCoordinates(latText: string, lonText: string): ParsedCoordinates {
  const trimmedLat = latText.trim();
  const trimmedLon = lonText.trim();

  if (!trimmedLat && !trimmedLon) {
    return {
      point: null,
      missingError: "Choose a point on the map, use your location, or enter coordinates.",
    };
  }

  const lat = Number(trimmedLat);
  const lon = Number(trimmedLon);

  let latError: string | undefined;
  let lonError: string | undefined;

  if (!trimmedLat || !Number.isFinite(lat) || lat < -90 || lat > 90) {
    latError = "Latitude must be between -90 and 90.";
  }
  if (!trimmedLon || !Number.isFinite(lon) || lon < -180 || lon > 180) {
    lonError = "Longitude must be between -180 and 180.";
  }

  if (latError || lonError) {
    return { point: null, latError, lonError };
  }

  const candidate = { lat, lon };
  if (isNullIsland(candidate)) {
    return {
      point: null,
      missingError: "Choose a real location; (0, 0) cannot be used.",
    };
  }

  return { point: candidate };
}

export function formatPointInWords(point: Coordinates): string {
  const latWord =
    point.lat > 0
      ? `${point.lat.toFixed(4)} degrees north`
      : point.lat < 0
        ? `${Math.abs(point.lat).toFixed(4)} degrees south`
        : "0.0000 degrees (equator)";
  const lonWord =
    point.lon > 0
      ? `${point.lon.toFixed(4)} degrees east`
      : point.lon < 0
        ? `${Math.abs(point.lon).toFixed(4)} degrees west`
        : "0.0000 degrees (prime meridian)";
  return `Pin placed at ${latWord}, ${lonWord}.`;
}
