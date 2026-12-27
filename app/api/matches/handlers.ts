import type { Pool, PoolClient } from "pg";
import type { z } from "zod";
import type { RunAgent } from "@/contracts/agent";
import { api } from "@/contracts/http";
import { projectPublicPet } from "@/contracts/public-pet";
import { MAX_GENERAL_AREA, publicTextProblem } from "@/contracts/public-text";
import { isNearby } from "@/lib/notify";
import { UNSURE_REASONS } from "@/contracts/unsure";
import type { SearchRadius } from "@/contracts/zone";
import { searchRadius } from "@/lib/zone";
import { dispatch } from "@/lib/pipeline";
import { currentOwner } from "@/lib/auth";
import {
  afterResponse, bodyJson, dispatchSafely, getDefaultPool, hasProcessingConsent, HttpError, iso, json, Params, petFromRow, requireOwner, rounded, run, verifyAnswer,
  type AuthDependencies, type Defer,
} from "../intake/shared";

type MatchesDependencies = {
  getPool: () => Promise<Pool>;
  auth: Pick<AuthDependencies, "currentOwner">;
  searchRadius: SearchRadius;
  dispatch: RunAgent;
  defer: Defer;
  now: () => Date;
};
type Review = z.infer<typeof api.review.response>;
const defaults: MatchesDependencies = {
  getPool: getDefaultPool, auth: { currentOwner }, searchRadius, dispatch, defer: afterResponse, now: () => new Date(),
};
const petColumns = `id, owner_id, name, species, outdoor_access, description, attributes, last_seen_at, lat, lon,
  general_area, status, false_alert_rate, retention_until`;
const reviewColumns = `mc.id, mc.pet_id, mc.sighting_id, mc.score, mc.rank, mc.method, mc.decision, mc.unsure_reason,
  s.description, s.general_area, s.seen_at, s.lat, s.lon, pet.owner_id, pet.name AS pet_name, pet.species AS pet_species,
  pet.description AS pet_description, pet.general_area AS pet_general_area, pet.ownership_question, pet.ownership_answer_hash,
  ARRAY(SELECT id FROM photos sp WHERE sp.sighting_id = s.id ORDER BY sp.id) AS sighting_photo_ids,
  ARRAY(SELECT id FROM photos pp WHERE pp.pet_id = pet.id ORDER BY pp.id) AS pet_photo_ids`;

function projectReview(row: Record<string, unknown>): Omit<Review, "pet" | "ownershipQuestion"> {
  const decision = row.decision as "pending" | "confirmed" | "rejected";
  const lat = Number(row.lat);
  const lon = Number(row.lon);
  return {
    id: String(row.id), petId: String(row.pet_id), score: Number(row.score), method: row.method as "text" | "photo",
    rank: Number(row.rank), ...(row.unsure_reason ? { unsureReason: String(row.unsure_reason) } : {}), sighting: {
      id: String(row.sighting_id), description: String(row.description), generalArea: String(row.general_area),
      seenAt: iso(row.seen_at as Date), photoIds: (row.sighting_photo_ids as string[]).map(String), decision,
      location: decision === "confirmed" ? { lat, lon } : { lat: rounded(lat), lon: rounded(lon) },
    },
  };
}

async function loadReview(pool: Pool | PoolClient, candidateId: string, lock = false) {
  const result = await pool.query(
    `SELECT ${reviewColumns} FROM match_candidates mc JOIN sightings s ON s.id = mc.sighting_id
     JOIN pets pet ON pet.id = mc.pet_id WHERE mc.id = $1${lock ? " FOR UPDATE OF mc, s, pet" : ""}`, [candidateId],
  );
  return result.rows[0] ?? null;
}

function assertCandidateOwner(row: Record<string, unknown> | null, ownerId: string) {
  if (!row) throw new HttpError(404, "not_found", "Possible match not found.");
  if (row.owner_id !== ownerId) throw new HttpError(403, "forbidden", "You do not own this pet.");
}

