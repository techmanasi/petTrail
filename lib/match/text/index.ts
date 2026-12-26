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
      ) AS has_embedding
    FROM sightings sighting
    WHERE sighting.id = $1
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
    AND ($2::uuid IS NULL OR pet.id = $2::uuid)
    AND pet.species::text = source.attributes->>'species'
  WHERE NOT source.has_embedding
    OR NOT EXISTS (
      SELECT 1 FROM photos pet_photo
      WHERE pet_photo.pet_id = pet.id AND pet_photo.embedding IS NOT NULL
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
  candidates: ReturnType<typeof rankTextCandidates>,
) {
  const persisted: CandidateRow[] = [];
  for (const candidate of candidates) {
    const result = await client.query<CandidateRow>(
      `INSERT INTO match_candidates
        (pet_id, sighting_id, method, score, rank, action, retention_until)
       VALUES ($1, $2, 'text', $3, $4, 'queue', $5)
       ON CONFLICT (pet_id, sighting_id) DO UPDATE SET
        method = EXCLUDED.method, score = EXCLUDED.score, rank = EXCLUDED.rank,
        action = EXCLUDED.action, retention_until = EXCLUDED.retention_until
       RETURNING id, pet_id AS "petId", sighting_id AS "sightingId", score, rank,
        action, decision, retention_until AS "retentionUntil"`,
      [candidate.petId, sightingId, candidate.score, candidate.rank, candidate.retentionUntil],
    );
    persisted.push(result.rows[0]);
  }
  return persisted.map(candidate => ({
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
    const result = await client.query<TextRow>(LOAD_TEXT_CANDIDATES, [sightingId, petId ?? null]);
    const candidates = rankTextCandidates(result.rows.map(scoringInput));
    const persisted = await persistCandidates(client, sightingId, candidates);
    await client.query("COMMIT");
    return textMatches.parse(persisted);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
};
