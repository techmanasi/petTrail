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

  async function addSighting(species: "cat" | "dog") {
    const id = (await pool.query(
      `INSERT INTO sightings
        (guest_id, description, attributes, lat, lon, general_area, seen_at, retention_until)
       VALUES ($1, 'Black fixture cat with white chest', $2, 25.2, 55.3, 'Test Park',
         '2026-12-02T00:00:00Z', now() + interval '1 year')
       RETURNING id`,
      [guestId, JSON.stringify({
        species, colours: ["black", "white"], markings: ["white chest"], size: "small",
      })],
    )).rows[0].id as string;
    sightingIds.push(id);
    return id;
  }

  async function addPhoto(parent: { petId?: string; sightingId?: string }, embedding: number[] | null) {
    await pool.query(
      `INSERT INTO photos (pet_id, sighting_id, storage_key, embedding, retention_until)
       VALUES ($1, $2, $3, $4::vector, now() + interval '1 year')`,
      [parent.petId ?? null, parent.sightingId ?? null, `fixture/${randomUUID()}`,
        embedding ? JSON.stringify(embedding) : null],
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
});
