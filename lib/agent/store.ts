// Persistence boundary for the agent loop. Keeps G1 usable while the database
// client is unavailable in unit tests and routes all writes through contracts.
import type { ExtractedAttributes } from "@/contracts/domain";
import type { AgentStep } from "@/contracts/agent";

export type SightingRecord = {
  id: string;
  reportedPetId: string | null;
  description: string;
  attributes: ExtractedAttributes | null;
  lat: number;
  lon: number;
  generalArea: string;
  seenAt: string;
  status: string;
  guestId: string | null;
  ownerId: string | null;
  retentionUntil: string;
};

export type PetRecord = {
  id: string;
  ownerId: string;
  name: string;
  species: "cat" | "dog" | "bird" | "other" | "unknown";
  outdoorAccess: "indoor" | "outdoor" | "unknown";
  description: string;
  approvedFlyerText: string | null;
  attributes: ExtractedAttributes | null;
  status: string;
  lastSeenAt: string;
  lat: number;
  lon: number;
  generalArea: string;
  falseAlertRate: number;
  retentionUntil: string;
};

export type AgentStore = {
  loadSighting(id: string): Promise<SightingRecord | null>;
  loadPet(id: string): Promise<PetRecord | null>;
  loadSightingPhotoId(sightingId: string): Promise<string | null>;
  hasModelProcessingConsent(subject: { guestId?: string | null; ownerId?: string | null }): Promise<boolean>;
  createRun(input: {
    id: string; petId: string | null; sightingId: string; kind: "sighting" | "confirmation";
    createdAt: string; retentionUntil: string;
  }): Promise<void>;
  setRunPet(runId: string, petId: string): Promise<void>;
  finishRun(runId: string, drafts: { searchPlan: string; alert: string; flyer: string } | null): Promise<void>;
  addStep(step: AgentStep, retentionUntil: string): Promise<void>;
  queueCandidate(candidateId: string): Promise<boolean>;
  rankSightings(petId: string): Promise<string[]>;
};

type PoolLike = {
  query: (text: string, values?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>;
};

type MemoryState = {
  runs: Map<string, Record<string, unknown>>;
  steps: Map<string, AgentStep & { retentionUntil: string }>;
  queued: Set<string>;
};

const memoryKey = "__pettrailAgentMemory";

function memoryState(): MemoryState {
  const holder = globalThis as typeof globalThis & { [memoryKey]?: MemoryState };
  holder[memoryKey] ??= { runs: new Map(), steps: new Map(), queued: new Set() };
  return holder[memoryKey];
}

function iso(value: unknown, fallback = new Date().toISOString()): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string" && value.trim()) return value;
  return fallback;
}

async function resolvePool(): Promise<PoolLike | null> {
  try {
    const mod = await import("@/lib/db/client");
    return mod.pool as unknown as PoolLike;
  } catch (error) {
    if (!process.env.DATABASE_URL && (process.env.NODE_ENV === "test" || process.env.VITEST)) return null;
    throw error;
  }
}

