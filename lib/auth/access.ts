// B1: per-owner access checks. Only the pet's own owner sees its candidates,
// messages and exact points. HTTP adapters call these against the stored target
// on every request and map AuthError to an httpError body.
import { AuthError } from "./errors";
import { currentOwnerIn, type Owner } from "./index";
import type { Db } from "./db";

export { AuthError };

/** The signed-in owner, or 401. */
export async function requireOwner(db: Db, request: Request): Promise<Owner> {
  const owner = await currentOwnerIn(db, request);
  if (!owner) throw new AuthError(401, "unauthenticated", "Sign in required");
  return owner;
}

/** True only when the pet exists and belongs to this owner. */
export async function isPetOwner(db: Db, petId: string, ownerId: string): Promise<boolean> {
  const found = await db.query("SELECT 1 FROM pets WHERE id = $1 AND owner_id = $2", [petId, ownerId]);
  return !!found.rowCount;
}

/**
 * Refuses a second owner (or anyone else) the first owner's pet: 404 when the
 * pet is missing, 403 when it belongs to someone else.
 */
export async function ensurePetOwner(db: Db, petId: string, ownerId: string): Promise<void> {
  const found = await db.query("SELECT owner_id FROM pets WHERE id = $1", [petId]);
  if (!found.rows[0]) throw new AuthError(404, "not_found", "No such pet");
  if (found.rows[0].owner_id !== ownerId) throw new AuthError(403, "forbidden", "Not this pet's owner");
}

/** requireOwner + ensurePetOwner in one step. */
export async function requirePetOwner(db: Db, request: Request, petId: string): Promise<Owner> {
  const owner = await requireOwner(db, request);
  await ensurePetOwner(db, petId, owner.id);
  return owner;
}
