// R1: the growing search radius around the last confirmed sighting (or last-seen point).
// The radius restarts whenever the zone re-centres, because the caller passes elapsed
// hours measured from that re-centring event.
import { radiusRequest, radiusMetres } from "@/contracts/zone";
import type { SearchRadius } from "@/contracts/zone";

type Curve = { start: number; end: number; hours: number };

// Diameter of an indoor cat's ordinary range, growing to about a kilometre of a
// possible journey over the first week (docs/poc-plan.md A8, D1).
const CAT_HOURS = 7 * 24;
const CAT_CURVES: Record<"indoor" | "outdoor" | "unknown", Curve> = {
  indoor: { start: 39, end: 137, hours: CAT_HOURS },
  outdoor: { start: 300, end: 1609, hours: CAT_HOURS },
  unknown: { start: 50, end: 500, hours: CAT_HOURS },
};
// A dog travels far faster: the curve completes in three days.
const DOG_CURVE: Curve = { start: 122, end: 1600, hours: 3 * 24 };

export const searchRadius: SearchRadius = (input) => {
  const { species, outdoorAccess, elapsedHours } = radiusRequest.parse(input);
  let curve: Curve | null = null;
  if (species === "cat") curve = CAT_CURVES[outdoorAccess];
  else if (species === "dog") curve = DOG_CURVE;
  // Birds and other animals have no measured range: no radius applies.
  // An unknown species cannot be sized either, so it gets none.
  if (!curve) return null;
  const fraction = Math.min(1, elapsedHours / curve.hours);
  return curve.start + (curve.end - curve.start) * fraction;
};

export { radiusRequest, radiusMetres };