function dbStore(pool: PoolLike): AgentStore {
  return {
    async loadSighting(id) {
      const result = await pool.query(
        `SELECT id, reported_pet_id AS "reportedPetId", description, attributes, lat, lon,
           general_area AS "generalArea", seen_at AS "seenAt", status,
           guest_id AS "guestId", owner_id AS "ownerId", retention_until AS "retentionUntil"
         FROM sightings WHERE id = $1`, [id],
      );
      const row = result.rows[0];
      if (!row) return null;
      return {
        id: String(row.id),
        reportedPetId: row.reportedPetId ? String(row.reportedPetId) : null,
        description: typeof row.description === "string" ? row.description : "",
        attributes: (row.attributes ?? null) as ExtractedAttributes | null,
        lat: Number(row.lat), lon: Number(row.lon),
        generalArea: String(row.generalArea),
        seenAt: iso(row.seenAt),
        status: String(row.status),
        guestId: row.guestId ? String(row.guestId) : null,
        ownerId: row.ownerId ? String(row.ownerId) : null,
        retentionUntil: iso(row.retentionUntil),
      };
    },

    async loadPet(id) {
      const result = await pool.query(
        `SELECT id, owner_id AS "ownerId", name, species, outdoor_access AS "outdoorAccess",
           description, approved_flyer_text AS "approvedFlyerText", attributes, status,
           last_seen_at AS "lastSeenAt", lat, lon, general_area AS "generalArea",
           false_alert_rate AS "falseAlertRate", retention_until AS "retentionUntil"
         FROM pets WHERE id = $1`, [id],
      );
      const row = result.rows[0];
      if (!row) return null;
      return {
        id: String(row.id),
        ownerId: String(row.ownerId),
        name: String(row.name),
        species: String(row.species) as PetRecord["species"],
        outdoorAccess: String(row.outdoorAccess) as PetRecord["outdoorAccess"],
        description: String(row.description ?? ""),
        approvedFlyerText: row.approvedFlyerText ? String(row.approvedFlyerText) : null,
        attributes: (row.attributes ?? null) as ExtractedAttributes | null,
        status: String(row.status),
        lastSeenAt: iso(row.lastSeenAt),
        lat: Number(row.lat), lon: Number(row.lon),
        generalArea: String(row.generalArea),
        falseAlertRate: Number(row.falseAlertRate),
        retentionUntil: iso(row.retentionUntil),
      };
    },

    async loadSightingPhotoId(sightingId) {
      const result = await pool.query(
        "SELECT id FROM photos WHERE sighting_id = $1 ORDER BY id LIMIT 1", [sightingId],
      );
      const row = result.rows[0];
      return row ? String(row.id) : null;
    },

    async hasModelProcessingConsent({ guestId, ownerId }) {
      if (guestId) {
        const result = await pool.query(
          `SELECT 1 FROM consents
           WHERE guest_id = $1 AND purpose = 'model_processing' AND withdrawn_at IS NULL LIMIT 1`,
          [guestId],
        );
        return result.rows.length > 0;
      }
      if (ownerId) {
        const result = await pool.query(
          `SELECT 1 FROM consents
           WHERE owner_id = $1 AND purpose = 'model_processing' AND withdrawn_at IS NULL LIMIT 1`,
          [ownerId],
        );
        return result.rows.length > 0;
      }
      return false;
    },

    async createRun(input) {
      await pool.query(
        `INSERT INTO agent_runs (id, pet_id, sighting_id, kind, output, created_at, retention_until)
         VALUES ($1, $2, $3, $4, NULL, $5, $6)`,
        [input.id, input.petId, input.sightingId, input.kind, input.createdAt, input.retentionUntil],
      );
    },

    async setRunPet(runId, petId) {
      await pool.query("UPDATE agent_runs SET pet_id = $2 WHERE id = $1", [runId, petId]);
    },

    async finishRun(runId, drafts) {
      await pool.query(
        "UPDATE agent_runs SET output = $2::jsonb WHERE id = $1",
        [runId, drafts ? JSON.stringify(drafts) : null],
      );
    },

    async addStep(step, retentionUntil) {
      await pool.query(
        `INSERT INTO agent_steps (id, run_id, sequence, tool, summary, created_at, retention_until)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [step.id, step.runId, step.sequence, step.tool, step.summary, step.createdAt, retentionUntil],
      );
    },

    async queueCandidate(candidateId) {
      const result = await pool.query(
        "UPDATE match_candidates SET action = 'queue' WHERE id = $1 AND decision = 'pending' RETURNING id",
        [candidateId],
      );
      return (result.rowCount ?? result.rows.length) > 0;
    },

    async rankSightings(petId) {
      const result = await pool.query(
        `SELECT c.sighting_id AS id
         FROM match_candidates c
         JOIN sightings s ON s.id = c.sighting_id
         WHERE c.pet_id = $1 AND c.decision <> 'rejected'
         ORDER BY CASE WHEN c.decision = 'confirmed' THEN 0 ELSE 1 END,
                  s.seen_at DESC, c.score DESC, c.id
         LIMIT 25`,
        [petId],
      );
      return result.rows.map(row => String(row.id));
    },
  };
}

function memoryStore(state: MemoryState): AgentStore {
  return {
    async loadSighting() { return null; },
    async loadPet() { return null; },
    async loadSightingPhotoId() { return null; },
    async hasModelProcessingConsent() { return true; },
    async createRun(input) {
      state.runs.set(input.id, { ...input, output: null });
    },
    async setRunPet(runId, petId) {
      const run = state.runs.get(runId);
      if (run) run.petId = petId;
    },
    async finishRun(runId, drafts) {
      const run = state.runs.get(runId);
      if (run) run.output = drafts;
    },
    async addStep(step, retentionUntil) {
      state.steps.set(step.id, { ...step, retentionUntil });
    },
    async queueCandidate(candidateId) {
      state.queued.add(candidateId);
      return false;
    },
    async rankSightings() { return []; },
  };
}

export async function createAgentStore(): Promise<{ store: AgentStore; memory: boolean }> {
  const pool = await resolvePool();
  if (pool) return { store: dbStore(pool), memory: false };
  return { store: memoryStore(memoryState()), memory: true };
}
