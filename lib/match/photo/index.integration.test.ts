import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import type { PoolClient } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { MatchPhoto } from "@/contracts/match";

const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const processCache = globalThis as typeof globalThis & { pettrailPool?: Pool };

function vector(component: number) {
  return Array.from({ length: 768 }, (_, index) => index === component ? 1 : 0);
}

// These tests use only fixtures they create and clean up. The advisory lock
// keeps the photo and text gallery regressions from seeing each other's rows.
describe.skipIf(!databaseUrl)("photo matching database", () => {
  let pool: Pool;
  let lockClient: PoolClient;
  let previousPool: Pool | undefined;
  let matchPhoto: MatchPhoto;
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
    ({ matchPhoto } = await import("./index"));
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

  async function addPet(species: "cat" | "dog") {
    return (await pool.query(
      `INSERT INTO pets
        (owner_id, name, species, description, attributes, last_seen_at, lat, lon, general_area,
         ownership_question, ownership_answer_hash, false_alert_rate, retention_until)
       VALUES ($1, 'Fixture pet', $2, 'Black fixture cat with white chest', $3,
         '2026-12-02T00:00:00Z', 25.2, 55.3, 'Test Park', 'Fixture question?', 'fixture', 0.1,
         now() + interval '1 year')
       RETURNING id`,
      [ownerId, species, JSON.stringify({
        species, colours: ["black", "white"], markings: ["white chest"], size: "small",
      })],
    )).rows[0].id as string;
  }

  async function addSighting(species: "cat" | "dog" | null) {
    const id = (await pool.query(
      `INSERT INTO sightings
        (guest_id, description, attributes, lat, lon, general_area, seen_at, retention_until)
       VALUES ($1, 'Black fixture cat with white chest', $2, 25.2, 55.3, 'Test Park',
         '2026-12-02T00:00:00Z', now() + interval '1 year')
       RETURNING id`,
      [guestId, species === null ? null : JSON.stringify({
        species, colours: ["black", "white"], markings: ["white chest"], size: "small",
      })],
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

  it("uses pgvector's best photo per pet, hard-filters species, and leaves decisions pending", async () => {
    const bestPet = await addPet("cat");
    const weakerPet = await addPet("cat");
    const wrongSpecies = await addPet("dog");
    await addPhoto({ petId: bestPet }, vector(1));
    await addPhoto({ petId: bestPet }, vector(0));
    await addPhoto({ petId: weakerPet }, vector(1));
    await addPhoto({ petId: wrongSpecies }, vector(0));
    const sightingId = await addSighting("cat");
    await addPhoto({ sightingId }, vector(0));

    const best = await matchPhoto({ sightingId, petId: bestPet });
    expect(best).toHaveLength(1);
    expect(best[0]).toMatchObject({
      petId: bestPet, sightingId, method: "photo", score: 1, rank: 1,
      action: "push", decision: "pending",
    });

    const repeated = await matchPhoto({ sightingId, petId: bestPet });
    expect(repeated[0].id).toBe(best[0].id);

    const weaker = await matchPhoto({ sightingId, petId: weakerPet });
    expect(weaker).toHaveLength(1);
    expect(weaker[0]).toMatchObject({ score: 0.2, action: "queue", decision: "pending" });
    expect(await matchPhoto({ sightingId, petId: wrongSpecies })).toEqual([]);

    const stored = await pool.query(
      "SELECT decision FROM match_candidates WHERE sighting_id = $1 ORDER BY pet_id",
      [sightingId],
    );
    expect(stored.rows).toEqual([{ decision: "pending" }, { decision: "pending" }]);
  });

  it("returns no photo candidate when the sighting has no usable embedding", async () => {
    const petId = await addPet("cat");
    await addPhoto({ petId }, vector(0));
    const sightingId = await addSighting("cat");
    await addPhoto({ sightingId }, null);
    expect(await matchPhoto({ sightingId, petId })).toEqual([]);
    expect((await pool.query("SELECT 1 FROM match_candidates WHERE sighting_id = $1", [sightingId])).rowCount).toBe(0);
  });

  it("removes stale pending candidates, reranks the top five, and preserves decided rows", async () => {
    const petIds: string[] = [];
    for (let index = 0; index < 7; index += 1) {
      const petId = await addPet("cat");
      petIds.push(petId);
      await addPhoto({ petId }, vector(0));
    }
    const sightingId = await addSighting("cat");
    await addPhoto({ sightingId }, vector(0));

    const initial = await matchPhoto({ sightingId });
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

    const rematched = await matchPhoto({ sightingId });
    expect(rematched.map(candidate => candidate.rank)).toEqual([1, 2, 3, 4, 5]);
    expect(rematched.some(candidate => candidate.petId === decidedPetId)).toBe(false);
    expect(rematched.some(candidate => candidate.petId === stalePendingPetId)).toBe(false);
    expect(enteringPetIds.every(petId => rematched.some(candidate => candidate.petId === petId))).toBe(true);

    const pending = await pool.query(
      `SELECT pet_id AS "petId", rank FROM match_candidates
       WHERE sighting_id = $1 AND method = 'photo' AND decision = 'pending' ORDER BY rank`,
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
    expect(decided.rows).toEqual([{ method: "photo", decision: "rejected" }]);
  });

  it("keeps one ranked top-five set during concurrent pet-scoped rechecks", async () => {
    const petIds: string[] = [];
    for (let index = 0; index < 7; index += 1) {
      const petId = await addPet("cat");
      petIds.push(petId);
      await addPhoto({ petId }, vector(0));
    }
    const sightingId = await addSighting("cat");
    await addPhoto({ sightingId }, vector(0));

    await Promise.all(petIds.map(petId => matchPhoto({ sightingId, petId })));
    const stored = await pool.query(
      `SELECT pet_id AS "petId", rank FROM match_candidates
       WHERE sighting_id = $1 AND method = 'photo' AND decision = 'pending' ORDER BY rank`,
      [sightingId],
    );
    expect(stored.rows).toHaveLength(5);
    expect(stored.rows.map(candidate => candidate.rank)).toEqual([1, 2, 3, 4, 5]);
    expect(new Set(stored.rows.map(candidate => candidate.petId)).size).toBe(5);
  });

  it("reranks the text path when a pending candidate moves to photo matching", async () => {
    const petIds: string[] = [];
    for (let index = 0; index < 3; index += 1) {
      const petId = await addPet("cat");
      petIds.push(petId);
      await addPhoto({ petId }, vector(0));
    }
    const sightingId = await addSighting("cat");
    await addPhoto({ sightingId }, vector(0));
    for (const [index, petId] of petIds.entries()) {
      await pool.query(
        `INSERT INTO match_candidates
          (pet_id, sighting_id, method, score, rank, action, retention_until)
         VALUES ($1, $2, 'text', $3, $4, 'queue', now() + interval '1 year')`,
        [petId, sightingId, 0.9 - index * 0.1, index + 1],
      );
    }

    expect(await matchPhoto({ sightingId, petId: petIds[1] })).toHaveLength(1);
    const text = await pool.query(
      `SELECT pet_id AS "petId", rank FROM match_candidates
       WHERE sighting_id = $1 AND method = 'text' ORDER BY rank`,
      [sightingId],
    );
    expect(text.rows).toEqual([{ petId: petIds[0], rank: 1 }, { petId: petIds[2], rank: 2 }]);
    const photo = await pool.query(
      "SELECT rank FROM match_candidates WHERE sighting_id = $1 AND pet_id = $2 AND method = 'photo'",
      [sightingId, petIds[1]],
    );
    expect(photo.rows).toEqual([{ rank: 1 }]);
  });

  it.each(["confirmed", "rejected"] as const)("does not rewrite a %s candidate on re-match", async decision => {
    const petId = await addPet("cat");
    await addPhoto({ petId }, vector(0));
    const sightingId = await addSighting("cat");
    await addPhoto({ sightingId }, vector(0));
    expect(await matchPhoto({ sightingId, petId })).toHaveLength(1);

    await pool.query(
      "UPDATE match_candidates SET decision = $1, decided_at = now() WHERE sighting_id = $2 AND pet_id = $3",
      [decision, sightingId, petId],
    );
    await pool.query(
      "UPDATE pets SET false_alert_rate = 1, retention_until = now() + interval '6 months' WHERE id = $1",
      [petId],
    );
    await pool.query("UPDATE photos SET embedding = $2::vector WHERE pet_id = $1", [petId, JSON.stringify(vector(1))]);
    const before = await pool.query(
      `SELECT id, method, score, rank, action, decision, decided_at, retention_until
       FROM match_candidates WHERE sighting_id = $1 AND pet_id = $2`,
      [sightingId, petId],
    );

    expect(await matchPhoto({ sightingId, petId })).toEqual([]);
    const after = await pool.query(
      `SELECT id, method, score, rank, action, decision, decided_at, retention_until
       FROM match_candidates WHERE sighting_id = $1 AND pet_id = $2`,
      [sightingId, petId],
    );
    expect(after.rows).toEqual(before.rows);
    expect(after.rows[0]).toMatchObject({ method: "photo", action: "push", rank: 1, decision });
  });

  it("ignores expired sightings, pets, and photo embeddings without persisting candidates", async () => {
    const activePet = await addPet("cat");
    const expiredPet = await addPet("cat");
    const expiredGalleryPet = await addPet("cat");
    await addPhoto({ petId: activePet }, vector(0));
    await addPhoto({ petId: expiredPet }, vector(0));
    await addPhoto({ petId: expiredGalleryPet }, vector(0), true);
    await pool.query("UPDATE pets SET retention_until = now() - interval '1 day' WHERE id = $1", [expiredPet]);

    const activeSighting = await addSighting("cat");
    const expiredSighting = await addSighting("cat");
    const expiredPhotoSighting = await addSighting("cat");
    await addPhoto({ sightingId: activeSighting }, vector(0));
    await addPhoto({ sightingId: expiredSighting }, vector(0));
    await addPhoto({ sightingId: expiredPhotoSighting }, vector(0), true);
    await pool.query("UPDATE sightings SET retention_until = now() - interval '1 day' WHERE id = $1", [expiredSighting]);

    expect(await matchPhoto({ sightingId: expiredSighting, petId: activePet })).toEqual([]);
    expect(await matchPhoto({ sightingId: activeSighting, petId: expiredPet })).toEqual([]);
    expect(await matchPhoto({ sightingId: activeSighting, petId: expiredGalleryPet })).toEqual([]);
    expect(await matchPhoto({ sightingId: expiredPhotoSighting, petId: activePet })).toEqual([]);
    expect((await pool.query("SELECT 1 FROM match_candidates WHERE sighting_id = ANY($1::uuid[])", [
      [activeSighting, expiredSighting, expiredPhotoSighting],
    ])).rowCount).toBe(0);
  });

  it("does not treat a missing sighting species as neutral on the photo path", async () => {
    const petId = await addPet("cat");
    await addPhoto({ petId }, vector(0));
    const sightingId = await addSighting(null);
    await addPhoto({ sightingId }, vector(0));

    expect(await matchPhoto({ sightingId })).toEqual([]);
    expect((await pool.query("SELECT 1 FROM match_candidates WHERE sighting_id = $1", [sightingId])).rowCount).toBe(0);
  });
});