export function createMatchesHandlers(overrides: Partial<Omit<MatchesDependencies, "auth">> & { auth?: Pick<AuthDependencies, "currentOwner"> } = {}) {
  const deps: MatchesDependencies = { ...defaults, ...overrides, auth: overrides.auth ?? defaults.auth };

  const listPets = async (request: Request) => run(async () => {
    api.listPets.request.parse({ params: {}, query: {}, body: undefined });
    const owner = await requireOwner(request, deps.auth);
    const pool = await deps.getPool();
    const result = await pool.query(`SELECT ${petColumns} FROM pets WHERE owner_id = $1 ORDER BY id`, [owner.id]);
    return json(api.listPets.response.parse(result.rows.map(petFromRow)));
  });

  const ownerHq = async (request: Request, context: Params<{ petId: string }>) => run(async () => {
    const input = api.ownerHq.request.parse({ params: await context.params, query: {}, body: undefined });
    const owner = await requireOwner(request, deps.auth);
    const pool = await deps.getPool();
    const result = await pool.query(`SELECT ${petColumns} FROM pets WHERE id = $1`, [input.params.petId]);
    const row = result.rows[0];
    if (!row) throw new HttpError(404, "not_found", "Pet not found.");
    if (row.owner_id !== owner.id) throw new HttpError(403, "forbidden", "You do not own this pet.");
    const pet = petFromRow(row);
    const candidates = await pool.query(
      `SELECT ${reviewColumns} FROM match_candidates mc JOIN sightings s ON s.id = mc.sighting_id
       JOIN pets pet ON pet.id = mc.pet_id WHERE mc.pet_id = $1 ORDER BY mc.rank, mc.score DESC, mc.id`, [pet.id],
    );
    const trail = await pool.query(
      `SELECT s.lat, s.lon, mc.decided_at FROM match_candidates mc JOIN sightings s ON s.id = mc.sighting_id
       WHERE mc.pet_id = $1 AND mc.decision = 'confirmed' ORDER BY s.seen_at, s.id`, [pet.id],
    );
    const latestConfirmation = await pool.query(
      `SELECT s.lat, s.lon, mc.decided_at FROM match_candidates mc JOIN sightings s ON s.id = mc.sighting_id
       WHERE mc.pet_id = $1 AND mc.decision = 'confirmed' ORDER BY mc.decided_at DESC, mc.id DESC LIMIT 1`, [pet.id],
    );
    const steps = await pool.query(
      `SELECT st.id, st.run_id AS "runId", st.sequence, st.created_at AS "createdAt", st.tool, st.summary
       FROM agent_steps st JOIN agent_runs ar ON ar.id = st.run_id
       JOIN sightings s ON s.id = ar.sighting_id WHERE ar.pet_id = $1
       ORDER BY st.created_at, st.run_id, st.sequence`, [pet.id],
    );
    const latest = await pool.query(
      // The agent stores the drafts object itself as the run's output (lib/agent/store.ts).
      `SELECT ar.output FROM agent_runs ar JOIN sightings s ON s.id = ar.sighting_id
       WHERE ar.pet_id = $1 AND jsonb_typeof(ar.output -> 'searchPlan') = 'string'
       ORDER BY ar.created_at DESC, ar.id DESC LIMIT 1`, [pet.id],
    );
    const anchor = latestConfirmation.rows[0];
    const center = anchor ? { lat: Number(anchor.lat), lon: Number(anchor.lon) } : pet.lastSeen;
    const anchorTime = anchor ? iso(anchor.decided_at) : pet.lastSeenAt;
    let radiusMetres: number | null = null;
    try {
      const radius = deps.searchRadius({ species: pet.species, outdoorAccess: pet.outdoorAccess,
        elapsedHours: Math.max(0, (deps.now().getTime() - new Date(anchorTime).getTime()) / 3_600_000) });
      radiusMetres = radius === null ? null : Math.round(radius);
    } catch {
      // HQ remains usable without the optional radius calculator.
    }
    return json(api.ownerHq.response.parse({
      pet, candidates: candidates.rows.map(projectReview), radiusMetres, center,
      confirmedTrail: trail.rows.map(point => ({ lat: Number(point.lat), lon: Number(point.lon) })),
      steps: steps.rows.map(step => ({ ...step, createdAt: iso(step.createdAt) })),
      latestDrafts: latest.rows[0]?.output ?? null,
      ...await ownerChoices(pool, input.params.petId),
    }));
  });

  const ownerChoices = async (pool: Awaited<ReturnType<typeof deps.getPool>>, petId: string) => {
    const row = (await pool.query("SELECT share_location, alert_description_only FROM pets WHERE id = $1", [petId])).rows[0];
    return { shareLocation: Boolean(row?.share_location), alertDescriptionOnly: Boolean(row?.alert_description_only) };
  };

  const publicPet = async (_request: Request, context: Params<{ petId: string }>) => run(async () => {
    const input = api.publicPet.request.parse({ params: await context.params, query: {}, body: undefined });
    const pool = await deps.getPool();
    const result = await pool.query(
      `SELECT id, name, species, description, general_area AS "generalArea", attributes, approved_flyer_text, share_location, lat, lon,
         ARRAY(SELECT id FROM photos WHERE pet_id = pets.id AND retention_until > now() ORDER BY id) AS photos
       FROM pets WHERE id = $1 AND status = 'lost' AND retention_until > now()
         AND EXISTS (SELECT 1 FROM owners o WHERE o.id = pets.owner_id AND o.retention_until > now())`, [input.params.petId],
    );
    const pet = result.rows[0];
    if (!pet) throw new HttpError(404, "not_found", "Lost pet not found.");
    return json(api.publicPet.response.parse(projectPublicPet(
      { ...pet, exactLocation: pet.share_location ? { lat: Number(pet.lat), lon: Number(pet.lon) } : undefined },
      pet.photos, pet.approved_flyer_text)));
  });

  const nearMe = async (request: Request) => run(async () => {
    const { body } = api.nearMe.request.parse({ params: {}, query: {}, body: await bodyJson(request) });
    // Both ends are rounded to about 1 km, so repeated searches cannot locate a
    // point an owner chose not to show.
    const round = (value: unknown) => Number(Number(value).toFixed(2));
    const here = { roundedLat: round(body.center.lat), roundedLon: round(body.center.lon), generalArea: body.generalArea ?? "" };
    const close = (row: { lat: unknown; lon: unknown; general_area: string }) =>
      isNearby({ lat: round(row.lat), lon: round(row.lon), generalArea: row.general_area }, here);
    const pool = await deps.getPool();
    const pets = await pool.query(
      `SELECT id, name, species, description, general_area, attributes, approved_flyer_text, share_location, lat, lon, last_seen_at,
         ARRAY(SELECT id FROM photos WHERE pet_id = pets.id AND retention_until > now() ORDER BY id) AS photos
       FROM pets WHERE status = 'lost' AND retention_until > now()
         AND EXISTS (SELECT 1 FROM owners o WHERE o.id = pets.owner_id AND o.retention_until > now())
       ORDER BY last_seen_at DESC, id`,
    );
    // A sighting belongs to a pet when the owner confirmed it, or the reporter
    // named that pet and the owner has not answered yet.
    const sightings = await pool.query(
      `SELECT link.pet_id, link.confirmed, s.general_area, s.lat, s.lon, s.seen_at
       FROM sightings s
       JOIN LATERAL (
         SELECT c.pet_id, true AS confirmed FROM match_candidates c WHERE c.sighting_id = s.id AND c.decision = 'confirmed'
         UNION
         SELECT s.reported_pet_id, false WHERE s.reported_pet_id IS NOT NULL AND s.status <> 'rejected'
           AND NOT EXISTS (SELECT 1 FROM match_candidates c WHERE c.sighting_id = s.id AND c.pet_id = s.reported_pet_id
             AND c.decision IN ('confirmed', 'rejected'))
       ) link ON true
       WHERE s.retention_until > now() AND s.seen_at > now() - interval '30 days'
       ORDER BY s.seen_at DESC, s.id`,
    );
    const found = pets.rows.flatMap(row => {
      const lostNear = close(row);
      const nearby = sightings.rows.filter(s => s.pet_id === row.id && close(s));
      if (!lostNear && !nearby.length) return [];
      const pet = projectPublicPet({ id: row.id, name: row.name, species: row.species, generalArea: row.general_area,
        attributes: row.attributes, description: row.description,
        exactLocation: row.share_location ? { lat: Number(row.lat), lon: Number(row.lon) } : undefined },
      row.photos, row.approved_flyer_text);
      return [{ pet, lastSeenAt: iso(row.last_seen_at), lostNear, sightings: nearby.map(s => ({
        // A reporter's area is free text, so it is public only once the owner has confirmed
        // the sighting, and never if it holds contact details.
        generalArea: s.confirmed && !publicTextProblem(s.general_area, "Area", MAX_GENERAL_AREA) ? s.general_area : null,
        seenAt: iso(s.seen_at), confirmed: s.confirmed,
      })) }];
    }).slice(0, 50);
    return json(api.nearMe.response.parse(found));
  });

  const editThreshold = async (request: Request, context: Params<{ petId: string }>) => run(async () => {
    const input = api.editThreshold.request.parse({ params: await context.params, query: {}, body: await bodyJson(request) });
    const owner = await requireOwner(request, deps.auth);
    const pool = await deps.getPool();
    const result = await pool.query("UPDATE pets SET false_alert_rate = $3 WHERE id = $1 AND owner_id = $2 RETURNING id",
      [input.params.petId, owner.id, input.body.falseAlertRate]);
    if (!result.rowCount) {
      const existing = await pool.query("SELECT owner_id FROM pets WHERE id = $1", [input.params.petId]);
      if (!existing.rowCount) throw new HttpError(404, "not_found", "Pet not found.");
      throw new HttpError(403, "forbidden", "You do not own this pet.");
    }
    return json({ ok: true });
  });

  const setShareLocation = async (request: Request, context: Params<{ petId: string }>) => run(async () => {
    const input = api.setShareLocation.request.parse({ params: await context.params, query: {}, body: await bodyJson(request) });
    const owner = await requireOwner(request, deps.auth);
    const pool = await deps.getPool();
    const result = await pool.query("UPDATE pets SET share_location = $3 WHERE id = $1 AND owner_id = $2 RETURNING id",
      [input.params.petId, owner.id, input.body.shareLocation]);
    if (!result.rowCount) {
      const existing = await pool.query("SELECT owner_id FROM pets WHERE id = $1", [input.params.petId]);
      if (!existing.rowCount) throw new HttpError(404, "not_found", "Pet not found.");
      throw new HttpError(403, "forbidden", "You do not own this pet.");
    }
    return json({ ok: true });
  });

  const setDescriptionAlerts = async (request: Request, context: Params<{ petId: string }>) => run(async () => {
    const input = api.setDescriptionAlerts.request.parse({ params: await context.params, query: {}, body: await bodyJson(request) });
    const owner = await requireOwner(request, deps.auth);
    const pool = await deps.getPool();
    const result = await pool.query("UPDATE pets SET alert_description_only = $3 WHERE id = $1 AND owner_id = $2 RETURNING id",
      [input.params.petId, owner.id, input.body.alertDescriptionOnly]);
    if (!result.rowCount) {
      const existing = await pool.query("SELECT owner_id FROM pets WHERE id = $1", [input.params.petId]);
      if (!existing.rowCount) throw new HttpError(404, "not_found", "Pet not found.");
      throw new HttpError(403, "forbidden", "You do not own this pet.");
    }
    return json({ ok: true });
  });

  const markFound = async (request: Request, context: Params<{ petId: string }>) => run(async () => {
    const input = api.markFound.request.parse({ params: await context.params, query: {}, body: undefined });
    const owner = await requireOwner(request, deps.auth);
    const pool = await deps.getPool();
    const retentionUntil = new Date(deps.now().getTime() + 90 * 24 * 60 * 60 * 1000);
    const result = await pool.query(
      `UPDATE pets SET status = 'reunited', retention_until = CASE WHEN status = 'reunited' THEN retention_until ELSE $3 END
       WHERE id = $1 AND owner_id = $2 RETURNING id`, [input.params.petId, owner.id, retentionUntil],
    );
    if (!result.rowCount) {
      const existing = await pool.query("SELECT owner_id FROM pets WHERE id = $1", [input.params.petId]);
      if (!existing.rowCount) throw new HttpError(404, "not_found", "Pet not found.");
      throw new HttpError(403, "forbidden", "You do not own this pet.");
    }
    return json({ ok: true });
  });

  const review = async (request: Request, context: Params<{ candidateId: string }>) => run(async () => {
    const input = api.review.request.parse({ params: await context.params, query: {}, body: undefined });
    const owner = await requireOwner(request, deps.auth);
    const pool = await deps.getPool();
    const row = await loadReview(pool, input.params.candidateId);
    assertCandidateOwner(row, owner.id);
    return json(api.review.response.parse({
      ...projectReview(row), ownershipQuestion: String(row.ownership_question),
      pet: { id: String(row.pet_id), name: String(row.pet_name), species: row.pet_species,
        description: String(row.pet_description), generalArea: String(row.pet_general_area),
        photoIds: (row.pet_photo_ids as string[]).map(String) },
    }));
  });

  const confirm = async (request: Request, context: Params<{ candidateId: string }>) => run(async () => {
    const input = api.confirm.request.parse({ params: await context.params, query: {}, body: await bodyJson(request) });
    const owner = await requireOwner(request, deps.auth);
    const pool = await deps.getPool();
    const transaction = await pool.connect();
    let row: Record<string, unknown>;
    let changed = false;
    let processingConsent = false;
    try {
      await transaction.query("BEGIN");
      row = await loadReview(transaction, input.params.candidateId, true);
      assertCandidateOwner(row, owner.id);
      if (!verifyAnswer(input.body.answer, String(row.ownership_answer_hash))) {
        throw new HttpError(403, "ownership_check_failed", "The ownership answer is not correct.");
      }
      if (row.decision !== "pending") throw new HttpError(409, "decision_conflict", "This possible match has already been decided.");
      processingConsent = await hasProcessingConsent(transaction, { kind: "owner", id: owner.id, cookie: null });
      const other = await transaction.query(
        "SELECT 1 FROM match_candidates WHERE sighting_id = $1 AND decision = 'confirmed' AND id <> $2", [row.sighting_id, input.params.candidateId],
      );
      if (other.rowCount) throw new HttpError(409, "decision_conflict", "Another possible match is already confirmed.");
      await transaction.query("UPDATE match_candidates SET decision = 'confirmed', decided_at = now() WHERE id = $1", [input.params.candidateId]);
      await transaction.query("UPDATE sightings SET status = 'confirmed' WHERE id = $1", [row.sighting_id]);
      changed = true;
      row = { ...row, decision: "confirmed" };
      await transaction.query("COMMIT");
    } catch (error) {
      await transaction.query("ROLLBACK");
      throw error;
    } finally {
      transaction.release();
    }
    if (changed && processingConsent) {
      const event = { kind: "confirmation" as const, sightingId: String(row.sighting_id), petId: String(row.pet_id), candidateId: input.params.candidateId };
      deps.defer(() => dispatchSafely(deps.dispatch, event));
    }
    return json(api.confirm.response.parse(projectReview(row)));
  });

  const unsure = async (request: Request, context: Params<{ candidateId: string }>) => run(async () => {
    const input = api.unsure.request.parse({ params: await context.params, query: {}, body: await bodyJson(request) });
    const owner = await requireOwner(request, deps.auth);
    const pool = await deps.getPool();
    const row = await loadReview(pool, input.params.candidateId);
    assertCandidateOwner(row, owner.id);
    const { reason, note } = input.body;
    const saved = await pool.query("UPDATE match_candidates SET unsure_reason = $2 WHERE id = $1 AND decision = 'pending' RETURNING id",
      [input.params.candidateId, reason === "other" ? note : UNSURE_REASONS[reason]]);
    if (!saved.rowCount) throw new HttpError(409, "decision_conflict", "This possible match has already been decided.");
    return json({ ok: true });
  });

  const reject = async (request: Request, context: Params<{ candidateId: string }>) => run(async () => {
    const input = api.reject.request.parse({ params: await context.params, query: {}, body: undefined });
    const owner = await requireOwner(request, deps.auth);
    const pool = await deps.getPool();
    const transaction = await pool.connect();
    try {
      await transaction.query("BEGIN");
      const row = await loadReview(transaction, input.params.candidateId, true);
      assertCandidateOwner(row, owner.id);
      if (row.decision !== "pending") throw new HttpError(409, "decision_conflict", "This possible match has already been decided.");
      await transaction.query("UPDATE match_candidates SET decision = 'rejected', decided_at = now() WHERE id = $1", [input.params.candidateId]);
      await transaction.query(
        `UPDATE sightings s SET status = CASE
           WHEN EXISTS (SELECT 1 FROM match_candidates mc WHERE mc.sighting_id = s.id AND mc.decision = 'confirmed') THEN 'confirmed'
           WHEN EXISTS (SELECT 1 FROM match_candidates mc WHERE mc.sighting_id = s.id AND mc.decision = 'pending') THEN 'pending'
           ELSE 'unlisted' END WHERE s.id = $1`, [row.sighting_id],
      );
      await transaction.query("COMMIT");
    } catch (error) {
      await transaction.query("ROLLBACK");
      throw error;
    } finally {
      transaction.release();
    }
    return json({ ok: true });
  });

  return { listPets, ownerHq, publicPet, nearMe, editThreshold, setShareLocation, setDescriptionAlerts, markFound, review, confirm, unsure, reject };
}
