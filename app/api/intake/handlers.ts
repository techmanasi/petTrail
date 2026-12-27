import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { NextResponse } from "next/server";
import type { Pool, PoolClient } from "pg";
import type { z } from "zod";
import type { RunAgent } from "@/contracts/agent";
import type { CreditReport } from "@/contracts/balance";
import type { Extract } from "@/contracts/extract";
import { api } from "@/contracts/http";
import type { MatchPhoto, MatchText } from "@/contracts/match";
import type { Notify } from "@/contracts/notify";
import { notify } from "@/lib/notify";
import { creditReport } from "@/app/api/relay";
import { dispatch } from "@/lib/pipeline";
import { extract } from "@/lib/extract";
import { matchPhoto } from "@/lib/match/photo";
import { matchText } from "@/lib/match/text";
import { currentOwner, getOrCreateGuest, signIn, signOut, signUp } from "@/lib/auth";
import { getEmbedding, photoPath, removePhoto, sanitizePhoto } from "./photos";
import { TERMS_NOTICE_VERSION } from "@/contracts/terms";
import { acceptedTerms, keepTrainingCopy } from "./training";
import {
  afterResponse, bodyJson, bodyMultipart, dispatchSafely, expireCookie, getDefaultPool, hasProcessingConsent, hashAnswer, hashToken, HttpError, iso, json, Params,
  petFromRow, PET_RETENTION_MS, photoMultipart, reporter, requireOwner, retentionDate, run, setSessionCookie, type AuthDependencies,
  type Defer, type Reporter,
} from "./shared";
import { createAuthRateLimiter, createIntakeRateLimiter } from "./rate-limit";

type ConsentInput = z.infer<typeof api.createPet.request>["body"]["consents"];
export type IntakeDependencies = {
  getPool: () => Promise<Pool>;
  auth: AuthDependencies;
  extract: Extract;
  matchPhoto: MatchPhoto;
  matchText: MatchText;
  dispatch: RunAgent;
  notify: Notify;
  defer: Defer;
  creditReport: CreditReport;
  fetch: typeof fetch;
  now: () => Date;
};

const defaults: IntakeDependencies = {
  getPool: getDefaultPool,
  auth: { currentOwner, getOrCreateGuest, signUp, signIn, signOut },
  extract, matchPhoto, matchText, dispatch, notify, defer: afterResponse, creditReport, fetch,
  now: () => new Date(),
};

const petColumns = `id, owner_id, name, species, outdoor_access, description, attributes, last_seen_at, lat, lon,
  general_area, status, false_alert_rate, retention_until`;

