import { randomBytes, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createRelayHandlers } from "./handlers";
import { createGuestMessageSender } from "./index";
import { hashToken } from "../intake/shared";

describe.skipIf(!process.env.TEST_DATABASE_URL)("relay HTTP database integration", () => {
  let pool: Pool;
  let ownerId: string;
  let secondOwnerId: string;
  let guestId: string;
  let sightingId: string;
  let threadId: string;
  let token: string;
  const auth = {
    currentOwner: async (request: Request) => {
      const id = request.headers.get("x-test-owner");
      return id ? { id, login: "test-owner" } : null;
    },
    getOrCreateGuest: async (request: Request) => ({ guest: { id: request.headers.get("x-test-guest") ?? randomUUID() }, cookie: null }),
  };

  beforeAll(() => { pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL }); });
  afterAll(async () => { await pool.end(); });
  beforeEach(async () => {
    ownerId = (await pool.query("INSERT INTO owners (login, password_hash, retention_until) VALUES ($1, 'fixture', now()) RETURNING id", [`owner-${randomUUID()}@example.invalid`])).rows[0].id;
    secondOwnerId = (await pool.query("INSERT INTO owners (login, password_hash, retention_until) VALUES ($1, 'fixture', now()) RETURNING id", [`second-${randomUUID()}@example.invalid`])).rows[0].id;
    guestId = (await pool.query("INSERT INTO guests (cookie_token_hash, retention_until) VALUES ($1, now()) RETURNING id", [randomUUID()])).rows[0].id;
    sightingId = (await pool.query(
      "INSERT INTO sightings (guest_id, lat, lon, general_area, seen_at, retention_until) VALUES ($1, 25, 55, 'Test area', now(), now()) RETURNING id", [guestId],
    )).rows[0].id;
    token = randomBytes(32).toString("base64url");
    threadId = (await pool.query(
      `INSERT INTO relay_threads (private_token_hash, recipient_id, guest_id, sighting_id, retention_until)
       VALUES ($1, $2, $3, $4, now() + interval '1 day') RETURNING id`, [hashToken(token), ownerId, guestId, sightingId],
    )).rows[0].id;
    await pool.query("INSERT INTO message_balances (guest_id, remaining, reports_credited, retention_until) VALUES ($1, 3, 1, now())", [guestId]);
  });
  afterEach(async () => {
    await pool.query("DELETE FROM owners WHERE id = ANY($1::uuid[])", [[ownerId, secondOwnerId]]);
    await pool.query("DELETE FROM guests WHERE id = $1", [guestId]);
  });

  function handlers() {
    return createRelayHandlers({ getPool: async () => pool, auth, sendGuestMessage: createGuestMessageSender(async () => pool) });
  }
  const context = () => ({ params: Promise.resolve({ threadId }) });
  const messageRequest = (cookie: string | null, body: string, owner?: string) => new Request("http://test", {
    method: "POST", headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}), ...(owner ? { "x-test-owner": owner } : {}) },
    body: JSON.stringify({ body }),
  });

  it("exchanges a thread-scoped private link and debits only successful guest inserts", async () => {
    const apiHandlers = handlers();
    const opened = await apiHandlers.openThread(new Request("http://test", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) }));
    expect(opened.status).toBe(200);
    expect(await opened.json()).toEqual({ threadId });
    const setCookie = opened.headers.get("set-cookie")!;
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain(`Path=/api/relay/threads/${threadId}`);
    const cookie = setCookie.split(";")[0];
    const read = await apiHandlers.readThread(new Request("http://test", { headers: { cookie } }), context());
    expect(read.status).toBe(200);
    expect((await read.json()).balance).toEqual({ remaining: 3, reportsCredited: 1 });

    const sent = await apiHandlers.sendMessage(messageRequest(cookie, "Guest fixture message"), context());
    expect(sent.status).toBe(201);
    expect((await sent.json()).balance).toEqual({ remaining: 2, reportsCredited: 1 });
    await pool.query("UPDATE message_balances SET remaining = 0 WHERE guest_id = $1", [guestId]);
    const refused = await apiHandlers.sendMessage(messageRequest(cookie, "Must not insert"), context());
    expect(refused.status).toBe(403);
    expect((await pool.query("SELECT COUNT(*)::int AS count FROM messages WHERE thread_id = $1", [threadId])).rows[0].count).toBe(1);

    const ownerReply = await apiHandlers.sendMessage(messageRequest(null, "Owner can always reply", ownerId), context());
    expect(ownerReply.status).toBe(201);
    expect((await ownerReply.json()).balance).toBeNull();
    expect((await pool.query("SELECT sender FROM messages WHERE thread_id = $1 ORDER BY created_at, id", [threadId])).rows.map(row => row.sender)).toEqual(["reporter", "owner"]);
  });

  it("refuses a second owner without inserting or debiting, while an upgraded guest is not charged", async () => {
    const apiHandlers = handlers();
    const deniedRead = await apiHandlers.readThread(new Request("http://test", { headers: { "x-test-owner": secondOwnerId } }), context());
    expect(deniedRead.status).toBe(403);
    const deniedSend = await apiHandlers.sendMessage(messageRequest(null, "Stranger message", secondOwnerId), context());
    expect(deniedSend.status).toBe(403);
    expect((await pool.query("SELECT COUNT(*)::int AS count FROM messages WHERE thread_id = $1", [threadId])).rows[0].count).toBe(0);
    expect((await pool.query("SELECT remaining FROM message_balances WHERE guest_id = $1", [guestId])).rows[0].remaining).toBe(3);

    await pool.query("UPDATE guests SET owner_id = $1 WHERE id = $2", [secondOwnerId, guestId]);
    const upgraded = await apiHandlers.sendMessage(messageRequest(null, "Signed-in reporter", secondOwnerId), context());
    expect(upgraded.status).toBe(201);
    const body = await upgraded.json();
    expect(body.balance).toBeNull();
    expect((await pool.query("SELECT remaining FROM message_balances WHERE guest_id = $1", [guestId])).rows[0].remaining).toBe(3);
    await pool.query("UPDATE message_balances SET remaining = 0 WHERE guest_id = $1", [guestId]);
    const read = await apiHandlers.readThread(new Request("http://test", { headers: { "x-test-owner": secondOwnerId } }), context());
    expect((await read.json()).balance).toBeNull();
    expect(body.messages[0]).toMatchObject({ sender: "reporter", body: "Signed-in reporter" });
  });

  it("does not turn a private link into a global thread list", async () => {
    const apiHandlers = handlers();
    const listed = await apiHandlers.listThreads(new Request("http://test", { headers: { cookie: `pettrail_relay=${token}` } }));
    expect(listed.status).toBe(200);
    expect(await listed.json()).toEqual([]);
    const guestList = await apiHandlers.listThreads(new Request("http://test", { headers: { "x-test-guest": guestId } }));
    expect(await guestList.json()).toEqual([{ threadId, sightingId }]);
  });

  it("rejects a wrong relay cookie without inserting or debiting", async () => {
    const apiHandlers = handlers();
    const cookie = `pettrail_relay=${randomBytes(32).toString("base64url")}`;
    expect((await apiHandlers.readThread(new Request("http://test", { headers: { cookie } }), context())).status).toBe(403);
    expect((await apiHandlers.sendMessage(messageRequest(cookie, "Must not insert"), context())).status).toBe(403);
    expect((await pool.query("SELECT COUNT(*)::int AS count FROM messages WHERE thread_id = $1", [threadId])).rows[0].count).toBe(0);
    expect((await pool.query("SELECT remaining FROM message_balances WHERE guest_id = $1", [guestId])).rows[0].remaining).toBe(3);
  });

  it("closes expired threads to private links, members, listings and transactional sends", async () => {
    await pool.query("UPDATE relay_threads SET retention_until = now() - interval '1 second' WHERE id = $1", [threadId]);
    const apiHandlers = handlers();
    const opened = await apiHandlers.openThread(new Request("http://test", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }),
    }));
    expect(opened.status).toBe(403);
    expect((await apiHandlers.readThread(new Request("http://test", { headers: { "x-test-owner": ownerId } }), context())).status).toBe(404);
    expect((await apiHandlers.sendMessage(messageRequest(null, "Expired owner reply", ownerId), context())).status).toBe(404);
    const listed = await apiHandlers.listThreads(new Request("http://test", { headers: { "x-test-guest": guestId } }));
    expect(await listed.json()).toEqual([]);
    const sender = createGuestMessageSender(async () => pool);
    await expect(sender({ guestId, threadId, body: "Expired guest message" })).rejects.toMatchObject({ status: 404, code: "not_found" });
    expect((await pool.query("SELECT COUNT(*)::int AS count FROM messages WHERE thread_id = $1", [threadId])).rows[0].count).toBe(0);
    expect((await pool.query("SELECT remaining FROM message_balances WHERE guest_id = $1", [guestId])).rows[0].remaining).toBe(3);
  });
});
