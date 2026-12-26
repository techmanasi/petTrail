import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PoolClient } from "pg";
// B1 database regressions. Point TEST_DATABASE_URL at a disposable database
// migrated with DATABASE_URL and npm run db:migrate. Each case rolls back.
import { AuthError, ensurePetOwner, isPetOwner, requirePetOwner } from "./access";
import { currentOwnerIn, getOrCreateGuestIn, signInIn, signOutIn, signUpIn } from "./index";
import { creditReport } from "@/app/api/relay";

describe.skipIf(!process.env.TEST_DATABASE_URL)("auth database", () => {
  let pool: Pool;
  let tx: PoolClient;
  beforeAll(() => { pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL }); });
  afterAll(async () => { await pool.end(); });
  beforeEach(async () => {
    tx = await pool.connect();
    await tx.query("BEGIN");
  });
  afterEach(async () => { try { await tx.query("ROLLBACK"); } finally { tx.release(); } });

  const request = (cookie?: string) =>
    new Request("http://localhost:3100/", { headers: cookie ? { cookie } : {} });
  const login = () => `owner-${randomUUID()}@example.test`;

  it("signs up, keeps the session in an HttpOnly cookie and signs out", async () => {
    const account = await signUpIn(tx, request(), { login: login(), password: "test-password-1" });
    expect(account.owner.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(account.cookie).toMatchObject({
      name: "pettrail_session", httpOnly: true, sameSite: "lax", path: "/", secure: false,
    });
    expect(account.cookie.expires).toMatch(/^20\d\d-/);
    const withSession = request(`pettrail_session=${account.cookie.value}`);
    expect(await currentOwnerIn(tx, withSession)).toEqual(account.owner);
    await signOutIn(tx, withSession);
    expect(await currentOwnerIn(tx, withSession)).toBeNull();
  });

  it("refuses a duplicate login with 409", async () => {
    const used = login();
    await signUpIn(tx, request(), { login: used, password: "test-password-1" });
    await expect(signUpIn(tx, request(), { login: used, password: "other-password" }))
      .rejects.toMatchObject({ status: 409, code: "login_taken" });
  });

  it("leaves the guest unlinked when sign-up fails on a taken login", async () => {
    const used = login();
    await signUpIn(tx, request(), { login: used, password: "test-password-1" });
    const guest = await getOrCreateGuestIn(tx, request());
    // The failed statement aborts the surrounding transaction; isolate it so the
    // guest row can be inspected afterwards.
    await tx.query("SAVEPOINT before_taken_login");
    await expect(signUpIn(tx, request(`pettrail_guest=${guest.cookie!.value}`),
      { login: used, password: "other-password" })).rejects.toMatchObject({ status: 409 });
    await tx.query("ROLLBACK TO SAVEPOINT before_taken_login");
    // The failed carry-over must not have touched the guest row.
    const left = await tx.query("SELECT owner_id FROM guests WHERE id = $1", [guest.guest.id]);
    expect(left.rows[0].owner_id).toBeNull();
  });

  it("refuses an owner past its retention date to sign in or hold a session", async () => {
    const account = await signUpIn(tx, request(), { login: login(), password: "test-password-1" });
    const withSession = request(`pettrail_session=${account.cookie.value}`);
    expect(await currentOwnerIn(tx, withSession)).toEqual(account.owner);
    await tx.query("UPDATE owners SET retention_until = now() - interval '1 second' WHERE id = $1", [account.owner.id]);
    expect(await currentOwnerIn(tx, withSession)).toBeNull();
    await expect(signInIn(tx, request(), { login: account.owner.login, password: "test-password-1" }))
      .rejects.toMatchObject({ status: 401, code: "invalid_credentials" });
  });

  it("gives an upgraded guest's cookie a fresh guest instead of the owner-linked one", async () => {
    const guest = await getOrCreateGuestIn(tx, request());
    const account = await signUpIn(tx, request(`pettrail_guest=${guest.cookie!.value}`),
      { login: login(), password: "test-password-1" });
    // The same cookie must no longer act as the owner-linked guest.
    const again = await getOrCreateGuestIn(tx, request(`pettrail_guest=${guest.cookie!.value}`));
    expect(again.guest.id).not.toBe(guest.guest.id);
    expect(again.guest.id).not.toBe(null);
    expect(again.cookie?.name).toBe("pettrail_guest");
    const linked = await tx.query("SELECT owner_id FROM guests WHERE id = $1", [guest.guest.id]);
    expect(linked.rows[0].owner_id).toBe(account.owner.id);
  });

  it("treats a malformed cookie value as absent instead of crashing", async () => {
    expect(await currentOwnerIn(tx, request("pettrail_session=%"))).toBeNull();
    const created = await getOrCreateGuestIn(tx, request("pettrail_guest=%"));
    expect(created.cookie?.name).toBe("pettrail_guest");
  });

  it("reuses one guest per cookie and creates one when there is none", async () => {
    const first = await getOrCreateGuestIn(tx, request());
    expect(first.cookie?.name).toBe("pettrail_guest");
    expect(first.cookie?.httpOnly).toBe(true);
    const again = await getOrCreateGuestIn(tx, request(`pettrail_guest=${first.cookie!.value}`));
    expect(again.guest.id).toBe(first.guest.id);
    expect(again.cookie).toBeNull();
    expect((await getOrCreateGuestIn(tx, request())).guest.id).not.toBe(first.guest.id);
  });

  it("carries the guest thread and message balance over on sign-up", async () => {
    const guest = await getOrCreateGuestIn(tx, request());
    const credited = await creditReport({ guestId: guest.guest.id, reportId: randomUUID() }, tx);
    expect(credited).toEqual({ remaining: 3, reportsCredited: 1 });
    // A relay thread for this guest, answered by a fixture owner.
    const recipient = (await tx.query(
      `INSERT INTO owners (login, password_hash, retention_until) VALUES ($1, 'fixture', now()) RETURNING id`,
      [login()],
    )).rows[0].id;
    const sighting = (await tx.query(
      `INSERT INTO sightings (guest_id, lat, lon, general_area, seen_at, retention_until)
       VALUES ($1, 0, 0, 'Test area', now(), now() + interval '1 day') RETURNING id`,
      [guest.guest.id],
    )).rows[0].id;
    const thread = (await tx.query(
      `INSERT INTO relay_threads (private_token_hash, recipient_id, guest_id, sighting_id, retention_until)
       VALUES (gen_random_uuid(), $1, $2, $3, now() + interval '1 day') RETURNING id`,
      [recipient, guest.guest.id, sighting],
    )).rows[0].id;

    const account = await signUpIn(tx, request(`pettrail_guest=${guest.cookie!.value}`),
      { login: login(), password: "test-password-1" });
    // The same guest row now belongs to the new owner, so the balance and thread survive.
    const carried = await tx.query(
      `SELECT g.id, g.owner_id, b.remaining, b.reports_credited AS "reportsCredited"
       FROM guests g JOIN message_balances b ON b.guest_id = g.id WHERE g.owner_id = $1`,
      [account.owner.id],
    );
    expect(carried.rows).toEqual([{ id: guest.guest.id, owner_id: account.owner.id, remaining: 3, reportsCredited: 1 }]);
    const threads = await tx.query(
      `SELECT t.id FROM relay_threads t JOIN guests g ON g.id = t.guest_id WHERE g.owner_id = $1`,
      [account.owner.id],
    );
    expect(threads.rows).toEqual([{ id: thread }]);
  });

  it("refuses a second owner the first owner's data", async () => {
    const first = await signUpIn(tx, request(), { login: login(), password: "test-password-1" });
    const petId = (await tx.query(
      `INSERT INTO pets (owner_id, name, species, description, last_seen_at, lat, lon, general_area,
        ownership_question, ownership_answer_hash, retention_until)
       VALUES ($1, 'Test', 'cat', 'Grey cat', now(), 0, 0, 'Test area', 'Mark?', 'fixture', now() + interval '1 day')
       RETURNING id`,
      [first.owner.id],
    )).rows[0].id;
    const second = await signUpIn(tx, request(), { login: login(), password: "test-password-2" });
    expect(await isPetOwner(tx, petId, second.owner.id)).toBe(false);
    expect(await isPetOwner(tx, petId, first.owner.id)).toBe(true);
    await expect(ensurePetOwner(tx, petId, second.owner.id)).rejects.toMatchObject({ status: 403, code: "forbidden" });
    await expect(requirePetOwner(tx, request(`pettrail_session=${second.cookie.value}`), petId))
      .rejects.toMatchObject({ status: 403, code: "forbidden" });
    await expect(requirePetOwner(tx, request(), petId)).rejects.toMatchObject({ status: 401, code: "unauthenticated" });
    await expect(requirePetOwner(tx, request(`pettrail_session=${randomUUID()}`), petId))
      .rejects.toMatchObject({ status: 401 });
  });

  it("signs in only with the correct password", async () => {
    const credentials = { login: login(), password: "test-password-1" };
    const created = await signUpIn(tx, request(), credentials);
    await expect(signInIn(tx, request(), { ...credentials, password: "wrong" }))
      .rejects.toMatchObject({ status: 401, code: "invalid_credentials" });
    await expect(signInIn(tx, request(), { login: "nobody", password: credentials.password }))
      .rejects.toMatchObject({ status: 401 });
    const session = await signInIn(tx, request(), credentials);
    expect(session.owner).toEqual(created.owner);
    expect(await currentOwnerIn(tx, request(`pettrail_session=${session.cookie.value}`))).toEqual(created.owner);
  });

  it("answers 404 for a malformed pet id instead of a database error", async () => {
    const account = await signUpIn(tx, request(), { login: login(), password: "test-password-1" });
    const withSession = request(`pettrail_session=${account.cookie.value}`);
    expect(await isPetOwner(tx, "not-a-uuid", account.owner.id)).toBe(false);
    await expect(ensurePetOwner(tx, "not-a-uuid", account.owner.id))
      .rejects.toMatchObject({ status: 404, code: "not_found" });
    await expect(requirePetOwner(tx, withSession, "not-a-uuid"))
      .rejects.toMatchObject({ status: 404, code: "not_found" });
  });

  it("builds AuthError statuses the HTTP adapters can map", async () => {
    const error = new AuthError(403, "forbidden", "Not this pet's owner");
    expect(error).toBeInstanceOf(Error);
    expect(error.status).toBe(403);
  });
});
