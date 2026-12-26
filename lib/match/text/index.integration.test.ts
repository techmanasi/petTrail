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

  async function addSighting(token = "fixture") {
    const id = (await pool.query(
      `INSERT INTO sightings
        (guest_id, description, attributes, lat, lon, general_area, seen_at, retention_until)
       VALUES ($1, $2, $3, 25.2, 55.3, $4, '2026-12-02T00:00:00Z', now() + interval '1 year')
       RETURNING id`,
      [guestId, `Small black fixture cat ${token} white chest`, JSON.stringify({
        species: "cat", colours: ["black", "white"], markings: [token, "white chest"], size: "small",
      }), `Test Park ${token}`],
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
});
