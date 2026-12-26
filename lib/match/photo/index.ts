import type { PoolClient } from "pg";
import type { ExtractedAttributes } from "@/contracts/domain";
import { matchRequest, photoMatches } from "@/contracts/match";
import type { MatchPhoto } from "@/contracts/match";
import { rankPhotoCandidates } from "./scoring";
import type { PhotoCandidateInput } from "./scoring";

export { matchRequest, photoMatches } from "@/contracts/match";
export type { MatchPhoto } from "@/contracts/match";
export * from "./scoring";

interface PhotoRow {
  petId: string;
  cosine: number;
  falseAlertRate: string | number;
  petAttributes: ExtractedAttributes | null;
  sightingAttributes: ExtractedAttributes | null;
  petLatitude: number;
  petLongitude: number;
  sightingLatitude: number;
  sightingLongitude: number;
  lastSeenAt: Date | string;
  seenAt: Date | string;
  petRetentionUntil: Date | string;
  sightingRetentionUntil: Date | string;
}

interface CandidateRow {
  id: string;
  petId: string;
  sightingId: string;
  score: number;
  rank: number;
  action: "push" | "queue";
  decision: "pending" | "confirmed" | "rejected";
  retentionUntil: Date | string;
}

const LOAD_PHOTO_CANDIDATES = `
  WITH source AS (
    SELECT id, attributes, lat, lon, seen_at, retention_until
    FROM sightings
    WHERE id = $1
  ), query_vectors AS (
    SELECT sighting_photo.embedding
    FROM photos sighting_photo
    JOIN source ON source.id = sighting_photo.sighting_id
    WHERE sighting_photo.embedding IS NOT NULL
  ), best AS (
    SELECT pet.id AS pet_id,
      MAX(1 - (query_vector.embedding <=> gallery_photo.embedding)) AS cosine
    FROM source
    JOIN pets pet ON pet.status = 'lost'
      AND ($2::uuid IS NULL OR pet.id = $2::uuid)
      AND pet.species::text = source.attributes->>'species'
    JOIN photos gallery_photo ON gallery_photo.pet_id = pet.id
      AND gallery_photo.embedding IS NOT NULL
    CROSS JOIN query_vectors query_vector
    GROUP BY pet.id
  )
  SELECT best.pet_id AS "petId", best.cosine,
    pet.false_alert_rate AS "falseAlertRate",
    pet.attributes AS "petAttributes", source.attributes AS "sightingAttributes",
    pet.lat AS "petLatitude", pet.lon AS "petLongitude",
    source.lat AS "sightingLatitude", source.lon AS "sightingLongitude",
    pet.last_seen_at AS "lastSeenAt", source.seen_at AS "seenAt",
    pet.retention_until AS "petRetentionUntil", source.retention_until AS "sightingRetentionUntil"
  FROM best
  JOIN pets pet ON pet.id = best.pet_id
  CROSS JOIN source
`;

function asDate(value: Date | string) {
  return value instanceof Date ? value : new Date(value);
}

function scoringInput(row: PhotoRow): PhotoCandidateInput {
  return {
    ...row,
    cosine: Number(row.cosine),
    falseAlertRate: Number(row.falseAlertRate),
    petLatitude: Number(row.petLatitude),
    petLongitude: Number(row.petLongitude),
    sightingLatitude: Number(row.sightingLatitude),
    sightingLongitude: Number(row.sightingLongitude),
    lastSeenAt: asDate(row.lastSeenAt),
    seenAt: asDate(row.seenAt),
    petRetentionUntil: asDate(row.petRetentionUntil),
    sightingRetentionUntil: asDate(row.sightingRetentionUntil),
  };
}

async function persistCandidates(
  client: PoolClient,
  sightingId: string,
  candidates: ReturnType<typeof rankPhotoCandidates>,
) {
  const persisted: CandidateRow[] = [];
  for (const candidate of candidates) {
    const result = await client.query<CandidateRow>(
      `INSERT INTO match_candidates
        (pet_id, sighting_id, method, score, rank, action, retention_until)
       VALUES ($1, $2, 'photo', $3, $4, $5, $6)
       ON CONFLICT (pet_id, sighting_id) DO UPDATE SET
        method = EXCLUDED.method, score = EXCLUDED.score, rank = EXCLUDED.rank,
        action = EXCLUDED.action, retention_until = EXCLUDED.retention_until
       RETURNING id, pet_id AS "petId", sighting_id AS "sightingId", score, rank,
        action, decision, retention_until AS "retentionUntil"`,
      [candidate.petId, sightingId, candidate.score, candidate.rank, candidate.action, candidate.retentionUntil],
    );
    persisted.push(result.rows[0]);
  }
  return persisted.map(candidate => ({
    ...candidate,
    method: "photo" as const,
    retentionUntil: asDate(candidate.retentionUntil).toISOString(),
  }));
}

export const matchPhoto: MatchPhoto = async input => {
  const { sightingId, petId } = matchRequest.parse(input);
  const { pool } = await import("@/lib/db/client");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query<PhotoRow>(LOAD_PHOTO_CANDIDATES, [sightingId, petId ?? null]);
    const candidates = rankPhotoCandidates(result.rows.map(scoringInput));
    const persisted = await persistCandidates(client, sightingId, candidates);
    await client.query("COMMIT");
    return photoMatches.parse(persisted);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
};
