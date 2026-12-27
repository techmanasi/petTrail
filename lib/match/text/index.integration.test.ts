import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import type { PoolClient } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { MatchText } from "@/contracts/match";

const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const processCache = globalThis as typeof globalThis & { pettrailPool?: Pool };

function vector(component: number) {
  return Array.from({ length: 768 }, (_, index) => index === component ? 1 : 0);
}

interface FixturePet {
  species?: "cat" | "dog";
  token?: string;
  mismatch?: boolean;
  falseAlertRate?: number;
}

describe.skipIf(!databaseUrl)("text matching database", () => {
  let pool: Pool;
  let lockClient: PoolClient;
  let previousPool: Pool | undefined;
  let matchText: MatchText;
  let ownerId: string;
  let guestId: string;
  const sightingIds: string[] = [];

  beforeAll(async () => {
    process.env.DATABASE_URL = databaseUrl!;
    pool = new Pool({ connectionString: databaseUrl });
    previousPool = processCache.pettrailPool;
    processCache.pettrailPool = pool;
    lockClient = await pool.connect();
    await lockClient.query("SELECT pg_advisory_lock(72819023)");
    ({ matchText } = await import("./index"));
  }, 20_000);

  afterAll(async () => {
    try {
      await lockClient.query("SELECT pg_advisory_unlock(72819023)");
      lockClient.release();
    } finally {
      await pool.end();
      processCache.pettrailPool = previousPool;
    }
  });

  beforeEach(async () => {
    ownerId = (await pool.query(
      `INSERT INTO owners (login, password_hash, retention_until)
       VALUES ($1, 'fixture', now() + interval '1 year') RETURNING id`,
      [randomUUID()],
    )).rows[0].id;
    guestId = (await pool.query(
      `INSERT INTO guests (cookie_token_hash, retention_until)
       VALUES ($1, now() + interval '1 year') RETURNING id`,
      [randomUUID()],
    )).rows[0].id;
  });

  afterEach(async () => {
    if (sightingIds.length) {
      await pool.query("DELETE FROM sightings WHERE id = ANY($1::uuid[])", [sightingIds.splice(0)]);
    }
    await pool.query("DELETE FROM owners WHERE id = $1", [ownerId]);
    await pool.query("DELETE FROM guests WHERE id = $1", [guestId]);
  });

  async function addPet({ species = "cat", token = "fixture", mismatch = false, falseAlertRate = 0.1 }: FixturePet = {}) {
    const colours = mismatch ? ["ginger"] : ["black", "white"];
    const size = mismatch ? "large" : "small";
    return (await pool.query(
      `INSERT INTO pets
        (owner_id, name, species, description, attributes, last_seen_at, lat, lon, general_area,
         ownership_question, ownership_answer_hash, false_alert_rate, retention_until)
       VALUES ($1, 'Fixture pet', $2, $3, $4, $5, $6, 55.3, $7,
         'Fixture question?', 'fixture', $8, now() + interval '1 year')
       RETURNING id`,
      [ownerId, species,
        mismatch ? "Large ginger fixture cat with striped tail" : `Small black fixture cat ${token} white chest`,
        JSON.stringify({ species, colours, markings: mismatch ? ["striped tail"] : [token, "white chest"], size }),
        mismatch ? "2025-01-01T00:00:00Z" : "2026-12-02T00:00:00Z",
        mismatch ? 25.8 : 25.2,
        mismatch ? "Far Test District" : `Test Park ${token}`, falseAlertRate],
    )).rows[0].id as string;
  }

  async function addSighting(token = "fixture", species: "cat" | null = "cat") {
    const id = (await pool.query(
      `INSERT INTO sightings
        (guest_id, description, attributes, lat, lon, general_area, seen_at, retention_until)
       VALUES ($1, $2, $3, 25.2, 55.3, $4, '2026-12-02T00:00:00Z', now() + interval '1 year')
       RETURNING id`,
      [guestId, `Small black fixture cat ${token} white chest`, species === null ? null : JSON.stringify({
        species, colours: ["black", "white"], markings: [token, "white chest"], size: "small",
      }), `Test Park ${token}`],
    )).rows[0].id as string;
    sightingIds.push(id);
    return id;
  }

  async function addPhoto(
    parent: { petId?: string; sightingId?: string },
    embedding: number[] | null,
    expired = false,
  ) {
    await pool.query(
      `INSERT INTO photos (pet_id, sighting_id, storage_key, embedding, retention_until)
       VALUES ($1, $2, $3, $4::vector, now() + $5::interval)`,
      [parent.petId ?? null, parent.sightingId ?? null, `fixture/${randomUUID()}`,
        embedding ? JSON.stringify(embedding) : null, expired ? "-1 year" : "1 year"],
    );
  }

  it("finds the right pet for a text-only sighting and always queues it", async () => {
    const token = randomUUID();
    const rightPet = await addPet({ token, falseAlertRate: 0 });
    const wrongSpecies = await addPet({ token, species: "dog" });
    const weakerPet = await addPet({ token, mismatch: true });
    // A text-only sighting still uses words when the pet has a usable photo.
    await addPhoto({ petId: rightPet }, vector(0));
    const sightingId = await addSighting(token);

    const matches = await matchText({ sightingId });
    expect(matches.length).toBeGreaterThan(0);
    expect(matches.length).toBeLessThanOrEqual(5);
    expect(matches[0]).toMatchObject({
      petId: rightPet, sightingId, method: "text", score: 1, rank: 1,
      action: "queue", decision: "pending",
    });
    expect(matches.every(candidate => candidate.action === "queue" && candidate.decision === "pending")).toBe(true);
    expect(matches.some(candidate => candidate.petId === wrongSpecies)).toBe(false);
    expect(matches.some(candidate => candidate.petId === weakerPet)).toBe(true);

    const stored = await pool.query(
      "SELECT action, decision FROM match_candidates WHERE sighting_id = $1 AND pet_id = $2",
      [sightingId, rightPet],
    );
    expect(stored.rows).toEqual([{ action: "queue", decision: "pending" }]);
  });

  it("finds pets without a usable photo for a photo sighting, not pets that can use photo matching", async () => {
    const token = randomUUID();
    const noPhotoPet = await addPet({ token });
    const nullEmbeddingPet = await addPet({ token });
    const photoPet = await addPet({ token });
    await addPhoto({ petId: nullEmbeddingPet }, null);
    await addPhoto({ petId: photoPet }, vector(0));
    const sightingId = await addSighting(token);
    await addPhoto({ sightingId }, vector(0));

    const withoutPhoto = await matchText({ sightingId, petId: noPhotoPet });
    const withoutEmbedding = await matchText({ sightingId, petId: nullEmbeddingPet });
    expect(withoutPhoto).toHaveLength(1);
    expect(withoutEmbedding).toHaveLength(1);
    expect(withoutPhoto[0]).toMatchObject({ method: "text", action: "queue", decision: "pending" });
    expect(withoutEmbedding[0]).toMatchObject({ method: "text", action: "queue", decision: "pending" });
    expect(await matchText({ sightingId, petId: photoPet })).toEqual([]);
  });

  it("removes stale pending candidates, reranks the top five, and preserves decided rows", async () => {
    const token = randomUUID();
    const petIds: string[] = [];
    for (let index = 0; index < 7; index += 1) petIds.push(await addPet({ token }));
    const sightingId = await addSighting(token);

    const initial = await matchText({ sightingId });
    expect(initial).toHaveLength(5);
    const decidedPetId = initial[0].petId;
    const stalePendingPetId = initial[1].petId;
    const enteringPetIds = petIds.filter(petId => !initial.some(candidate => candidate.petId === petId));
    expect(enteringPetIds).toHaveLength(2);
    await pool.query(
      "UPDATE match_candidates SET decision = 'rejected', decided_at = now() WHERE sighting_id = $1 AND pet_id = $2",
      [sightingId, decidedPetId],
    );
    await pool.query("UPDATE pets SET status = 'found' WHERE id = $1", [stalePendingPetId]);

    const rematched = await matchText({ sightingId });
    expect(rematched.map(candidate => candidate.rank)).toEqual([1, 2, 3, 4, 5]);
    expect(rematched.some(candidate => candidate.petId === decidedPetId)).toBe(false);
    expect(rematched.some(candidate => candidate.petId === stalePendingPetId)).toBe(false);
    expect(enteringPetIds.every(petId => rematched.some(candidate => candidate.petId === petId))).toBe(true);

    const pending = await pool.query(
      `SELECT pet_id AS "petId", rank FROM match_candidates
       WHERE sighting_id = $1 AND method = 'text' AND decision = 'pending' ORDER BY rank`,
      [sightingId],
    );
    expect(pending.rows).toHaveLength(5);
    expect(pending.rows.map(candidate => candidate.rank)).toEqual([1, 2, 3, 4, 5]);
    expect(pending.rows.some(candidate => candidate.petId === stalePendingPetId)).toBe(false);
    expect((await pool.query(
      "SELECT 1 FROM match_candidates WHERE sighting_id = $1 AND pet_id = $2",
      [sightingId, stalePendingPetId],
    )).rowCount).toBe(0);
    const decided = await pool.query(
      "SELECT method, decision FROM match_candidates WHERE sighting_id = $1 AND pet_id = $2",
      [sightingId, decidedPetId],
    );
    expect(decided.rows).toEqual([{ method: "text", decision: "rejected" }]);
  });

  it("keeps one ranked top-five set during concurrent pet-scoped rechecks", async () => {
    const token = randomUUID();
    const petIds: string[] = [];
    for (let index = 0; index < 7; index += 1) petIds.push(await addPet({ token }));
    const sightingId = await addSighting(token);

    await Promise.all(petIds.map(petId => matchText({ sightingId, petId })));
    const stored = await pool.query(
      `SELECT pet_id AS "petId", rank FROM match_candidates
       WHERE sighting_id = $1 AND method = 'text' AND decision = 'pending' ORDER BY rank`,
      [sightingId],
    );
    expect(stored.rows).toHaveLength(5);
    expect(stored.rows.map(candidate => candidate.rank)).toEqual([1, 2, 3, 4, 5]);
    expect(new Set(stored.rows.map(candidate => candidate.petId)).size).toBe(5);
  });

  it("reranks the photo path when a pending candidate moves to text matching", async () => {
    const token = randomUUID();
    const petIds: string[] = [];
    for (let index = 0; index < 3; index += 1) petIds.push(await addPet({ token }));
    const sightingId = await addSighting(token);
    for (const [index, petId] of petIds.entries()) {
      await pool.query(
        `INSERT INTO match_candidates
          (pet_id, sighting_id, method, score, rank, action, retention_until)
         VALUES ($1, $2, 'photo', $3, $4, 'push', now() + interval '1 year')`,
        [petId, sightingId, 0.9 - index * 0.1, index + 1],
      );
    }

    expect(await matchText({ sightingId, petId: petIds[1] })).toHaveLength(1);
    const photo = await pool.query(
      `SELECT pet_id AS "petId", rank FROM match_candidates
       WHERE sighting_id = $1 AND method = 'photo' ORDER BY rank`,
      [sightingId],
    );
    expect(photo.rows).toEqual([{ petId: petIds[0], rank: 1 }, { petId: petIds[2], rank: 2 }]);
    const text = await pool.query(
      "SELECT rank FROM match_candidates WHERE sighting_id = $1 AND pet_id = $2 AND method = 'text'",
      [sightingId, petIds[1]],
    );
    expect(text.rows).toEqual([{ rank: 1 }]);
  });

  it.each(["confirmed", "rejected"] as const)("does not rewrite a %s candidate on re-match", async decision => {
    const token = randomUUID();
    const petId = await addPet({ token });
    const sightingId = await addSighting(token);
    expect(await matchText({ sightingId, petId })).toHaveLength(1);

    await pool.query(
      `UPDATE match_candidates
       SET method = 'photo', action = 'push', score = 0.25, rank = 5, decision = $1, decided_at = now()
       WHERE sighting_id = $2 AND pet_id = $3`,
      [decision, sightingId, petId],
    );
    await pool.query("UPDATE pets SET retention_until = now() + interval '6 months' WHERE id = $1", [petId]);
    const before = await pool.query(
      `SELECT id, method, score, rank, action, decision, decided_at, retention_until
       FROM match_candidates WHERE sighting_id = $1 AND pet_id = $2`,
      [sightingId, petId],
    );

    expect(await matchText({ sightingId, petId })).toEqual([]);
    const after = await pool.query(
      `SELECT id, method, score, rank, action, decision, decided_at, retention_until
       FROM match_candidates WHERE sighting_id = $1 AND pet_id = $2`,
      [sightingId, petId],
    );
    expect(after.rows).toEqual(before.rows);
    expect(after.rows[0]).toMatchObject({ method: "photo", action: "push", rank: 5, score: 0.25, decision });
  });

  it("ignores expired parents and treats expired photo embeddings as unusable", async () => {
    const token = randomUUID();
    const activePet = await addPet({ token });
    const expiredPet = await addPet({ token });
    const expiredGalleryPet = await addPet({ token });
    const activeGalleryPet = await addPet({ token });
    await addPhoto({ petId: expiredGalleryPet }, vector(0), true);
    await addPhoto({ petId: activeGalleryPet }, vector(0));
    await pool.query("UPDATE pets SET retention_until = now() - interval '1 day' WHERE id = $1", [expiredPet]);

    const activeSighting = await addSighting(token);
    const expiredSighting = await addSighting(token);
    const activePhotoSighting = await addSighting(token);
    const expiredPhotoSighting = await addSighting(token);
    await addPhoto({ sightingId: activePhotoSighting }, vector(0));
    await addPhoto({ sightingId: expiredPhotoSighting }, vector(0), true);
    await pool.query("UPDATE sightings SET retention_until = now() - interval '1 day' WHERE id = $1", [expiredSighting]);

    expect(await matchText({ sightingId: expiredSighting, petId: activePet })).toEqual([]);
    expect(await matchText({ sightingId: activeSighting, petId: expiredPet })).toEqual([]);
    const expiredGallery = await matchText({ sightingId: activePhotoSighting, petId: expiredGalleryPet });
    const expiredSightingPhoto = await matchText({ sightingId: expiredPhotoSighting, petId: activeGalleryPet });
    expect(expiredGallery).toHaveLength(1);
    expect(expiredSightingPhoto).toHaveLength(1);
    expect(expiredGallery[0]).toMatchObject({ method: "text", action: "queue", decision: "pending" });
    expect(expiredSightingPhoto[0]).toMatchObject({ method: "text", action: "queue", decision: "pending" });
    expect((await pool.query("SELECT 1 FROM match_candidates WHERE sighting_id = ANY($1::uuid[])", [
      [activeSighting, expiredSighting],
    ])).rowCount).toBe(0);
  });

  it("treats missing sighting species as neutral on the text path only", async () => {
    const token = randomUUID();
    const catId = await addPet({ token, species: "cat" });
    const dogId = await addPet({ token, species: "dog" });
    const sightingId = await addSighting(token, null);

    const matches = await matchText({ sightingId });
    expect(matches).toHaveLength(2);
    expect(new Set(matches.map(candidate => candidate.petId))).toEqual(new Set([catId, dogId]));
    expect(matches.every(candidate => candidate.method === "text" && candidate.action === "queue")).toBe(true);
  });
});
