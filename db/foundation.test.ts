import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, afterEach, describe, expect, it } from "vitest";
import type { PoolClient } from "pg";
import { creditReport } from "../app/api/relay";

// Point this at a migrated disposable database. Each case rolls back its fixtures.
describe.skipIf(!process.env.TEST_DATABASE_URL)("foundation database", () => {
  let pool: Pool;
  let tx: PoolClient;
  let guestId: string;
  beforeAll(() => { pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL }); });
  afterAll(async () => { await pool.end(); });
  beforeEach(async () => {
    tx = await pool.connect();
    await tx.query("BEGIN");
    guestId = (await tx.query(`INSERT INTO guests (cookie_token_hash, retention_until)
      VALUES (gen_random_uuid(), now() + interval '1 day') RETURNING id`)).rows[0].id;
  });
  afterEach(async () => { try { await tx.query("ROLLBACK"); } finally { tx.release(); } });

  async function sighting(petId: string | null = null) {
    return (await tx.query(`INSERT INTO sightings (reported_pet_id, guest_id, lat, lon, general_area, seen_at, status, retention_until)
      VALUES ($1, $2, 0, 0, 'Test area', now(), 'rejected', now()) RETURNING id`, [petId, guestId])).rows[0].id;
  }

  it("keeps flyer evidence and relay history, preserving a decision for another pet", async () => {
    const owner = (await tx.query(`INSERT INTO owners (login, password_hash, retention_until)
      VALUES (gen_random_uuid(), 'fixture', now()) RETURNING id`)).rows[0].id;
    const { rows: pets } = await tx.query(`INSERT INTO pets (owner_id, name, species, description, last_seen_at,
      lat, lon, general_area, ownership_question, ownership_answer_hash, retention_until)
      SELECT $1, 'Test', 'cat', 'Grey', now(), 0, 0, 'Test area', 'Mark?', 'fixture', now()
      FROM generate_series(1, 2) RETURNING id`, [owner]);
    const id = await sighting(pets[0].id);
    const other = await sighting(pets[0].id);
    await tx.query(`INSERT INTO match_candidates (pet_id, sighting_id, method, score, rank, action, decision, retention_until)
      VALUES ($1, $2, 'text', 1, 1, 'queue', 'confirmed', now())`, [pets[1].id, other]);
    await tx.query("INSERT INTO photos (sighting_id, storage_key, retention_until) VALUES ($1, gen_random_uuid(), now())", [id]);
    const thread = await tx.query(`INSERT INTO relay_threads (private_token_hash, recipient_id, guest_id, sighting_id, retention_until)
      VALUES (gen_random_uuid(), $1, $2, $3, now()) RETURNING id`, [owner, guestId, id]);
    await tx.query("INSERT INTO messages (thread_id, sender, body, retention_until) VALUES ($1, 'reporter', 'Test', now())",
      [thread.rows[0].id]);
    await tx.query("DELETE FROM pets WHERE id=$1", [pets[0].id]);
    const evidence = await tx.query(`SELECT reported_pet_id, status FROM sightings s JOIN photos p ON p.sighting_id=s.id
      JOIN relay_threads t ON t.sighting_id=s.id JOIN messages m ON m.thread_id=t.id WHERE s.id=$1`, [id]);
    expect(evidence.rows).toEqual([{ reported_pet_id: null, status: "unlisted" }]);
    expect((await tx.query("SELECT status FROM sightings WHERE id=$1", [other])).rows[0].status).toBe("confirmed");
  });

  it("refuses duplicate alert rows for the same candidate or nearby owner and pet", async () => {
    const owner = (await tx.query(`INSERT INTO owners (login, password_hash, retention_until)
      VALUES (gen_random_uuid(), 'fixture', now()) RETURNING id`)).rows[0].id;
    const pet = (await tx.query(`INSERT INTO pets (owner_id, name, species, description, last_seen_at,
      lat, lon, general_area, ownership_question, ownership_answer_hash, retention_until)
      VALUES ($1, 'Test', 'cat', 'Grey', now(), 0, 0, 'Test area', 'Mark?', 'fixture', now()) RETURNING id`,
    [owner])).rows[0].id;
    const sightingId = await sighting(pet);
    const candidate = (await tx.query(`INSERT INTO match_candidates
      (pet_id, sighting_id, method, score, rank, action, retention_until)
      VALUES ($1, $2, 'photo', 1, 1, 'push', now()) RETURNING id`, [pet, sightingId])).rows[0].id;
    await tx.query(`INSERT INTO alerts (owner_id, candidate_id, pet_id, kind, status, retention_until)
      VALUES ($1, $2, $3, 'candidate', 'delivered', now())`, [owner, candidate, pet]);
    await tx.query("SAVEPOINT duplicate_candidate_alert");
    await expect(tx.query(`INSERT INTO alerts (owner_id, candidate_id, pet_id, kind, status, retention_until)
      VALUES ($1, $2, $3, 'candidate', 'delivered', now())`, [owner, candidate, pet])).rejects.toThrow();
    await tx.query("ROLLBACK TO SAVEPOINT duplicate_candidate_alert");

    await tx.query(`INSERT INTO alerts (owner_id, candidate_id, pet_id, kind, status, retention_until)
      VALUES ($1, NULL, $2, 'nearby', 'delivered', now())`, [owner, pet]);
    await tx.query("SAVEPOINT duplicate_nearby_alert");
    await expect(tx.query(`INSERT INTO alerts (owner_id, candidate_id, pet_id, kind, status, retention_until)
      VALUES ($1, NULL, $2, 'nearby', 'delivered', now())`, [owner, pet])).rejects.toThrow();
    await tx.query("ROLLBACK TO SAVEPOINT duplicate_nearby_alert");
  });

  it("retains a guest-scoped receipt after deleting and resubmitting a sighting", async () => {
    const reportId = randomUUID();
    const id = await sighting();
    const first = await creditReport({ guestId, reportId }, tx);
    expect(first).toEqual({ remaining: 3, reportsCredited: 1 });
    await tx.query("DELETE FROM sightings WHERE id=$1", [id]);
    await sighting();
    expect(await creditReport({ guestId, reportId }, tx)).toEqual(first);
    expect(await creditReport({ guestId, reportId: randomUUID() }, tx)).toEqual({ remaining: 5, reportsCredited: 2 });
    const other = await tx.query("INSERT INTO guests (cookie_token_hash, retention_until) VALUES (gen_random_uuid(), now()) RETURNING id");
    expect(await creditReport({ guestId: other.rows[0].id, reportId }, tx)).toEqual(first);
  });
});
