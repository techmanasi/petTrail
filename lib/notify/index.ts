// N1 web push delivery and public share link.
import { randomUUID } from "node:crypto";
import * as webpushModule from "web-push";
import { delivery, notification } from "@/contracts/notify";
import type { Notify, ShareLink } from "@/contracts/notify";
import { isPushEndpoint } from "./push-hosts";

export { delivery, notification, subscription } from "@/contracts/notify";
export type { Notify, ShareLink } from "@/contracts/notify";

const webpushCandidate = (webpushModule as unknown as { default?: typeof webpushModule }).default;
const webpush = webpushCandidate && typeof webpushCandidate.sendNotification === "function"
  ? webpushCandidate
  : webpushModule;

type PoolLike = {
  query: (text: string, values?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>;
};

type VapidConfig = { publicKey: string; privateKey: string; subject: string };

type Target = {
  ownerId: string;
  candidateId: string | null;
  petId: string;
  retentionUntil: string;
  title: string;
  body: string;
};

type SubscriptionRow = { endpoint: string; p256dh: string; auth: string };

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const NEARBY_RADIUS_METRES = 5_000;
const PET_WORDS: Record<string, string> = { cat: "cat", dog: "dog", bird: "bird" };

function iso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string" && value.trim()) return value;
  return new Date(Date.now() + THIRTY_DAYS_MS).toISOString();
}

function vapidConfig(): VapidConfig | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  const subject = process.env.VAPID_SUBJECT?.trim() || "mailto:pettrail@example.invalid";
  return { publicKey, privateKey, subject };
}

function baseUrl(): string {
  const raw = process.env.APP_URL
    ?? process.env.PUBLIC_BASE_URL
    ?? process.env.PUBLIC_URL
    ?? process.env.NEXT_PUBLIC_APP_URL
    ?? process.env.BASE_URL
    ?? "http://localhost:3100";
  return raw.replace(/\/+$/, "");
}

export const shareLink: ShareLink = async (petId) => `${baseUrl()}/share/${encodeURIComponent(petId)}`;

async function resolvePool(): Promise<PoolLike | null> {
  try {
    const mod = await import("@/lib/db/client");
    return mod.pool as unknown as PoolLike;
  } catch (error) {
    if (!process.env.DATABASE_URL && (process.env.NODE_ENV === "test" || process.env.VITEST)) return null;
    throw error;
  }
}

