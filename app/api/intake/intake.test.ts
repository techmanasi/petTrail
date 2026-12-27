import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { Pool } from "pg";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthDependencies } from "./shared";
import { createRelayHandlers } from "@/app/api/relay/handlers";
import { createIntakeHandlers } from "./handlers";
import { photoPath } from "./photos";

const grant = (purpose: string) => ({ purpose, noticeVersion: "test-1", recipients: ["test"], countries: ["AE"], method: "checkbox" });
const point = { lat: 25.123456, lon: 55.123456 };

describe.skipIf(!process.env.TEST_DATABASE_URL)("intake HTTP database integration", () => {
  let pool: Pool;
  let root: string;
  let ownerId: string;
  let otherOwnerId: string;
  let guestId: string;
  let previousPhotoDir: string | undefined;
  let previousEmbedUrl: string | undefined;

  const auth: AuthDependencies = {
    currentOwner: async request => {
      const id = request.headers.get("x-test-owner");
      return id ? { id, login: "test-owner" } : null;
    },
    getOrCreateGuest: async request => ({ guest: { id: request.headers.get("x-test-guest")! }, cookie: null }),
    signUp: vi.fn(), signIn: vi.fn(), signOut: vi.fn(),
  };

  beforeAll(async () => {
    pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
    root = await mkdtemp(resolve(process.cwd(), ".intake-test-photos-"));
    previousPhotoDir = process.env.PHOTO_STORAGE_DIR;
    previousEmbedUrl = process.env.EMBED_URL;
  });

  afterAll(async () => {
    if (previousPhotoDir === undefined) delete process.env.PHOTO_STORAGE_DIR;
    else process.env.PHOTO_STORAGE_DIR = previousPhotoDir;
    if (previousEmbedUrl === undefined) delete process.env.EMBED_URL;
    else process.env.EMBED_URL = previousEmbedUrl;
    await rm(root, { recursive: true, force: true });
    await pool.end();
  });

  beforeEach(async () => {
    process.env.PHOTO_STORAGE_DIR = root;
    process.env.EMBED_URL = "http://embed.invalid";
    ownerId = (await pool.query("INSERT INTO owners (login, password_hash, retention_until) VALUES ($1, 'fixture', now()) RETURNING id", [`owner-${randomUUID()}@example.invalid`])).rows[0].id;
    otherOwnerId = (await pool.query("INSERT INTO owners (login, password_hash, retention_until) VALUES ($1, 'fixture', now()) RETURNING id", [`other-${randomUUID()}@example.invalid`])).rows[0].id;
    guestId = (await pool.query("INSERT INTO guests (cookie_token_hash, retention_until) VALUES ($1, now()) RETURNING id", [randomUUID()])).rows[0].id;
  });

  afterEach(async () => {
    await pool.query("DELETE FROM owners WHERE id = ANY($1::uuid[])", [[ownerId, otherOwnerId]]);
    await pool.query("DELETE FROM guests WHERE id = $1", [guestId]);
    await rm(root, { recursive: true, force: true });
    await mkdir(root, { recursive: true });
  });

  function dependencies(overrides: Record<string, unknown> = {}) {
    return createIntakeHandlers({
      getPool: async () => pool, auth,
      extract: async () => ({ attributes: { species: "cat", colours: ["grey"], markings: [], size: "small" }, source: "fallback" }),
      matchPhoto: async () => { throw new Error("matching unavailable"); },
      matchText: async () => { throw new Error("matching unavailable"); },
      dispatch: async () => { throw new Error("agent unavailable"); },
      notify: async () => ({ delivered: 0, skipped: 0 }),
      fetch: async () => { throw new Error("embedding unavailable"); },
      ...overrides,
    });
  }

  it("alerts opted-in neighbours after a lost report without depending on the alert", async () => {
    const tasks: Array<() => Promise<void>> = [];
    const alert = vi.fn(async () => { throw new Error("push unavailable"); });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const petId = await createPet(dependencies({ notify: alert, defer: (task: () => Promise<void>) => { tasks.push(task); } }));
    expect(alert).not.toHaveBeenCalled();
    for (const task of tasks) await task();
    expect(alert).toHaveBeenCalledWith({ kind: "nearby", petId });
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });

  it("alerts about a description-only match only when the owner asked for it", async () => {
    const tasks: Array<() => Promise<void>> = [];
    const alert = vi.fn(async (input: unknown) => (void input, { delivered: 0, skipped: 0 }));
    const matchText = async ({ sightingId, petId }: { sightingId: string; petId?: string }) => {
      await pool.query(`INSERT INTO match_candidates (pet_id, sighting_id, method, score, rank, action, retention_until)
        VALUES ($1, $2, 'text', 0.5, 1, 'queue', now() + interval '1 day') ON CONFLICT (pet_id, sighting_id) DO NOTHING`, [petId, sightingId]);
    };
    const handlers = dependencies({ matchText, notify: alert, defer: (task: () => Promise<void>) => { tasks.push(task); } });
    const report = async (petId: string) => {
      expect((await handlers.reportSighting(sightingRequest(randomUUID(), petId, undefined, { processingConsent: false }))).status).toBe(201);
      for (const task of tasks.splice(0)) await task();
    };
    const petId = await createPet(handlers);
    await report(petId);
    expect(alert.mock.calls.filter(([input]) => (input as { kind: string }).kind === "candidate")).toHaveLength(0);
    await pool.query("UPDATE pets SET alert_description_only = true WHERE id = $1", [petId]);
    await report(petId);
    expect(alert.mock.calls.filter(([input]) => (input as { kind: string }).kind === "candidate")).toHaveLength(1);
  });

  it("keeps a training copy of a sighting photo once the terms are accepted", async () => {
    const training = `${root}/training`;
    const previous = process.env.TRAINING_DIR;
    process.env.TRAINING_DIR = training;
    try {
      const handlers = dependencies();
      const petId = await createPet(handlers);
      const request = sightingRequest(randomUUID(), petId, await jpeg());
      const form = await request.formData();
      const metadata = JSON.parse(form.get("metadata") as string);
      metadata.consents[0].noticeVersion = "2";
      form.set("metadata", JSON.stringify(metadata));
      const response = await handlers.reportSighting(new Request(request.url, { method: "POST", body: form,
        headers: { "x-test-guest": guestId, "x-forwarded-for": "192.0.2.10" } }));
      expect(response.status).toBe(201);
      expect(await readdir(training)).toHaveLength(1);
    } finally {
      if (previous === undefined) delete process.env.TRAINING_DIR;
      else process.env.TRAINING_DIR = previous;
    }
  });

  it("alerts a close photo match without the AI model, and compares unnamed sightings by words too", async () => {
    const tasks: Array<() => Promise<void>> = [];
    const alert = vi.fn(async (input: unknown) => (void input, { delivered: 0, skipped: 0 }));
    const words = vi.fn(async () => {});
    let petId = "";
    const matchPhoto = async ({ sightingId }: { sightingId: string }) => {
      await pool.query(`INSERT INTO match_candidates (pet_id, sighting_id, method, score, rank, action, retention_until)
        VALUES ($1, $2, 'photo', 0.95, 1, 'push', now() + interval '1 day')`, [petId, sightingId]);
    };
    const handlers = dependencies({ notify: alert, matchPhoto, matchText: words, defer: (task: () => Promise<void>) => { tasks.push(task); },
      fetch: async () => Response.json({ embedding: Array(768).fill(0.1), model: "test" }) });
    petId = await createPet(handlers);
    tasks.splice(0);
    const request = sightingRequest(randomUUID(), petId, await jpeg());
    const form = await request.formData();
    const metadata = JSON.parse(form.get("metadata") as string);
    delete metadata.reportedPetId;
    form.set("metadata", JSON.stringify(metadata));
    const response = await handlers.reportSighting(new Request(request.url, { method: "POST", body: form,
      headers: { "x-test-guest": guestId, "x-forwarded-for": "192.0.2.10" } }));
    expect(response.status).toBe(201);
    expect(words).toHaveBeenCalled();
    for (const task of tasks) await task();
    expect(alert.mock.calls.filter(([input]) => (input as { kind: string }).kind === "candidate")).toHaveLength(1);
  });

  it("keeps the match decision and the reported pet when a listing is removed", async () => {
    const handlers = dependencies({ matchText: async () => {} });
    const petId = await createPet(handlers);
    const reportId = randomUUID();
    expect((await handlers.reportSighting(sightingRequest(reportId, petId, undefined))).status).toBe(201);
    await pool.query(`INSERT INTO match_candidates (pet_id, sighting_id, method, score, rank, action, retention_until)
      VALUES ($1, $2, 'text', 0.5, 1, 'queue', now() + interval '1 day')`, [petId, reportId]);
    await pool.query("DELETE FROM pets WHERE id = $1", [petId]);
    expect((await pool.query("SELECT 1 FROM match_candidates WHERE pet_id = $1", [petId])).rowCount).toBe(0);
    expect((await pool.query("SELECT 1 FROM removed_match_candidates WHERE pet_id = $1", [petId])).rowCount).toBe(1);
    expect((await pool.query("SELECT former_reported_pet_id FROM sightings_all WHERE id = $1", [reportId])).rows[0].former_reported_pet_id).toBe(petId);
  });

  async function createPet(handlers = dependencies()) {
    const response = await handlers.createPet(new Request("http://test/api/intake/pets", {
      method: "POST", headers: { "content-type": "application/json", "x-test-owner": ownerId },
      body: JSON.stringify({ name: "Fixture cat", description: "Small grey test cat", species: "cat", outdoorAccess: "indoor",
        lastSeen: point, lastSeenAt: new Date().toISOString(), generalArea: "Test district", ownershipQuestion: "Test mark?",
        ownershipAnswer: "Synthetic answer", consents: [grant("lost_report"), grant("model_processing")] }),
    }));
    expect(response.status).toBe(201);
    return (await response.json()).id as string;
  }

  async function jpeg() {
    return new File([await sharp({ create: { width: 32, height: 24, channels: 3, background: { r: 20, g: 40, b: 60 } } })
      .jpeg().withMetadata({ orientation: 6 }).toBuffer()], "fixture.jpg", { type: "image/jpeg" });
  }

  function sightingRequest(reportId: string, petId: string, file?: File,
    options: { processingConsent?: boolean; guestId?: string; ip?: string } = {}) {
    const form = new FormData();
    const consents = [grant("sighting_report"), ...(options.processingConsent === false ? [] : [grant("model_processing")])];
    form.set("metadata", JSON.stringify({ reportId, reportedPetId: petId, seenAt: new Date().toISOString(), location: point,
      generalArea: "Test district", description: file ? "Photo fixture" : "Text-only fixture", consents }));
    if (file) form.set("file", file);
    return new Request("http://test/api/intake/sightings", {
      method: "POST",
      headers: {
        "x-test-guest": options.guestId ?? guestId,
        "x-forwarded-for": options.ip ?? "192.0.2.10",
      },
      body: form,
    });
  }

  function limitedDependencies(limits: Record<string, string>, overrides: Record<string, unknown> = {}) {
    const previous = new Map(Object.keys(limits).map(name => [name, process.env[name]]));
    for (const [name, value] of Object.entries(limits)) process.env[name] = value;
    try {
      return dependencies(overrides);
    } finally {
      for (const [name, value] of previous) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  }

  it("accepts intake when embedding, matching and dispatch fail, strips EXIF and credits retries once", async () => {
    const handlers = dependencies();
    const petId = await createPet(handlers);
    const reportId = randomUUID();
    const first = await handlers.reportSighting(sightingRequest(reportId, petId, await jpeg()));
    expect(first.status).toBe(201);
    expect(await first.json()).toMatchObject({ sightingId: reportId, balance: { remaining: 3, reportsCredited: 1 } });
    const photoId = (await pool.query("SELECT id FROM photos WHERE sighting_id = $1", [reportId])).rows[0].id;
    const stored = await sharp(await readFile(photoPath(photoId))).metadata();
    expect(stored.format).toBe("jpeg");
    expect(stored.exif).toBeUndefined();
    expect(stored.orientation).toBeUndefined();

    const retry = await handlers.reportSighting(sightingRequest(reportId, petId));
    expect(retry.status).toBe(200);
    expect(await retry.json()).toMatchObject({ privateLink: null, balance: { remaining: 3, reportsCredited: 1 } });
    const later = await handlers.reportSighting(sightingRequest(randomUUID(), petId));
    expect(await later.json()).toMatchObject({ balance: { remaining: 5, reportsCredited: 2 } });
    expect((await pool.query("SELECT COUNT(*)::int AS count FROM report_credits WHERE guest_id = $1", [guestId])).rows[0].count).toBe(2);
  });

  it("enforces uploader access, and removing a photo hides it but keeps the file", async () => {
    const handlers = dependencies();
    const petId = await createPet(handlers);
    const reportId = randomUUID();
    await handlers.reportSighting(sightingRequest(reportId, petId, await jpeg()));
    const photoId = (await pool.query("SELECT id FROM photos WHERE sighting_id = $1", [reportId])).rows[0].id;
    const context = { params: Promise.resolve({ photoId }) };
    const denied = await handlers.readPhoto(new Request("http://test/photo", { headers: { "x-test-guest": randomUUID() } }), context);
    expect(denied.status).toBe(403);
    const allowed = await handlers.readPhoto(new Request("http://test/photo", { headers: { "x-test-guest": guestId } }), context);
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get("content-type")).toBe("image/jpeg");
    const removed = await handlers.deletePhoto(new Request("http://test/photo", { method: "DELETE", headers: { "x-test-guest": guestId } }), context);
    expect(removed.status).toBe(200);
    expect((await pool.query("SELECT 1 FROM photos WHERE id = $1", [photoId])).rowCount).toBe(0);
    expect((await pool.query("SELECT deleted_at IS NOT NULL AS removed FROM photos_all WHERE id = $1", [photoId])).rows).toEqual([{ removed: true }]);
    expect((await readFile(photoPath(photoId))).length).toBeGreaterThan(0);
  });

  it("removing a listing hides the pet and its photos and keeps the rows and files", async () => {
    const handlers = dependencies();
    const petId = await createPet(handlers);
    const form = new FormData();
    form.set("metadata", JSON.stringify({}));
    form.set("file", await jpeg());
    const added = await handlers.addPetPhoto(new Request("http://test/photo", { method: "POST", headers: { "x-test-owner": ownerId }, body: form }),
      { params: Promise.resolve({ petId }) });
    const photoId = (await added.json()).id;
    const removed = await handlers.deletePet(new Request("http://test/pet", { method: "DELETE", headers: { "x-test-owner": ownerId } }),
      { params: Promise.resolve({ petId }) });
    expect(removed.status).toBe(200);
    for (const [view, id] of [["pets", petId], ["photos", photoId]]) {
      expect((await pool.query(`SELECT 1 FROM ${view} WHERE id = $1`, [id])).rowCount).toBe(0);
      expect((await pool.query(`SELECT 1 FROM ${view}_all WHERE id = $1 AND deleted_at IS NOT NULL`, [id])).rowCount).toBe(1);
    }
    expect((await readFile(photoPath(photoId))).length).toBeGreaterThan(0);
  });

  it("stores a consented embedding returned by the embedding service", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ embedding: Array(768).fill(0.01), model: "fixture-embedder" }), {
      status: 200, headers: { "content-type": "application/json" },
    }));
    const handlers = dependencies({ fetch: fetchMock });
    const petId = await createPet(handlers);
    const form = new FormData();
    form.set("metadata", JSON.stringify({ crop: { x: 0, y: 0, w: 1, h: 1 } }));
    form.set("file", await jpeg());
    const response = await handlers.addPetPhoto(new Request("http://test/photo", { method: "POST", headers: { "x-test-owner": ownerId }, body: form }),
      { params: Promise.resolve({ petId }) });
    expect(response.status).toBe(201);
    const photoId = (await response.json()).id;
    const stored = await pool.query("SELECT model, embedding IS NOT NULL AS embedded FROM photos WHERE id = $1", [photoId]);
    expect(stored.rows[0]).toEqual({ model: "fixture-embedder", embedded: true });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("withdraws processing consent and allows a new explicit grant", async () => {
    const handlers = dependencies();
    await createPet(handlers);
    const listed = await handlers.listConsents(new Request("http://test", { headers: { "x-test-owner": ownerId } }));
    const consents = await listed.json();
    const processing = consents.find((consent: { purpose: string }) => consent.purpose === "model_processing");
    const withdrawn = await handlers.withdrawConsent(new Request("http://test", { method: "DELETE", headers: { "x-test-owner": ownerId } }),
      { params: Promise.resolve({ id: processing.id }) });
    expect(withdrawn.status).toBe(200);
    const extractionRequest = () => new Request("http://test", { method: "POST", headers: { "content-type": "application/json", "x-test-owner": ownerId }, body: JSON.stringify({ text: "Fixture text" }) });
    expect((await handlers.extract(extractionRequest())).status).toBe(403);
    const granted = await handlers.giveConsent(new Request("http://test", { method: "POST", headers: { "content-type": "application/json", "x-test-owner": ownerId }, body: JSON.stringify(grant("model_processing")) }));
    expect(granted.status).toBe(201);
    expect((await handlers.extract(extractionRequest())).status).toBe(200);
  });

  it("requires an owner and refuses a second owner for pet mutations", async () => {
    const handlers = dependencies();
    const petId = await createPet(handlers);
    const context = { params: Promise.resolve({ petId }) };
    const anonymous = await handlers.deletePet(new Request("http://test/pet", { method: "DELETE" }), context);
    expect(anonymous.status).toBe(401);
    const denied = await handlers.deletePet(new Request("http://test/pet", { method: "DELETE", headers: { "x-test-owner": otherOwnerId } }), context);
    expect(denied.status).toBe(403);
    expect((await pool.query("SELECT 1 FROM pets WHERE id = $1", [petId])).rowCount).toBe(1);
  });

  it("applies the IP limit before guest creation and model or embedding work", async () => {
    const petId = await createPet();
    const getGuest = vi.fn(async (request: Request) => ({
      guest: { id: request.headers.get("x-test-guest")! }, cookie: null,
    }));
    const extractMock = vi.fn(async () => ({ attributes: { species: "cat", colours: ["grey"], markings: [], size: "small" }, source: "fallback" }));
    const fetchMock = vi.fn(async () => { throw new Error("embedding unavailable"); });
    const handlers = limitedDependencies({ INTAKE_RATE_LIMIT_IP_MAX: "1", INTAKE_RATE_LIMIT_GUEST_MAX: "10" }, {
      auth: { ...auth, getOrCreateGuest: getGuest }, extract: extractMock, fetch: fetchMock,
    });
    const first = await handlers.reportSighting(sightingRequest(randomUUID(), petId, await jpeg()));
    expect(first.status).toBe(201);
    const blocked = await handlers.reportSighting(sightingRequest(randomUUID(), petId, await jpeg(), {
      guestId: randomUUID(), ip: "192.0.2.10",
    }));
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toMatchObject({ code: "rate_limited" });
    expect(getGuest).toHaveBeenCalledOnce();
    expect(extractMock).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("applies the guest limit across IP addresses before model or embedding work", async () => {
    const petId = await createPet();
    const extractMock = vi.fn(async () => ({ attributes: { species: "cat", colours: ["grey"], markings: [], size: "small" }, source: "fallback" }));
    const fetchMock = vi.fn(async () => { throw new Error("embedding unavailable"); });
    const handlers = limitedDependencies({ INTAKE_RATE_LIMIT_IP_MAX: "10", INTAKE_RATE_LIMIT_GUEST_MAX: "1" }, {
      extract: extractMock, fetch: fetchMock,
    });
    expect((await handlers.reportSighting(sightingRequest(randomUUID(), petId, await jpeg(), { ip: "192.0.2.20" }))).status).toBe(201);
    const blocked = await handlers.reportSighting(sightingRequest(randomUUID(), petId, await jpeg(), { ip: "192.0.2.21" }));
    expect(blocked.status).toBe(429);
    expect(extractMock).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("rate-limits extraction without making another model call", async () => {
    await createPet();
    const extractMock = vi.fn(async () => ({ attributes: { species: "cat", colours: ["grey"], markings: [], size: "small" }, source: "fallback" }));
    const handlers = limitedDependencies({ INTAKE_RATE_LIMIT_IP_MAX: "1", INTAKE_RATE_LIMIT_GUEST_MAX: "10" }, { extract: extractMock });
    const extractionRequest = () => new Request("http://test/api/intake/extract", {
      method: "POST",
      headers: { "content-type": "application/json", "x-test-owner": ownerId, "x-forwarded-for": "192.0.2.30" },
      body: JSON.stringify({ text: "Fixture text" }),
    });
    expect((await handlers.extract(extractionRequest())).status).toBe(200);
    expect((await handlers.extract(extractionRequest())).status).toBe(429);
    expect(extractMock).toHaveBeenCalledOnce();
  });

  it("keeps a no-consent sighting visible to text matching without extraction or dispatch", async () => {
    const petId = await createPet();
    const extractMock = vi.fn();
    const dispatchMock = vi.fn();
    const matchTextMock = vi.fn(async () => []);
    const handlers = dependencies({ extract: extractMock, dispatch: dispatchMock, matchText: matchTextMock });
    const reportId = randomUUID();
    const response = await handlers.reportSighting(sightingRequest(reportId, petId, undefined, { processingConsent: false }));
    expect(response.status).toBe(201);
    expect((await pool.query("SELECT 1 FROM sightings WHERE id = $1", [reportId])).rowCount).toBe(1);
    expect(matchTextMock).toHaveBeenCalledWith({ sightingId: reportId, petId });
    expect(extractMock).not.toHaveBeenCalled();
    expect(dispatchMock).not.toHaveBeenCalled();
  });

  it("does not serve a photo after its retention deadline", async () => {
    const handlers = dependencies();
    const petId = await createPet(handlers);
    const reportId = randomUUID();
    expect((await handlers.reportSighting(sightingRequest(reportId, petId, await jpeg()))).status).toBe(201);
    const photoId = (await pool.query("SELECT id FROM photos WHERE sighting_id = $1", [reportId])).rows[0].id;
    const context = { params: Promise.resolve({ photoId }) };
    const allowed = await handlers.readPhoto(new Request("http://test/photo", { headers: { "x-test-guest": guestId } }), context);
    expect(allowed.status).toBe(200);
    await pool.query("UPDATE photos SET retention_until = now() - interval '1 second' WHERE id = $1", [photoId]);
    const expired = await handlers.readPhoto(new Request("http://test/photo", { headers: { "x-test-guest": guestId } }), context);
    expect(expired.status).toBe(404);
  });
  it("keeps the owner account for as long as the pet, and hides both once either expires", async () => {
    const handlers = dependencies();
    const petId = await createPet(handlers);
    const dates = (await pool.query(
      "SELECT o.retention_until AS account, p.retention_until AS pet FROM pets p JOIN owners o ON o.id = p.owner_id WHERE p.id = $1", [petId],
    )).rows[0];
    expect(dates.account).toEqual(dates.pet);

    const uploadForm = new FormData();
    uploadForm.set("metadata", "{}");
    uploadForm.set("file", await jpeg());
    const uploaded = await handlers.addPetPhoto(new Request("http://test/photos", {
      method: "POST", headers: { "x-test-owner": ownerId }, body: uploadForm,
    }), { params: Promise.resolve({ petId }) });
    expect(uploaded.status).toBe(201);
    const { id: photoId } = await uploaded.json();
    const read = () => handlers.readPhoto(new Request("http://test/photo", { headers: { "x-test-guest": guestId } }),
      { params: Promise.resolve({ photoId }) });
    expect((await read()).status).toBe(200);

    for (const [table, id] of [["pets", petId], ["owners", ownerId]]) {
      await pool.query(`UPDATE ${table} SET retention_until = now() - interval '1 second' WHERE id = $1`, [id]);
      expect((await read()).status, table).toBe(404);
      expect((await handlers.reportSighting(sightingRequest(randomUUID(), petId))).status, table).toBe(404);
      await pool.query(`UPDATE ${table} SET retention_until = $2 WHERE id = $1`, [id, dates.pet]);
    }
  });

  it("answers a sighting without waiting for the agent run, and logs its failure", async () => {
    const petId = await createPet();
    const tasks: Array<() => Promise<void>> = [];
    const dispatchMock = vi.fn(async () => { throw new Error("agent unavailable"); });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const handlers = dependencies({ dispatch: dispatchMock, defer: (task: () => Promise<void>) => { tasks.push(task); } });
    expect((await handlers.reportSighting(sightingRequest(randomUUID(), petId))).status).toBe(201);
    expect(dispatchMock).not.toHaveBeenCalled();
    await tasks[0]();
    expect(dispatchMock).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledWith(expect.stringContaining("Agent dispatch failed"), expect.any(Error));
    log.mockRestore();
  });

  it("gives a new guest reporter a private link to the sighting page whose token opens the thread", async () => {
    const petId = await createPet();
    const response = await dependencies().reportSighting(sightingRequest(randomUUID(), petId));
    const { privateLink, threadId } = await response.json();
    expect(privateLink).toMatch(/^\/sighting\?token=/);
    const token = new URL(privateLink, "http://test").searchParams.get("token");
    const opened = await createRelayHandlers({ getPool: async () => pool }).openThread(new Request("http://test/api/relay/access", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }),
    }));
    expect(await opened.json()).toEqual({ threadId });
  });

});
