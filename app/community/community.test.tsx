import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import ReportPage from "./report/page";
import { createCommunityHandlers, REPORTS_PER_DAY } from "./api/handlers";
import { DirectoryView } from "./Directory";
import { NearbyAlerts, roundCoordinate } from "./nearby/NearbyAlerts";
import { nearbyState } from "./nearby/state";
import { seedDirectory } from "./seed-directory";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }) }));

describe("community screens", () => {
  const view = (state: Parameters<typeof DirectoryView>[0]["state"]) =>
    renderToStaticMarkup(<DirectoryView state={state} signedIn={false} onRetry={() => {}} />);

  it("shows loading, empty, error and listed states without contact details", () => {
    expect(view({ status: "loading" })).toContain("Loading");
    expect(view({ status: "error" })).toContain("Try again");
    expect(view({ status: "ready", entries: [] })).toContain("No volunteers or clinics are listed yet.");
    const html = view({ status: "ready", entries: [{ id: randomUUID(), label: "Test clinic", kind: "clinic", generalArea: "Paper Park" }] });
    expect(html).toContain("Test clinic");
    expect(html).toContain("Send a message");
    expect(html).not.toMatch(/tel:|mailto:/);
  });

  it("keeps nearby alerts off until consent, and asks a signed-out visitor to log in", () => {
    const off = renderToStaticMarkup(<NearbyAlerts state={{ signedIn: true, home: null }} />);
    expect(off).toContain("Alerts are off");
    expect(off).toContain('aria-pressed="false"');
    expect(renderToStaticMarkup(<NearbyAlerts state={{ signedIn: false, home: null }} />)).toContain("Log in");
    expect(roundCoordinate(25.123456)).toBe(25.12);
  });

  it("only offers a report form for a well-formed target", async () => {
    const good = renderToStaticMarkup(await ReportPage({ searchParams: Promise.resolve({ kind: "pet", id: randomUUID() }) }));
    expect(good).toContain("What is wrong?");
    const bad = renderToStaticMarkup(await ReportPage({ searchParams: Promise.resolve({ kind: "owner", id: "1" }) }));
    expect(bad).toContain("Nothing to report here");
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("community HTTP database integration", () => {
  let pool: Pool;
  let ownerId: string;
  let otherId: string;
  const auth = {
    currentOwner: async (request: Request) => {
      const id = request.headers.get("x-test-owner");
      return id ? { id, login: "test-owner" } : null;
    },
    getOrCreateGuest: async (request: Request) => ({ guest: { id: request.headers.get("x-test-guest") ?? randomUUID() }, cookie: null }),
  };
  const api = () => createCommunityHandlers({ getPool: async () => pool, auth });
  const context = (id: string) => ({ params: Promise.resolve({ id }) });
  const request = (body: unknown, who: { owner?: string; guest?: string } = {}, method = "POST") => new Request("http://test", {
    method,
    headers: {
      "content-type": "application/json",
      ...(who.owner ? { "x-test-owner": who.owner } : {}), ...(who.guest ? { "x-test-guest": who.guest } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const one = async (sql: string, values: unknown[] = []) => (await pool.query(sql, values)).rows[0];
  const newOwner = async () => (await one(
    "INSERT INTO owners (login, password_hash, retention_until) VALUES ($1, 'fixture', now() + interval '1 day') RETURNING id",
    [`n2-${randomUUID()}.invalid`])).id as string;
  const newGuest = async (messages: number) => {
    const id = (await one("INSERT INTO guests (cookie_token_hash, retention_until) VALUES ($1, now() + interval '1 day') RETURNING id", [randomUUID()])).id as string;
    await pool.query("INSERT INTO message_balances (guest_id, remaining, reports_credited, retention_until) VALUES ($1, $2, 1, now())", [id, messages]);
    return id;
  };
  // Already past retention, so other suites' matching ignores these fixtures.
  const newPet = async (owner: string, area: string) => (await one(
    `INSERT INTO pets (owner_id, name, species, description, last_seen_at, lat, lon, general_area, ownership_question, ownership_answer_hash, retention_until)
     VALUES ($1, 'Fixture', 'cat', 'Grey', now(), 25.2, 55.3, $2, 'q', 'a', now()) RETURNING id`, [owner, area])).id as string;
  const consentFor = async (owner: string, purpose = "nearby_alerts") => (await one(
    `INSERT INTO consents (owner_id, purpose, recipients, countries, notice_version, method, retention_until)
     VALUES ($1, $2, '{PetTrail}', '{Test}', 'v1', 'toggle', now() + interval '1 day') RETURNING id`, [owner, purpose])).id as string;
  const entryId = async () => (await one("SELECT id FROM directory WHERE kind = 'clinic' LIMIT 1")).id as string;

  beforeAll(async () => {
    vi.stubEnv("DATABASE_URL", process.env.TEST_DATABASE_URL!);
    pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
    await seedDirectory(pool);
    await seedDirectory(pool);
    ownerId = await newOwner();
    otherId = await newOwner();
  });
  afterAll(async () => { await pool.end(); vi.unstubAllEnvs(); });

  it("lists all three kinds once, with no relay owner or contact details", async () => {
    const entries = await (await api().directory(request(undefined, {}, "GET"))).json();
    expect(entries.map((entry: { kind: string }) => entry.kind).sort()).toEqual(["clinic", "shelter", "volunteer"]);
    for (const entry of entries) expect(Object.keys(entry).sort()).toEqual(["generalArea", "id", "kind", "label"]);
  });

  it("sends through one relay thread, debits a guest only, and refuses at zero", async () => {
    const id = await entryId();
    const guest = await newGuest(2);
    const first = await api().contactDirectory(request({ body: "Hello" }, { guest }), context(id));
    expect(first.status).toBe(201);
    const second = await api().contactDirectory(request({ body: "Again" }, { guest }), context(id));
    expect(await second.json()).toEqual(await first.json());
    const refused = await api().contactDirectory(request({ body: "No balance" }, { guest }), context(id));
    expect(refused.status).toBe(403);
    expect((await refused.json()).code).toBe("balance_exhausted");
    expect((await one("SELECT COUNT(*)::int AS n FROM messages m JOIN relay_threads t ON t.id = m.thread_id WHERE t.guest_id = $1", [guest])).n).toBe(2);
    expect((await api().contactDirectory(request({ body: "Signed in" }, { owner: ownerId }), context(id))).status).toBe(201);
    expect((await api().contactDirectory(request({ body: "x" }, { owner: ownerId }), context(randomUUID()))).status).toBe(404);
    expect((await api().contactDirectory(request({ body: "x".repeat(1001) }, { owner: ownerId }), context(id))).status).toBe(400);
  });

  it("takes reports only on things the reporter can see, once, with a daily limit", async () => {
    const guest = await newGuest(3);
    const thread = await (await api().contactDirectory(request({ body: "Report me" }, { guest }), context(await entryId()))).json();
    const message = (await one("SELECT id FROM messages WHERE thread_id = $1", [thread.threadId])).id;
    const report = (target: object, who: { owner?: string; guest?: string }) => api().reportAbuse(request({ target, reason: "Test" }, who));

    expect((await report({ kind: "message", id: message }, { owner: otherId })).status).toBe(403);
    expect((await report({ kind: "message", id: message }, { guest: await newGuest(0) })).status).toBe(403);
    expect((await report({ kind: "message", id: message }, { guest })).status).toBe(201);
    expect((await report({ kind: "message", id: message }, { guest })).status).toBe(200);

    const sighting = (await one(
      "INSERT INTO sightings (guest_id, lat, lon, general_area, seen_at, retention_until) VALUES ($1, 25, 55, 'Test', now(), now()) RETURNING id", [guest])).id;
    const pet = await newPet(ownerId, "Elsewhere");
    await pool.query(
      `INSERT INTO match_candidates (pet_id, sighting_id, method, score, rank, action, retention_until)
       VALUES ($1, $2, 'text', 0.5, 1, 'queue', now())`, [pet, sighting]);
    expect((await report({ kind: "sighting", id: sighting }, { owner: otherId })).status).toBe(403);
    expect((await report({ kind: "sighting", id: sighting }, { owner: ownerId })).status).toBe(201);
    expect((await report({ kind: "pet", id: randomUUID() }, { owner: ownerId })).status).toBe(404);

    const busy = await newOwner();
    await pool.query(
      `INSERT INTO abuse_reports (owner_id, pet_id, reason, retention_until) SELECT $1, $2, 'x', now() FROM generate_series(1, $3)`,
      [busy, pet, REPORTS_PER_DAY]);
    expect((await report({ kind: "message", id: message }, { owner: busy })).status).toBe(403);
    expect((await report({ kind: "pet", id: await newPet(ownerId, "Elsewhere") }, { owner: busy })).status).toBe(429);
  });

  it("refuses another owner's subscription and bad push addresses", async () => {
    const body = { endpoint: `https://fcm.googleapis.com/fcm/send/${randomUUID()}`, keys: { p256dh: "p", auth: "a" } };
    expect((await api().subscribe(request(body))).status).toBe(401);
    const created = await api().subscribe(request(body, { owner: ownerId }));
    expect(created.status).toBe(201);
    const { id } = await created.json();
    expect((await api().subscribe(request(body, { owner: otherId }))).status).toBe(409);
    expect((await api().unsubscribe(request(undefined, { owner: otherId }, "DELETE"), context(id))).status).toBe(403);
    expect((await one("SELECT owner_id FROM push_subscriptions WHERE id = $1", [id])).owner_id).toBe(ownerId);
    for (const endpoint of ["http://push.example.com/a", "https://localhost/a", "https://127.0.0.1/a", "https://[::1]/a", "https://db.internal/a", "https://push.example.com/a"]) {
      expect((await api().subscribe(request({ ...body, endpoint }, { owner: ownerId }))).status, endpoint).toBe(400);
    }
    expect((await api().unsubscribe(request(undefined, { owner: ownerId }, "DELETE"), context(id))).status).toBe(200);
  });

  it("alerts only an owner who opted in with their own consent, and stops after opting out", async () => {
    const area = `Area ${randomUUID()}`;
    const neighbour = await newOwner();
    const lost = () => newPet(ownerId, area);
    const { notify } = await import("@/lib/notify");
    const alerts = async (pet: string) => (await one("SELECT COUNT(*)::int AS n FROM alerts WHERE pet_id = $1 AND owner_id = $2", [pet, neighbour])).n;
    const body = { generalArea: area, center: { lat: 1.23, lon: 4.56 } };
    const put = (consentId: string, owner?: string) => api().optInNearby(request({ ...body, consentId }, { owner }, "PUT"));

    const before = await lost();
    await notify({ kind: "nearby", petId: before });
    expect(await alerts(before)).toBe(0);

    const consentId = await consentFor(neighbour);
    expect((await put(consentId)).status).toBe(401);
    expect((await put(consentId, otherId)).status).toBe(403);
    expect((await put(await consentFor(neighbour, "relay"), neighbour)).status).toBe(403);
    expect((await api().optInNearby(request({ ...body, center: { lat: 1.23456, lon: 4 }, consentId }, { owner: neighbour }, "PUT"))).status).toBe(400);
    expect((await put(consentId, neighbour)).status).toBe(200);
    const read = (owner: string) => nearbyState(pool, auth.currentOwner, request(undefined, { owner }, "GET"));
    expect(await read(neighbour)).toEqual({ signedIn: true, home: { generalArea: area, lat: 1.23, lon: 4.56 } });
    expect((await read(otherId)).home).toBeNull();

    await api().optOutNearby(request(undefined, { owner: otherId }, "DELETE"));
    const on = await lost();
    await notify({ kind: "nearby", petId: on });
    expect(await alerts(on)).toBe(1);

    expect((await api().optOutNearby(request(undefined, { owner: neighbour }, "DELETE"))).status).toBe(200);
    expect((await put(consentId, neighbour)).status).toBe(403);
    const off = await lost();
    await notify({ kind: "nearby", petId: off });
    expect(await alerts(off)).toBe(0);
  });
});