async function insertConsents(transaction: PoolClient, identity: Reporter, grants: ConsentInput, retentionUntil: Date) {
  for (const grant of grants) {
    await transaction.query(
      `INSERT INTO consents (owner_id, guest_id, purpose, recipients, countries, notice_version, method, retention_until)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [identity.kind === "owner" ? identity.id : null, identity.kind === "guest" ? identity.id : null,
        grant.purpose, grant.recipients, grant.countries, grant.noticeVersion, grant.method, retentionUntil],
    );
  }
}

async function sameReporter(transaction: Pool | PoolClient, identity: Reporter, sightingId: string) {
  const result = await transaction.query(
    `SELECT s.owner_id, s.guest_id, g.owner_id AS upgraded_owner_id
     FROM sightings s LEFT JOIN guests g ON g.id = s.guest_id WHERE s.id = $1`, [sightingId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return identity.kind === "owner"
    ? row.owner_id === identity.id || row.upgraded_owner_id === identity.id
    : row.guest_id === identity.id;
}

async function assertPetOwner(pool: Pool, petId: string, ownerId: string) {
  const result = await pool.query("SELECT owner_id FROM pets WHERE id = $1", [petId]);
  if (!result.rowCount) throw new HttpError(404, "not_found", "Pet not found.");
  if (result.rows[0].owner_id !== ownerId) throw new HttpError(403, "forbidden", "You do not own this pet.");
}

async function updateAttributes(pool: Pool, parent: "pet" | "sighting", id: string, attributes: unknown) {
  await pool.query(`UPDATE ${parent === "pet" ? "pets" : "sightings"} SET attributes = $2 WHERE id = $1`, [id, JSON.stringify(attributes)]);
}

export function createIntakeHandlers(overrides: Partial<Omit<IntakeDependencies, "auth">> & { auth?: Partial<AuthDependencies> } = {}) {
  const deps: IntakeDependencies = { ...defaults, ...overrides, auth: { ...defaults.auth, ...overrides.auth } };
  const rateLimit = createIntakeRateLimiter();
  const authLimit = createAuthRateLimiter();

  const signUpHandler = async (request: Request) => run(async () => {
    authLimit.checkSignUp(request);
    const input = api.signUp.request.parse({ params: {}, query: {}, body: await bodyJson(request) });
    const result = await deps.auth.signUp(request, input.body);
    return setSessionCookie(json(api.signUp.response.parse(result.owner), 201), result.cookie);
  });

  const signInHandler = async (request: Request) => run(async () => {
    authLimit.checkSignInIp(request);
    const input = api.signIn.request.parse({ params: {}, query: {}, body: await bodyJson(request) });
    authLimit.checkLogin(input.body.login);
    const result = await deps.auth.signIn(request, input.body);
    return setSessionCookie(json(api.signIn.response.parse(result.owner)), result.cookie);
  });

  const signOutHandler = async (request: Request) => run(async () => {
    api.signOut.request.parse({ params: {}, query: {}, body: undefined });
    await requireOwner(request, deps.auth);
    await deps.auth.signOut(request);
    return expireCookie(json({ ok: true }), "pettrail_session");
  });

  const currentOwnerHandler = async (request: Request) => run(async () => {
    api.currentOwner.request.parse({ params: {}, query: {}, body: undefined });
    const owner = await deps.auth.currentOwner(request);
    return json(api.currentOwner.response.parse(owner));
  });

  const deleteAccount = async (request: Request) => run(async () => {
    api.deleteAccount.request.parse({ params: {}, query: {}, body: undefined });
    const owner = await requireOwner(request, deps.auth);
    const pool = await deps.getPool();
    // Marks the account and everything in it; photo files stay (db/migrations/005).
    await pool.query("DELETE FROM owners WHERE id = $1", [owner.id]);
    const response = json({ ok: true });
    expireCookie(response, "pettrail_session");
    return expireCookie(response, "pettrail_guest");
  });

  const createPet = async (request: Request) => run(async () => {
    const input = api.createPet.request.parse({ params: {}, query: {}, body: await bodyJson(request) });
    const owner = await requireOwner(request, deps.auth);
    const pool = await deps.getPool();
    const retentionUntil = retentionDate(deps.now(), PET_RETENTION_MS);
    const transaction = await pool.connect();
    let pet: ReturnType<typeof petFromRow>;
    try {
      await transaction.query("BEGIN");
      const result = await transaction.query(
        `INSERT INTO pets (owner_id, name, species, outdoor_access, description, last_seen_at, lat, lon, general_area,
           ownership_question, ownership_answer_hash, retention_until, share_location, alert_description_only)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING ${petColumns}`,
        [owner.id, input.body.name, input.body.species, input.body.outdoorAccess, input.body.description,
          input.body.lastSeenAt, input.body.lastSeen.lat, input.body.lastSeen.lon, input.body.generalArea,
          input.body.ownershipQuestion, hashAnswer(input.body.ownershipAnswer), retentionUntil, input.body.shareLocation ?? false,
          input.body.alertDescriptionOnly ?? false],
      );
      await insertConsents(transaction, { kind: "owner", id: owner.id, cookie: null }, input.body.consents, retentionUntil);
      // The account lasts as long as its pet, so the owner can still sign in to manage or remove it.
      await transaction.query("UPDATE owners SET retention_until = GREATEST(retention_until, $2) WHERE id = $1", [owner.id, retentionUntil]);
      await transaction.query("COMMIT");
      pet = petFromRow(result.rows[0]);
    } catch (error) {
      await transaction.query("ROLLBACK");
      throw error;
    } finally {
      transaction.release();
    }
    // Opted-in neighbours hear about a committed report; the report never waits for, or fails with, the alert.
    const petId: string = pet.id;
    deps.defer(async () => {
      try {
        await deps.notify({ kind: "nearby", petId });
      } catch (error) {
        console.error(`Nearby alert failed for pet ${petId}`, error);
      }
    });
    if (input.body.consents.some(grant => grant.purpose === "model_processing")) {
      try {
        const result = await deps.extract({ text: input.body.description });
        await updateAttributes(pool, "pet", pet.id, result.attributes);
        pet = { ...pet, attributes: result.attributes };
      } catch {
        // Extraction can be retried by the agent; a completed report remains valid without it.
      }
    }
    const prior = await pool.query("SELECT id FROM sightings WHERE status IN ('unlisted', 'pending') ORDER BY created_at, id");
    for (const sighting of prior.rows) {
      try {
        await deps.matchText({ sightingId: sighting.id, petId: pet.id });
      } catch {
        // New pets remain usable when an earlier sighting cannot be rechecked.
      }
    }
    return json(api.createPet.response.parse(pet), 201);
  });

  const deletePet = async (request: Request, context: Params<{ petId: string }>) => run(async () => {
    const input = api.deletePet.request.parse({ params: await context.params, query: {}, body: undefined });
    const owner = await requireOwner(request, deps.auth);
    const pool = await deps.getPool();
    await assertPetOwner(pool, input.params.petId, owner.id);
    await pool.query("DELETE FROM pets WHERE id = $1 AND owner_id = $2", [input.params.petId, owner.id]);
    return json({ ok: true });
  });

  const addPetPhoto = async (request: Request, context: Params<{ petId: string }>) => run(async () => {
    const input = api.addPetPhoto.request.parse({ params: await context.params, query: {}, body: await photoMultipart(request) });
    const owner = await requireOwner(request, deps.auth);
    const pool = await deps.getPool();
    await assertPetOwner(pool, input.params.petId, owner.id);
    const identity: Reporter = { kind: "owner", id: owner.id, cookie: null };
    const processingConsent = await hasProcessingConsent(pool, identity);
    const photo = await sanitizePhoto(input.body.file, randomUUID());
    if (await acceptedTerms(pool, identity)) {
      try {
        await keepTrainingCopy(photo.id, photo.bytes);
      } catch (error) {
        await removePhoto(photo.path);
        throw error;
      }
    }
    const embedding = processingConsent ? await getEmbedding(photo, input.body.metadata.crop, deps.fetch) : null;
    const { retention_until: retentionUntil, description } =
      (await pool.query("SELECT retention_until, description FROM pets WHERE id = $1", [input.params.petId])).rows[0];
    try {
      await pool.query(
        `INSERT INTO photos (id, pet_id, storage_key, crop, embedding, model, retention_until)
         VALUES ($1, $2, $3, $4, $5::vector, $6, $7)`,
        [photo.id, input.params.petId, photo.storageKey, input.body.metadata.crop ? JSON.stringify(input.body.metadata.crop) : null,
          embedding ? `[${embedding.embedding.join(",")}]` : null, embedding?.model ?? null, retentionUntil],
      );
    } catch (error) {
      await removePhoto(photo.path);
      throw error;
    }
    if (processingConsent) {
      try {
        // With the description, so a photo adds to what the words said instead of replacing it.
        const result = await deps.extract({ text: description.trim() || undefined, photoId: photo.id });
        await updateAttributes(pool, "pet", input.params.petId, result.attributes);
      } catch {
        // The uploaded photo is still useful when extraction is unavailable.
      }
    }
    const prior = await pool.query(
      `SELECT s.id, EXISTS (SELECT 1 FROM photos sp WHERE sp.sighting_id = s.id AND sp.embedding IS NOT NULL) AS has_embedding
       FROM sightings s WHERE s.status IN ('unlisted', 'pending') ORDER BY s.created_at, s.id`,
    );
    for (const sighting of prior.rows) {
      try {
        if (embedding && sighting.has_embedding) await deps.matchPhoto({ sightingId: sighting.id, petId: input.params.petId });
        else await deps.matchText({ sightingId: sighting.id, petId: input.params.petId });
      } catch {
        // Matching is asynchronous from the reporter's perspective and must not undo the upload.
      }
    }
    return json(api.addPetPhoto.response.parse({ id: photo.id }), 201);
  });

  const reportSighting = async (request: Request) => run(async () => {
    rateLimit.checkIp(request);
    const input = api.reportSighting.request.parse({ params: {}, query: {}, body: await bodyMultipart(request) });
    const identity = await reporter(request, deps.auth);
    if (identity.kind === "guest") rateLimit.checkGuest(identity.id);
    const metadata = input.body.metadata;
    const photo = input.body.file ? await sanitizePhoto(input.body.file, randomUUID()) : null;
    const processingConsent = metadata.consents.some(grant => grant.purpose === "model_processing");
    if (photo && metadata.consents.some(grant => grant.purpose === "sighting_report" && grant.noticeVersion === TERMS_NOTICE_VERSION)) {
      try {
        await keepTrainingCopy(photo.id, photo.bytes);
      } catch (error) {
        await removePhoto(photo.path);
        throw error;
      }
    }
    const embedding = photo && processingConsent ? await getEmbedding(photo, metadata.crop, deps.fetch) : null;
    const pool = await deps.getPool();
    const retentionUntil = retentionDate(deps.now());
    const token = randomBytes(32).toString("base64url");
    const transaction = await pool.connect();
    let created = false;
    let committed = false;
    let threadId: string | null = null;
    let balance: z.infer<typeof api.reportSighting.response>["balance"] = null;
    try {
      await transaction.query("BEGIN");
      let recipientId: string | null = null;
      if (metadata.reportedPetId) {
        const pet = await transaction.query(
          `SELECT pet.owner_id FROM pets pet JOIN owners o ON o.id = pet.owner_id
           WHERE pet.id = $1 AND pet.status = 'lost' AND pet.retention_until > now() AND o.retention_until > now() FOR SHARE OF pet`,
          [metadata.reportedPetId],
        );
        if (!pet.rowCount) throw new HttpError(404, "not_found", "Lost pet not found.");
        recipientId = pet.rows[0].owner_id;
      }
      const inserted = await transaction.query(
        `INSERT INTO sightings (id, guest_id, owner_id, reported_pet_id, description, lat, lon, general_area, seen_at, retention_until)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (id) DO NOTHING RETURNING id`,
        [metadata.reportId, identity.kind === "guest" ? identity.id : null, identity.kind === "owner" ? identity.id : null,
          metadata.reportedPetId ?? null, metadata.description, metadata.location.lat, metadata.location.lon,
          metadata.generalArea, metadata.seenAt, retentionUntil],
      );
      created = inserted.rowCount === 1;
      if (created) {
        await insertConsents(transaction, identity, metadata.consents, retentionUntil);
        if (photo) {
          await transaction.query(
            `INSERT INTO photos (id, sighting_id, storage_key, crop, embedding, model, retention_until)
             VALUES ($1, $2, $3, $4, $5::vector, $6, $7)`,
            [photo.id, metadata.reportId, photo.storageKey, metadata.crop ? JSON.stringify(metadata.crop) : null,
              embedding ? `[${embedding.embedding.join(",")}]` : null, embedding?.model ?? null, retentionUntil],
          );
        }
        if (recipientId) {
          const thread = await transaction.query(
            `INSERT INTO relay_threads (private_token_hash, recipient_id, guest_id, reporter_id, sighting_id, retention_until)
             VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
            [hashToken(token), recipientId, identity.kind === "guest" ? identity.id : null,
              identity.kind === "owner" ? identity.id : null, metadata.reportId, retentionUntil],
          );
          threadId = thread.rows[0].id;
        }
        if (identity.kind === "guest") balance = await deps.creditReport({ guestId: identity.id, reportId: metadata.reportId }, transaction);
      } else {
        if (!await sameReporter(transaction, identity, metadata.reportId)) {
          throw new HttpError(409, "report_conflict", "This report ID is already in use.");
        }
        const existing = await transaction.query("SELECT id FROM relay_threads WHERE sighting_id = $1", [metadata.reportId]);
        threadId = existing.rows[0]?.id ?? null;
        if (identity.kind === "guest") {
          const current = await transaction.query(
            'SELECT remaining, reports_credited AS "reportsCredited" FROM message_balances WHERE guest_id = $1', [identity.id],
          );
          balance = current.rows[0] ?? null;
        }
      }
      await transaction.query("COMMIT");
      committed = true;
    } catch (error) {
      await transaction.query("ROLLBACK");
      throw error;
    } finally {
      transaction.release();
      if (photo && (!created || !committed)) await removePhoto(photo.path);
    }
    if (created) {
      if (processingConsent) {
        try {
          const result = await deps.extract({ text: metadata.description.trim() || undefined, photoId: photo?.id });
          await updateAttributes(pool, "sighting", metadata.reportId, result.attributes);
        } catch {
          // A sighting remains accepted when its optional extraction cannot run.
        }
      }
      try {
        let hasPetEmbedding = true;
        if (metadata.reportedPetId && embedding) {
          const result = await pool.query("SELECT 1 FROM photos WHERE pet_id = $1 AND embedding IS NOT NULL LIMIT 1", [metadata.reportedPetId]);
          hasPetEmbedding = Boolean(result.rowCount);
        }
        const byPhoto = embedding && hasPetEmbedding;
        if (byPhoto) await deps.matchPhoto({ sightingId: metadata.reportId, petId: metadata.reportedPetId });
        // With no pet named, pets without a photo still need comparing by words.
        if (!byPhoto || !metadata.reportedPetId) await deps.matchText({ sightingId: metadata.reportId, petId: metadata.reportedPetId });
      } catch {
        // Matching failures never make an otherwise committed intake fail.
      }
      // Alerts are sent from here, so they do not depend on the AI model answering: a close
      // photo match, or a words-only one where the owner asked for those.
      let toAlert: string[] = [];
      try {
        const wanted = await pool.query(
          `SELECT c.id FROM match_candidates c JOIN pets p ON p.id = c.pet_id
           WHERE c.sighting_id = $1 AND c.decision = 'pending'
             AND ((c.method = 'photo' AND c.action = 'push') OR (c.method = 'text' AND p.alert_description_only))`,
          [metadata.reportId],
        );
        toAlert = wanted.rows.map(row => row.id);
      } catch (error) {
        console.error(`Alerts failed for sighting ${metadata.reportId}`, error);
      }
      if (toAlert.length || processingConsent) {
        deps.defer(async () => {
          // In this order, so the agent finds the alert already recorded and does not send it twice.
          for (const candidateId of toAlert) {
            try {
              await deps.notify({ kind: "candidate", candidateId });
            } catch (error) {
              console.error(`Alert failed for sighting ${metadata.reportId}`, error);
            }
          }
          if (processingConsent) await dispatchSafely(deps.dispatch, { kind: "sighting", sightingId: metadata.reportId });
        });
      }
    }
    const response = api.reportSighting.response.parse({
      sightingId: metadata.reportId, threadId,
      privateLink: created && identity.kind === "guest" && threadId ? `/sighting?token=${encodeURIComponent(token)}` : null,
      balance,
    });
    return setSessionCookie(json(response, created ? 201 : 200), identity.cookie);
  });

  const deleteSighting = async (request: Request, context: Params<{ sightingId: string }>) => run(async () => {
    const input = api.deleteSighting.request.parse({ params: await context.params, query: {}, body: undefined });
    const identity = await reporter(request, deps.auth);
    const pool = await deps.getPool();
    const existing = await sameReporter(pool, identity, input.params.sightingId);
    if (existing === null) throw new HttpError(404, "not_found", "Sighting not found.");
    if (!existing) throw new HttpError(403, "forbidden", "You did not report this sighting.");
    await pool.query("DELETE FROM sightings WHERE id = $1", [input.params.sightingId]);
    return setSessionCookie(json({ ok: true }), identity.cookie);
  });

  const deletePhoto = async (request: Request, context: Params<{ photoId: string }>) => run(async () => {
    const input = api.deletePhoto.request.parse({ params: await context.params, query: {}, body: undefined });
    const identity = await reporter(request, deps.auth);
    const pool = await deps.getPool();
    const existing = await pool.query(
      `SELECT p.id, pet.owner_id AS pet_owner_id, s.owner_id, s.guest_id, g.owner_id AS upgraded_owner_id
       FROM photos p LEFT JOIN pets pet ON pet.id = p.pet_id LEFT JOIN sightings s ON s.id = p.sighting_id
       LEFT JOIN guests g ON g.id = s.guest_id WHERE p.id = $1`, [input.params.photoId],
    );
    const row = existing.rows[0];
    if (!row) throw new HttpError(404, "not_found", "Photo not found.");
    const allowed = identity.kind === "owner"
      ? row.pet_owner_id === identity.id || row.owner_id === identity.id || row.upgraded_owner_id === identity.id
      : row.guest_id === identity.id;
    if (!allowed) throw new HttpError(403, "forbidden", "You did not upload this photo.");
    await pool.query("DELETE FROM photos WHERE id = $1", [input.params.photoId]);
    return setSessionCookie(json({ ok: true }), identity.cookie);
  });

  const readPhoto = async (request: Request, context: Params<{ photoId: string }>) => run(async () => {
    const input = api.readPhoto.request.parse({ params: await context.params, query: {}, body: undefined });
    const pool = await deps.getPool();
    const existing = await pool.query(
      `SELECT p.id, pet.owner_id AS pet_owner_id, pet.status AS pet_status
       FROM photos p LEFT JOIN pets pet ON pet.id = p.pet_id LEFT JOIN owners o ON o.id = pet.owner_id
       WHERE p.id = $1 AND p.retention_until > now()
         AND (p.pet_id IS NULL OR (pet.retention_until > now() AND o.retention_until > now()))`, [input.params.photoId],
    );
    const row = existing.rows[0];
    if (!row) throw new HttpError(404, "not_found", "Photo not found.");
    let identity: Reporter | null = null;
    if (!(row.pet_owner_id && row.pet_status === "lost")) {
      identity = await reporter(request, deps.auth);
      const access = await pool.query(
        `SELECT 1 FROM photos p
         LEFT JOIN pets pet ON pet.id = p.pet_id
         LEFT JOIN sightings s ON s.id = p.sighting_id
         LEFT JOIN guests g ON g.id = s.guest_id
         WHERE p.id = $1 AND p.retention_until > now() AND
           (pet.owner_id = $2 OR s.owner_id = $2 OR s.guest_id = $2 OR g.owner_id = $2 OR EXISTS (
           SELECT 1 FROM match_candidates mc JOIN pets possible ON possible.id = mc.pet_id
           WHERE mc.sighting_id = p.sighting_id AND possible.owner_id = $2))`, [input.params.photoId, identity.id],
      );
      if (!access.rowCount) throw new HttpError(403, "forbidden", "You cannot view this photo.");
    }
    let bytes: Buffer;
    try {
      bytes = await readFile(photoPath(input.params.photoId));
    } catch {
      throw new HttpError(404, "not_found", "Photo file not found.");
    }
    const response = new NextResponse(new Uint8Array(bytes), { headers: { "content-type": "image/jpeg", "cache-control": "private, no-store" } });
    return setSessionCookie(response, identity?.cookie ?? null);
  });

  const extractHandler = async (request: Request) => run(async () => {
    rateLimit.checkIp(request);
    const input = api.extract.request.parse({ params: {}, query: {}, body: await bodyJson(request) });
    const identity = await reporter(request, deps.auth);
    if (identity.kind === "guest") rateLimit.checkGuest(identity.id);
    const pool = await deps.getPool();
    if (!await hasProcessingConsent(pool, identity)) throw new HttpError(403, "consent_required", "Consent for model processing is required.");
    if (input.body.photoId) {
      const access = await pool.query(
        `SELECT 1 FROM photos p LEFT JOIN pets pet ON pet.id = p.pet_id
         LEFT JOIN sightings s ON s.id = p.sighting_id LEFT JOIN guests g ON g.id = s.guest_id
         WHERE p.id = $1 AND p.retention_until > now() AND
           (pet.owner_id = $2 OR s.owner_id = $2 OR s.guest_id = $2 OR g.owner_id = $2)`,
        [input.body.photoId, identity.id],
      );
      if (!access.rowCount) throw new HttpError(403, "forbidden", "You did not upload this photo.");
    }
    const result = await deps.extract(input.body);
    return setSessionCookie(json(api.extract.response.parse(result)), identity.cookie);
  });

  const listConsents = async (request: Request) => run(async () => {
    api.listConsents.request.parse({ params: {}, query: {}, body: undefined });
    const identity = await reporter(request, deps.auth);
    const pool = await deps.getPool();
    const result = await pool.query(
      `SELECT c.id, c.purpose, c.withdrawn_at AS "withdrawnAt" FROM consents c
       LEFT JOIN guests g ON g.id = c.guest_id
       WHERE c.owner_id = $1 OR c.guest_id = $1 OR g.owner_id = $1 ORDER BY c.granted_at, c.id`, [identity.id],
    );
    const grants = result.rows.map(row => ({ ...row, withdrawnAt: row.withdrawnAt ? iso(row.withdrawnAt) : null }));
    return setSessionCookie(json(api.listConsents.response.parse(grants)), identity.cookie);
  });

  const giveConsent = async (request: Request) => run(async () => {
    const input = api.giveConsent.request.parse({ params: {}, query: {}, body: await bodyJson(request) });
    const identity = await reporter(request, deps.auth);
    const pool = await deps.getPool();
    const result = await pool.query(
      `INSERT INTO consents (owner_id, guest_id, purpose, recipients, countries, notice_version, method, retention_until)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [identity.kind === "owner" ? identity.id : null, identity.kind === "guest" ? identity.id : null,
        input.body.purpose, input.body.recipients, input.body.countries, input.body.noticeVersion, input.body.method, retentionDate(deps.now(), PET_RETENTION_MS)],
    );
    return setSessionCookie(json({ id: result.rows[0].id }, 201), identity.cookie);
  });

  const withdrawConsent = async (request: Request, context: Params<{ id: string }>) => run(async () => {
    const input = api.withdrawConsent.request.parse({ params: await context.params, query: {}, body: undefined });
    const identity = await reporter(request, deps.auth);
    const pool = await deps.getPool();
    const existing = await pool.query(
      `SELECT c.id, c.owner_id, c.guest_id, g.owner_id AS upgraded_owner_id FROM consents c
       LEFT JOIN guests g ON g.id = c.guest_id WHERE c.id = $1`, [input.params.id],
    );
    const row = existing.rows[0];
    if (!row) throw new HttpError(404, "not_found", "Consent not found.");
    const allowed = row.owner_id === identity.id || row.guest_id === identity.id || row.upgraded_owner_id === identity.id;
    if (!allowed) throw new HttpError(403, "forbidden", "This consent belongs to another reporter.");
    await pool.query("UPDATE consents SET withdrawn_at = COALESCE(withdrawn_at, now()) WHERE id = $1", [input.params.id]);
    return setSessionCookie(json({ ok: true }), identity.cookie);
  });

  return {
    signUp: signUpHandler, signIn: signInHandler, signOut: signOutHandler, currentOwner: currentOwnerHandler,
    deleteAccount, createPet, deletePet, addPetPhoto, reportSighting, deleteSighting, deletePhoto, readPhoto,
    extract: extractHandler, listConsents, giveConsent, withdrawConsent,
  };
}
