import type { Pool } from "pg";
import type { CurrentOwner } from "@/contracts/auth";
import type { NearbyState } from "./NearbyAlerts";

/** The signed-in owner's own opt-in, and nobody else's. */
export async function nearbyState(pool: Pick<Pool, "query">, currentOwner: CurrentOwner, request: Request): Promise<NearbyState> {
  const owner = await currentOwner(request);
  if (!owner) return { signedIn: false, home: null };
  const result = await pool.query(
    `SELECT h.general_area AS "generalArea", h.rounded_lat AS lat, h.rounded_lon AS lon
     FROM home_areas h JOIN consents c ON c.id = h.consent_id
     WHERE h.owner_id = $1 AND c.withdrawn_at IS NULL`, [owner.id],
  );
  return { signedIn: true, home: result.rows[0] ?? null };
}