function normalisedArea(value: unknown): string {
  return String(value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

function distanceMetres(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const earthRadius = 6_371_000;
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRadians(bLat - aLat);
  const dLon = toRadians(bLon - aLon);
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(toRadians(aLat)) * Math.cos(toRadians(bLat)) * Math.sin(dLon / 2) ** 2;
  return 2 * earthRadius * Math.asin(Math.sqrt(h));
}

export function isNearby(pet: { lat: number; lon: number; generalArea: string }, home: {
  roundedLat: number; roundedLon: number; generalArea: string;
}): boolean {
  const petArea = normalisedArea(pet.generalArea);
  if (petArea && petArea === normalisedArea(home.generalArea)) return true;
  if (![home.roundedLat, home.roundedLon].every(Number.isFinite)) return false;
  return distanceMetres(pet.lat, pet.lon, home.roundedLat, home.roundedLon) <= NEARBY_RADIUS_METRES;
}

async function candidateTargets(pool: PoolLike, candidateId: string): Promise<Target[]> {
  const result = await pool.query(
    `SELECT c.id AS "candidateId", c.pet_id AS "petId", p.owner_id AS "ownerId",
       p.name, p.species, p.general_area AS "generalArea", p.retention_until AS "retentionUntil", c.method
     FROM match_candidates c
     JOIN pets p ON p.id = c.pet_id
     JOIN sightings s ON s.id = c.sighting_id
     WHERE c.id = $1 AND c.decision = 'pending'
       AND ((c.action = 'push' AND c.method = 'photo') OR (c.method = 'text' AND p.alert_description_only))`,
    [candidateId],
  );
  const row = result.rows[0];
  if (!row) return [];
  const species = String(row.species);
  const area = String(row.generalArea);
  return [{
    ownerId: String(row.ownerId),
    candidateId: String(row.candidateId),
    petId: String(row.petId),
    retentionUntil: iso(row.retentionUntil),
    title: `Possible sighting of ${String(row.name)}`,
    body: `Possible match, not certain. A ${species} was reported near ${area}.${row.method === "text" ? " Compared by words only, not photos." : ""} Open PetTrail to check.`,
  }];
}

async function nearbyTargets(pool: PoolLike, petId: string): Promise<Target[]> {
  const petResult = await pool.query(
    `SELECT id, owner_id AS "ownerId", species, lat, lon,
       general_area AS "generalArea", retention_until AS "retentionUntil"
     FROM pets WHERE id = $1 AND status = 'lost'`,
    [petId],
  );
  const pet = petResult.rows[0];
  if (!pet) return [];
  const homes = await pool.query(
    `SELECT h.owner_id AS "ownerId", h.rounded_lat AS "roundedLat",
       h.rounded_lon AS "roundedLon", h.general_area AS "generalArea",
       h.retention_until AS "retentionUntil"
     FROM home_areas h
     JOIN consents c ON c.id = h.consent_id
     WHERE h.owner_id <> $1
       AND h.retention_until > now()
       AND c.retention_until > now()
       AND c.purpose = 'nearby_alerts'
       AND c.withdrawn_at IS NULL
       AND c.owner_id = h.owner_id`,
    [String(pet.ownerId)],
  );
  const petPoint = {
    lat: Number(pet.lat),
    lon: Number(pet.lon),
    generalArea: String(pet.generalArea ?? ""),
  };
  return homes.rows
    .map(row => ({
      ownerId: String(row.ownerId),
      candidateId: null,
      petId,
      retentionUntil: iso(row.retentionUntil),
      title: "Lost pet near you",
      body: `A ${PET_WORDS[String(pet.species)] ?? "pet"} was reported lost near ${String(pet.generalArea)}. Open PetTrail to see the description.`,
    }))
    .filter((_, index) => {
      const row = homes.rows[index];
      return isNearby(petPoint, {
        roundedLat: Number(row.roundedLat),
        roundedLon: Number(row.roundedLon),
        generalArea: String(row.generalArea ?? ""),
      });
    });
}

/** Owners who have paused this kind of alert right now. */
async function pausedOwners(pool: PoolLike, ownerIds: string[], kind: "candidate" | "nearby"): Promise<Set<string>> {
  const column = kind === "candidate" ? "sighting_alerts_paused_until" : "nearby_alerts_paused_until";
  const result = await pool.query(
    `SELECT id FROM owners WHERE id = ANY($1::uuid[]) AND ${column} > now()`, [ownerIds],
  );
  return new Set(result.rows.map(row => String(row.id)));
}

async function alertAlreadyRecorded(pool: PoolLike, target: Target, kind: string): Promise<boolean> {
  const result = target.candidateId
    ? await pool.query(
      `SELECT 1 FROM alerts WHERE candidate_id = $1 AND owner_id = $2 AND kind = $3 LIMIT 1`,
      [target.candidateId, target.ownerId, kind],
    )
    : await pool.query(
      `SELECT 1 FROM alerts
       WHERE owner_id = $1 AND pet_id = $2 AND kind = $3 AND candidate_id IS NULL LIMIT 1`,
      [target.ownerId, target.petId, kind],
    );
  return result.rows.length > 0;
}

export const notify: Notify = async (rawInput) => {
  const input = notification.parse(rawInput);
  const config = vapidConfig();
  if (!config) console.warn("[notify] VAPID keys are not configured; web push is a no-op.");

  const pool = await resolvePool();
  if (!pool) {
    console.warn("[notify] No database available; notification skipped.");
    return delivery.parse({ delivered: 0, skipped: 0 });
  }

  const targets = input.kind === "candidate"
    ? await candidateTargets(pool, input.candidateId)
    : await nearbyTargets(pool, input.petId);
  if (targets.length === 0) return delivery.parse({ delivered: 0, skipped: 0 });

  const pendingTargets: Target[] = [];
  for (const target of targets) {
    if (!(await alertAlreadyRecorded(pool, target, input.kind))) pendingTargets.push(target);
  }
  if (pendingTargets.length === 0) return delivery.parse({ delivered: 0, skipped: 0 });

  const ownerIds = [...new Set(pendingTargets.map(target => target.ownerId))];
  const subscriptionsResult = await pool.query(
    `SELECT owner_id AS "ownerId", endpoint, p256dh, auth
     FROM push_subscriptions WHERE owner_id = ANY($1::uuid[]) AND retention_until > now()`,
    [ownerIds],
  );
  const byOwner = new Map<string, SubscriptionRow[]>();
  for (const row of subscriptionsResult.rows) {
    const ownerId = String(row.ownerId);
    // Rows saved before the host list existed are never posted to.
    if (!isPushEndpoint(String(row.endpoint))) continue;
    const list = byOwner.get(ownerId) ?? [];
    list.push({ endpoint: String(row.endpoint), p256dh: String(row.p256dh), auth: String(row.auth) });
    byOwner.set(ownerId, list);
  }

  if (config) webpush.setVapidDetails(config.subject, config.publicKey, config.privateKey);

  let delivered = 0;
  let skipped = 0;

  const paused = await pausedOwners(pool, ownerIds, input.kind);

  for (const target of pendingTargets) {
    // A paused alert is dropped, not queued: it is recorded so it is not sent later.
    const isPaused = paused.has(target.ownerId);
    if (isPaused) skipped += 1;
    const subscriptions = isPaused ? [] : byOwner.get(target.ownerId) ?? [];
    let targetDelivered = 0;
    const url = target.candidateId
      ? `${baseUrl()}/match/${encodeURIComponent(target.candidateId)}`
      : await shareLink(target.petId);
    const payload = JSON.stringify({
      kind: input.kind,
      title: target.title,
      body: target.body,
      url,
      petId: target.petId,
      candidateId: target.candidateId,
    });

    for (const subscription of subscriptions) {
      if (!config) {
        skipped += 1;
        continue;
      }
      try {
        await webpush.sendNotification({
          endpoint: subscription.endpoint,
          keys: { p256dh: subscription.p256dh, auth: subscription.auth },
        }, payload);
        delivered += 1;
        targetDelivered += 1;
      } catch {
        skipped += 1;
      }
    }

    await pool.query(
      `INSERT INTO alerts (id, owner_id, candidate_id, pet_id, kind, status, created_at, retention_until)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT DO NOTHING`,
      [
        randomUUID(), target.ownerId, target.candidateId, target.petId, input.kind,
        isPaused ? "paused" : targetDelivered > 0 ? "delivered" : "skipped",
        new Date().toISOString(), target.retentionUntil,
      ],
    );
  }

  return delivery.parse({ delivered, skipped });
};
