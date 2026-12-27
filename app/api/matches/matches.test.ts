import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as publicProjection from "@/contracts/public-pet";
import { createMatchesHandlers } from "./handlers";
import { hashAnswer } from "../intake/shared";

const original = { lat: 25.1001, lon: 55.1001 };
const exact = { lat: 25.987654, lon: 55.987654 };

describe.skipIf(!process.env.TEST_DATABASE_URL)("matches HTTP database integration", () => {
  let pool: Pool;
  let ownerId: string;
  let secondOwnerId: string;
  let guestId: string;
  let petId: string;
  let sightingId: string;
  let candidateId: string;
  const dispatch = vi.fn(async () => ({ runId: randomUUID(), steps: [], drafts: null }));
  const auth = { currentOwner: async (request: Request) => {
    const id = request.headers.get("x-test-owner");
    return id ? { id, login: "test-owner" } : null;
  } };

  beforeAll(() => { pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL }); });
  afterAll(async () => { await pool.end(); });
  beforeEach(async () => {
    dispatch.mockClear();
    ownerId = (await pool.query("INSERT INTO owners (login, password_hash, retention_until) VALUES ($1, 'fixture', now() + interval '1 day') RETURNING id", [`owner-${randomUUID()}@example.invalid`])).rows[0].id;
    secondOwnerId = (await pool.query("INSERT INTO owners (login, password_hash, retention_until) VALUES ($1, 'fixture', now() + interval '1 day') RETURNING id", [`second-${randomUUID()}@example.invalid`])).rows[0].id;
    guestId = (await pool.query("INSERT INTO guests (cookie_token_hash, retention_until) VALUES ($1, now()) RETURNING id", [randomUUID()])).rows[0].id;
    petId = (await pool.query(
      `INSERT INTO pets (owner_id, name, species, outdoor_access, description, attributes, last_seen_at, lat, lon,
         general_area, ownership_question, ownership_answer_hash, retention_until)
       VALUES ($1, 'Fixture pet', 'cat', 'indoor', 'Private description', $2, now(), $3, $4, 'Test area', 'Test question?', $5, now() + interval '1 day')
       RETURNING id`, [ownerId, JSON.stringify({ species: "cat", colours: ["grey"], markings: [], size: "small" }), original.lat, original.lon, hashAnswer("correct test answer")],
    )).rows[0].id;
    sightingId = (await pool.query(
      `INSERT INTO sightings (guest_id, description, lat, lon, general_area, seen_at, status, retention_until)
       VALUES ($1, 'Possible fixture', $2, $3, 'Test area', now(), 'pending', now()) RETURNING id`, [guestId, exact.lat, exact.lon],
    )).rows[0].id;
    candidateId = (await pool.query(
      `INSERT INTO match_candidates (pet_id, sighting_id, method, score, rank, action, decision, retention_until)
       VALUES ($1, $2, 'text', 0.75, 1, 'queue', 'pending', now()) RETURNING id`, [petId, sightingId],
    )).rows[0].id;
  });
  afterEach(async () => {
    await pool.query("DELETE FROM owners WHERE id = ANY($1::uuid[])", [[ownerId, secondOwnerId]]);
    await pool.query("DELETE FROM guests WHERE id = $1", [guestId]);
  });

  function handlers() {
    return createMatchesHandlers({ getPool: async () => pool, auth, dispatch, searchRadius: () => 320.6, now: () => new Date() });
  }
  const context = () => ({ params: Promise.resolve({ candidateId }) });
  const ownerRequest = (path = "http://test", method = "GET", body?: unknown) => new Request(path, {
    method, headers: { "x-test-owner": ownerId, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  async function grantProcessingConsent(withdrawn = false) {
    await pool.query(
      `INSERT INTO consents (owner_id, purpose, recipients, countries, notice_version, method, withdrawn_at, retention_until)
       VALUES ($1, 'model_processing', ARRAY['test'], ARRAY['AE'], 'test-1', 'checkbox', $2, now() + interval '1 day')`,
      [ownerId, withdrawn ? new Date() : null],
    );
  }

  it("rounds pending points, refuses a wrong answer and moves only the derived zone on confirmation", async () => {
    const apiHandlers = handlers();
    const pending = await apiHandlers.review(ownerRequest(), context());
    expect(pending.status).toBe(200);
    expect((await pending.json()).sighting.location).toEqual({ lat: 25.99, lon: 55.99 });
    const before = await apiHandlers.ownerHq(ownerRequest(), { params: Promise.resolve({ petId }) });
    expect((await before.json()).center).toEqual(original);

    const wrong = await apiHandlers.confirm(ownerRequest("http://test", "POST", { answer: "wrong" }), context());
    expect(wrong.status).toBe(403);
    expect(dispatch).not.toHaveBeenCalled();
    await grantProcessingConsent();
    const confirmed = await apiHandlers.confirm(ownerRequest("http://test", "POST", { answer: "correct test answer" }), context());
    expect(confirmed.status).toBe(200);
    expect((await confirmed.json()).sighting.location).toEqual(exact);
    expect(dispatch).toHaveBeenCalledWith({ kind: "confirmation", sightingId, petId, candidateId });
    const pet = await pool.query("SELECT lat, lon FROM pets WHERE id = $1", [petId]);
    expect({ lat: Number(pet.rows[0].lat), lon: Number(pet.rows[0].lon) }).toEqual(original);
    const after = await apiHandlers.ownerHq(ownerRequest(), { params: Promise.resolve({ petId }) });
    expect(await after.json()).toMatchObject({ center: exact, radiusMetres: 321 });
    const repeated = await apiHandlers.confirm(ownerRequest("http://test", "POST", { answer: "correct test answer" }), context());
    expect(repeated.status).toBe(409);
  });

  it("keeps a \"Not sure\" match open and records why", async () => {
    const apiHandlers = handlers();
    const answer = (body: unknown) => apiHandlers.unsure(ownerRequest("http://test", "POST", body), context());
    expect((await answer({ reason: "other" })).status).toBe(400);
    expect((await answer({ reason: "image" })).status).toBe(200);
    const review = await (await apiHandlers.review(ownerRequest(), context())).json();
    expect(review).toMatchObject({ unsureReason: "Image not clear", sighting: { decision: "pending" } });
    expect((await answer({ reason: "other", note: "Tail is hidden" })).status).toBe(200);
    expect((await (await apiHandlers.review(ownerRequest(), context())).json()).unsureReason).toBe("Tail is hidden");
    await apiHandlers.reject(ownerRequest("http://test", "POST"), context());
    expect((await answer({ reason: "image" })).status).toBe(409);
  });

  it("shows the exact location only after the owner chooses to share it", async () => {
    const apiHandlers = handlers();
    const petContext = () => ({ params: Promise.resolve({ petId }) });
    const announced = async () => (await apiHandlers.publicPet(new Request("http://test"), petContext())).json();
    expect(await announced()).not.toHaveProperty("exactLocation");
    const put = (shareLocation: boolean) => apiHandlers.setShareLocation(ownerRequest("http://test", "PUT", { shareLocation }), petContext());
    expect((await put(true)).status).toBe(200);
    expect((await announced()).exactLocation).toEqual(original);
    expect((await put(false)).status).toBe(200);
    expect(await announced()).not.toHaveProperty("exactLocation");
  });

  it("lets the owner turn description-only alerts on and off", async () => {
    const apiHandlers = handlers();
    const petContext = () => ({ params: Promise.resolve({ petId }) });
    const chosen = async () => (await (await apiHandlers.ownerHq(ownerRequest(), petContext())).json()).alertDescriptionOnly;
    expect(await chosen()).toBe(false);
    const put = (alertDescriptionOnly: boolean) => apiHandlers.setDescriptionAlerts(ownerRequest("http://test", "PUT", { alertDescriptionOnly }), petContext());
    expect((await put(true)).status).toBe(200);
    expect(await chosen()).toBe(true);
    expect((await put(false)).status).toBe(200);
    expect(await chosen()).toBe(false);
  });

  it("lists pets lost or sighted near a point, without coordinates, and drops rejected sightings", async () => {
    const apiHandlers = handlers();
    const near = async (center: { lat: number; lon: number }) => (await (await apiHandlers.nearMe(new Request("http://test", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ center }),
    }))).json()) as { pet: { id: string }; lostNear: boolean; sightings: unknown[] }[];
    const at = (await pool.query("SELECT lat, lon FROM sightings WHERE id = (SELECT sighting_id FROM match_candidates WHERE pet_id = $1 LIMIT 1)", [petId])).rows[0];
    await pool.query("UPDATE sightings SET reported_pet_id = $1, seen_at = now(), retention_until = now() + interval '1 day' WHERE id = (SELECT sighting_id FROM match_candidates WHERE pet_id = $1 LIMIT 1)", [petId]);
    const here = { lat: Number(at.lat), lon: Number(at.lon) };
    const found = (await near(here)).find(item => item.pet.id === petId)!;
    expect(found.sightings).toHaveLength(1);
    expect(JSON.stringify(found.sightings)).not.toMatch(/lat|lon|description/);
    // The reporter's own words stay private until the owner confirms the sighting.
    expect(found.sightings[0]).toMatchObject({ confirmed: false, generalArea: null });
    expect((await near({ lat: -40, lon: 170 })).some(item => item.pet.id === petId)).toBe(false);
    await apiHandlers.reject(ownerRequest("http://test", "POST"), context());
    expect((await near(here)).find(item => item.pet.id === petId)?.sightings ?? []).toHaveLength(0);
  });

  it("rejects without moving the zone and marks a pet reunited without extending retention twice", async () => {
    const apiHandlers = handlers();
    const rejected = await apiHandlers.reject(ownerRequest("http://test", "POST"), context());
    expect(rejected.status).toBe(200);
    const review = await apiHandlers.review(ownerRequest(), context());
    expect((await review.json()).sighting).toMatchObject({ decision: "rejected", location: { lat: 25.99, lon: 55.99 } });
    expect(dispatch).not.toHaveBeenCalled();
    const found = await apiHandlers.markFound(ownerRequest("http://test", "POST"), { params: Promise.resolve({ petId }) });
    expect(found.status).toBe(200);
    const first = await pool.query("SELECT status, retention_until FROM pets WHERE id = $1", [petId]);
    expect(first.rows[0].status).toBe("reunited");
    await apiHandlers.markFound(ownerRequest("http://test", "POST"), { params: Promise.resolve({ petId }) });
    const second = await pool.query("SELECT retention_until FROM pets WHERE id = $1", [petId]);
    expect(second.rows[0].retention_until).toEqual(first.rows[0].retention_until);
    const shared = await apiHandlers.publicPet(new Request("http://test"), { params: Promise.resolve({ petId }) });
    expect(shared.status).toBe(404);
  });

  it.each(["pets", "owners"] as const)("stops sharing a pet once its %s row is past retention", async table => {
    const share = () => handlers().publicPet(new Request("http://test"), { params: Promise.resolve({ petId }) });
    expect((await share()).status).toBe(200);
    await pool.query(`UPDATE ${table} SET retention_until = now() - interval '1 second' WHERE id = $1`,
      [table === "pets" ? petId : ownerId]);
    expect((await share()).status).toBe(404);
  });

  it("refuses a second owner across candidate and pet operations", async () => {
    const apiHandlers = handlers();
    const request = new Request("http://test", { headers: { "x-test-owner": secondOwnerId }, method: "POST" });
    expect((await apiHandlers.review(request, context())).status).toBe(403);
    expect((await apiHandlers.reject(request, context())).status).toBe(403);
    expect((await apiHandlers.ownerHq(request, { params: Promise.resolve({ petId }) })).status).toBe(403);
    const patch = new Request("http://test", { method: "PATCH", headers: { "x-test-owner": secondOwnerId, "content-type": "application/json" }, body: JSON.stringify({ falseAlertRate: 0.2 }) });
    expect((await apiHandlers.editThreshold(patch, { params: Promise.resolve({ petId }) })).status).toBe(403);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("confirms and retains the sighting without dispatch when processing consent was never granted", async () => {
    const apiHandlers = handlers();
    const confirmed = await apiHandlers.confirm(ownerRequest("http://test", "POST", { answer: "correct test answer" }), context());
    expect(confirmed.status).toBe(200);
    expect((await confirmed.json()).sighting).toMatchObject({ decision: "confirmed", location: exact });
    expect(dispatch).not.toHaveBeenCalled();
    expect((await pool.query("SELECT status FROM sightings WHERE id = $1", [sightingId])).rows[0].status).toBe("confirmed");
    expect((await pool.query("SELECT decision FROM match_candidates WHERE id = $1", [candidateId])).rows[0].decision).toBe("confirmed");
  });

  it("does not dispatch a confirmation after processing consent is withdrawn", async () => {
    await grantProcessingConsent(true);
    const apiHandlers = handlers();
    const confirmed = await apiHandlers.confirm(ownerRequest("http://test", "POST", { answer: "correct test answer" }), context());
    expect(confirmed.status).toBe(200);
    expect(dispatch).not.toHaveBeenCalled();
    expect((await pool.query("SELECT status FROM sightings WHERE id = $1", [sightingId])).rows[0].status).toBe("confirmed");
  });
  it("responds to a confirmation without waiting for the agent run, and logs its failure", async () => {
    await grantProcessingConsent();
    const tasks: Array<() => Promise<void>> = [];
    const failing = vi.fn(async () => { throw new Error("agent unavailable"); });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const apiHandlers = createMatchesHandlers({ getPool: async () => pool, auth, dispatch: failing, defer: task => { tasks.push(task); } });
    const confirmed = await apiHandlers.confirm(ownerRequest("http://test", "POST", { answer: "correct test answer" }), context());
    expect(confirmed.status).toBe(200);
    expect(failing).not.toHaveBeenCalled();
    await tasks[0]();
    expect(failing).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledWith(expect.stringContaining("Agent dispatch failed"), expect.any(Error));
    log.mockRestore();
  });

  it("hands the pet description to the public projection", async () => {
    await pool.query("UPDATE pets SET description = 'Small cat with a blue collar' WHERE id = $1", [petId]);
    const project = vi.spyOn(publicProjection, "projectPublicPet");
    const response = await handlers().publicPet(new Request("http://test"), { params: Promise.resolve({ petId }) });
    expect(response.status).toBe(200);
    expect(project.mock.calls[0][0]).toMatchObject({ description: "Small cat with a blue collar" });
    project.mockRestore();
  });

});
