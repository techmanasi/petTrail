import type { PoolClient } from "pg";
import type { ExtractedAttributes } from "@/contracts/domain";
import { matchRequest, textMatches } from "@/contracts/match";
import type { MatchText } from "@/contracts/match";
import { rankTextCandidates } from "./scoring";
import type { TextCandidateInput } from "./scoring";

export { matchRequest, textMatches } from "@/contracts/match";
export type { MatchText } from "@/contracts/match";
export * from "./scoring";

interface TextRow {
  petId: string;
  petDescription: string;
  sightingDescription: string;
  petGeneralArea: string;
  sightingGeneralArea: string;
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
  action: "queue";
  decision: "pending" | "confirmed" | "rejected";
  retentionUntil: Date | string;
}

const LOAD_TEXT_CANDIDATES = `
  WITH source AS (
    SELECT sighting.id, sighting.description, sighting.attributes,
      sighting.lat, sighting.lon, sighting.general_area, sighting.seen_at, sighting.retention_until,
      EXISTS (
        SELECT 1 FROM photos sighting_photo
        WHERE sighting_photo.sighting_id = sighting.id AND sighting_photo.embedding IS NOT NULL
          AND sighting_photo.retention_until > now()
      ) AS has_embedding
    FROM sightings sighting
    WHERE sighting.id = $1 AND sighting.retention_until > now()
  )
  SELECT pet.id AS "petId", pet.description AS "petDescription",
    source.description AS "sightingDescription",
    pet.general_area AS "petGeneralArea", source.general_area AS "sightingGeneralArea",
    pet.attributes AS "petAttributes", source.attributes AS "sightingAttributes",
    pet.lat AS "petLatitude", pet.lon AS "petLongitude",
    source.lat AS "sightingLatitude", source.lon AS "sightingLongitude",
    pet.last_seen_at AS "lastSeenAt", source.seen_at AS "seenAt",
    pet.retention_until AS "petRetentionUntil", source.retention_until AS "sightingRetentionUntil"
  FROM source
  JOIN pets pet ON pet.status = 'lost'
    AND pet.retention_until > now()
    AND ($2::uuid IS NULL OR pet.id = $2::uuid)
    AND (source.attributes->>'species' IS NULL
      OR pet.species::text = source.attributes->>'species')
    AND NOT EXISTS (
      SELECT 1 FROM match_candidates prior
      WHERE prior.pet_id = pet.id AND prior.sighting_id = source.id
        AND prior.decision <> 'pending'
    )
  WHERE NOT source.has_embedding
    OR NOT EXISTS (
      SELECT 1 FROM photos pet_photo
      WHERE pet_photo.pet_id = pet.id AND pet_photo.embedding IS NOT NULL
        AND pet_photo.retention_until > now()
    )
`;

function asDate(value: Date | string) {
  return value instanceof Date ? value : new Date(value);
}

function scoringInput(row: TextRow): TextCandidateInput {
  return {
    ...row,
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
  petId: string | undefined,
  rankedCandidates: ReturnType<typeof rankTextCandidates>,
) {
  const candidates = rankedCandidates
    .filter(candidate => asDate(candidate.retentionUntil).getTime() > Date.now())
    .map((candidate, index) => ({ ...candidate, rank: index + 1 }));
  const petIds = candidates.map(candidate => candidate.petId);

  await client.query(
    `DELETE FROM match_candidates
     WHERE sighting_id = $1 AND method = 'text' AND decision = 'pending'
       AND ($2::uuid IS NULL OR pet_id = $2::uuid)
       AND NOT (pet_id = ANY($3::uuid[]))`,
    [sightingId, petId ?? null, petIds],
  );

  for (const candidate of candidates) {
    await client.query(
      `INSERT INTO match_candidates
        (pet_id, sighting_id, method, score, rank, action, retention_until)
       VALUES ($1, $2, 'text', $3, $4, 'queue', $5)
       ON CONFLICT (pet_id, sighting_id) DO UPDATE SET
        method = EXCLUDED.method, score = EXCLUDED.score, rank = EXCLUDED.rank,
        action = EXCLUDED.action, retention_until = EXCLUDED.retention_until
       WHERE match_candidates.decision = 'pending'`,
      [candidate.petId, sightingId, candidate.score, candidate.rank, candidate.retentionUntil],
    );
  }

  // A pair can move between methods, so rerank both pending sets.
  await client.query(
    `WITH ranked AS (
       SELECT id, ROW_NUMBER() OVER (PARTITION BY method ORDER BY score DESC, pet_id) AS new_rank
       FROM match_candidates
       WHERE sighting_id = $1 AND decision = 'pending'
     ), removed AS (
       DELETE FROM match_candidates candidate
       USING ranked
       WHERE candidate.id = ranked.id AND ranked.new_rank > 5
         AND candidate.decision = 'pending'
     )
     UPDATE match_candidates candidate
     SET rank = ranked.new_rank
     FROM ranked
     WHERE candidate.id = ranked.id AND ranked.new_rank <= 5
       AND candidate.decision = 'pending'`,
    [sightingId],
  );

  if (!petIds.length) return [];
  const persisted = await client.query<CandidateRow>(
    `SELECT id, pet_id AS "petId", sighting_id AS "sightingId", score, rank,
      action, decision, retention_until AS "retentionUntil"
     FROM match_candidates
     WHERE sighting_id = $1 AND method = 'text' AND decision = 'pending'
       AND pet_id = ANY($2::uuid[])
     ORDER BY rank`,
    [sightingId, petIds],
  );
  return persisted.rows.map(candidate => ({
    ...candidate,
    method: "text" as const,
    retentionUntil: asDate(candidate.retentionUntil).toISOString(),
  }));
}

export const matchText: MatchText = async input => {
  const { sightingId, petId } = matchRequest.parse(input);
  const { pool } = await import("@/lib/db/client");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Keep concurrent rechecks from creating competing rank sets.
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text, 0))", [sightingId]);
    const result = await client.query<TextRow>(LOAD_TEXT_CANDIDATES, [sightingId, petId ?? null]);
    const candidates = rankTextCandidates(result.rows.map(scoringInput));
    const persisted = await persistCandidates(client, sightingId, petId, candidates);
    await client.query("COMMIT");
    return textMatches.parse(persisted);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
};
