import { beforeEach, describe, expect, it, vi } from "vitest";
import { agentResult } from "@/contracts/agent";

const ids = {
  sighting: "00000000-0000-4000-8000-000000000021",
  pet: "00000000-0000-4000-8000-000000000001",
  pet2: "00000000-0000-4000-8000-000000000002",
  owner: "00000000-0000-4000-8000-000000000011",
  photo: "00000000-0000-4000-8000-000000000041",
  candidate: "00000000-0000-4000-8000-000000000051",
  candidate2: "00000000-0000-4000-8000-000000000052",
};

const state = vi.hoisted(() => ({
  queries: [] as Array<{ sql: string; values: unknown[] | undefined }>,
  consent: true,
  customModel: null as unknown,
  sighting: {
    id: "00000000-0000-4000-8000-000000000021",
    reportedPetId: null as string | null,
    description: "Saw a grey cat near the sign.",
    attributes: { species: "cat", colours: ["grey"], markings: ["white tail tip"], size: "small" },
    lat: 12.34,
    lon: 45.67,
    generalArea: "Paper Park",
    seenAt: "2026-12-26T09:00:00Z",
    status: "unlisted",
    guestId: "00000000-0000-4000-8000-000000000031",
    ownerId: null as string | null,
    retentionUntil: "2027-01-31T00:00:00Z",
  },
  pet: {
    id: "00000000-0000-4000-8000-000000000001",
    ownerId: "00000000-0000-4000-8000-000000000011",
    name: "Pip",
    species: "cat",
    outdoorAccess: "indoor",
    description: "Grey cat with a white tail tip.",
    approvedFlyerText: null as string | null,
    attributes: { species: "cat", colours: ["grey"], markings: ["white tail tip"], size: "small" },
    status: "lost",
    lastSeenAt: "2026-12-26T08:00:00Z",
    lat: 12.34,
    lon: 45.67,
    generalArea: "Paper Park",
    falseAlertRate: 0.1,
    retentionUntil: "2027-01-31T00:00:00Z",
  },
}));

const mocks = vi.hoisted(() => ({
  extract: vi.fn(async () => ({
    attributes: { species: "cat", colours: ["grey"], markings: ["white tail tip"], size: "small" },
    source: "model",
  })),
  matchPhoto: vi.fn(async () => [{
    id: "00000000-0000-4000-8000-000000000051",
    petId: "00000000-0000-4000-8000-000000000001",
    sightingId: "00000000-0000-4000-8000-000000000021",
    method: "photo", score: 0.91, rank: 1, action: "push", decision: "pending",
    retentionUntil: "2027-01-31T00:00:00Z",
  }]),
  matchText: vi.fn(async () => [{
    id: "00000000-0000-4000-8000-000000000052",
    petId: "00000000-0000-4000-8000-000000000002",
    sightingId: "00000000-0000-4000-8000-000000000021",
    method: "text", score: 0.72, rank: 1, action: "queue", decision: "pending",
    retentionUntil: "2027-01-31T00:00:00Z",
  }]),
  searchRadius: vi.fn(() => 400),
  notify: vi.fn(async () => ({ delivered: 1, skipped: 0 })),
}));

vi.mock("@/lib/db/client", () => {
  const query = vi.fn(async (sql: string, values?: unknown[]) => {
    state.queries.push({ sql, values });
    if (/FROM sightings WHERE id = \$1/.test(sql)) return { rows: [state.sighting], rowCount: 1 };
    if (/FROM pets WHERE id = \$1/.test(sql)) return { rows: [state.pet], rowCount: 1 };
    if (/FROM photos WHERE sighting_id/.test(sql)) return { rows: [{ id: ids.photo }], rowCount: 1 };
    if (/FROM consents/.test(sql)) return { rows: state.consent ? [{ "?column?": 1 }] : [], rowCount: state.consent ? 1 : 0 };
    if (/^INSERT INTO agent_runs/.test(sql)) return { rows: [], rowCount: 1 };
    if (/^INSERT INTO agent_steps/.test(sql)) return { rows: [], rowCount: 1 };
    if (/^UPDATE agent_runs/.test(sql)) return { rows: [], rowCount: 1 };
    if (/^UPDATE match_candidates SET action = 'queue'/.test(sql)) return { rows: [{ id: values?.[0] }], rowCount: 1 };
    if (/FROM match_candidates c/.test(sql)) return { rows: [{ id: ids.sighting }], rowCount: 1 };
    throw new Error(`Unexpected SQL: ${sql}`);
  });
  return { pool: { query }, default: { query } };
});

vi.mock("@/lib/llm", async () => {
  const { NotImplemented } = await import("@/contracts/stub");
  return {
    getModel: vi.fn(() => {
      if (state.customModel) return state.customModel;
      throw new NotImplemented("L1 getModel");
    }),
  };
});

vi.mock("@/lib/extract", () => ({ extract: mocks.extract }));
vi.mock("@/lib/match/photo", () => ({ matchPhoto: mocks.matchPhoto }));
vi.mock("@/lib/match/text", () => ({ matchText: mocks.matchText }));
vi.mock("@/lib/zone", () => ({ searchRadius: mocks.searchRadius }));
vi.mock("@/lib/notify", () => ({ notify: mocks.notify, shareLink: vi.fn(async (id: string) => `http://localhost:3100/share/${id}`) }));

import { runAgent } from "./index";
import { tools } from "./tools";

describe("G1 agent loop", () => {
  beforeEach(() => {
    state.queries = [];
    state.consent = true;
    state.customModel = null;
    state.sighting.reportedPetId = null;
    mocks.extract.mockClear();
    mocks.matchPhoto.mockClear();
    mocks.matchText.mockClear();
    mocks.searchRadius.mockClear();
    mocks.notify.mockClear();
  });

  it("runs a deterministic tool chain on a sighting and logs every step", async () => {
    const result = agentResult.parse(await runAgent({ kind: "sighting", sightingId: ids.sighting }));
    expect(result.steps.map(step => step.tool)).toEqual([
      "extract", "match", "notify", "queue", "rankSightings", "searchRadius", "draft",
    ]);
    expect(result.steps.map(step => step.sequence)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(result.drafts).not.toBeNull();
    expect(result.drafts?.searchPlan.length).toBeGreaterThan(0);
    expect(result.drafts?.alert).not.toContain("matched");
    expect(result.drafts?.flyer).toContain("Please report possible sightings");
    expect(mocks.extract).toHaveBeenCalledTimes(1);
    expect(mocks.matchPhoto).toHaveBeenCalledWith({ sightingId: ids.sighting });
    expect(mocks.matchText).toHaveBeenCalledWith({ sightingId: ids.sighting });
    expect(mocks.notify).toHaveBeenCalledWith({ kind: "candidate", candidateId: ids.candidate });
    expect(mocks.searchRadius).toHaveBeenCalled();

    const stepInserts = state.queries.filter(entry => /^INSERT INTO agent_steps/.test(entry.sql));
    expect(stepInserts).toHaveLength(result.steps.length);
    const runInserts = state.queries.filter(entry => /^INSERT INTO agent_runs/.test(entry.sql));
    expect(runInserts).toHaveLength(1);
    const outputUpdates = state.queries.filter(entry => /^UPDATE agent_runs SET output/.test(entry.sql));
    expect(outputUpdates).toHaveLength(1);
    expect(JSON.parse(String(outputUpdates[0].values?.[1]))).toEqual(result.drafts);
    expect(state.queries.some(entry => /^UPDATE match_candidates SET decision|^(UPDATE|INSERT INTO|DELETE FROM) (pets|sightings)\b/.test(entry.sql))).toBe(false);
  });

  it("re-centres and redrafts on confirmation without notifying, queuing or changing decisions", async () => {
    state.sighting.reportedPetId = ids.pet;
    state.sighting.status = "confirmed";
    const result = agentResult.parse(await runAgent({
      kind: "confirmation", sightingId: ids.sighting, petId: ids.pet, candidateId: ids.candidate,
    }));
    expect(result.steps.map(step => step.tool)).toEqual(["rankSightings", "searchRadius", "draft"]);
    expect(mocks.notify).not.toHaveBeenCalled();
    expect(state.queries.some(entry => /^UPDATE match_candidates/.test(entry.sql))).toBe(false);
    expect(state.queries.some(entry => /^(UPDATE|INSERT INTO|DELETE FROM) (sightings|pets)\b|^UPDATE match_candidates SET decision/.test(entry.sql))).toBe(false);
    expect(result.drafts?.flyer).toContain("Lost pet");
  });

  it("does not call model extraction when processing consent is absent", async () => {
    state.consent = false;
    const result = agentResult.parse(await runAgent({ kind: "sighting", sightingId: ids.sighting }));
    expect(mocks.extract).not.toHaveBeenCalled();
    const extractStep = result.steps.find(step => step.tool === "extract");
    expect(extractStep?.summary).toContain("using fallback");
  });

  it("bounds a looping model to the step limit", async () => {
    let calls = 0;
    state.customModel = {
      specificationVersion: "v4",
      provider: "test", modelId: "looping", supportedUrls: {},
      async doGenerate() {
        calls += 1;
        return {
          content: [{
            type: "tool-call", toolCallId: `loop-${calls}`, toolName: "extract",
            input: JSON.stringify({ text: "grey cat" }),
          }],
          finishReason: { unified: "tool-calls", raw: "tool_calls" },
          usage: {
            inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
            outputTokens: { total: 1, text: 0, reasoning: 0 },
          },
        };
      },
      async doStream() { throw new Error("not streamed"); },
    };
    state.consent = true;
    const result = agentResult.parse(await runAgent({ kind: "sighting", sightingId: ids.sighting }));
    expect(result.steps.length).toBeLessThanOrEqual(16);
    expect(result.steps.length).toBeGreaterThan(0);
    expect(calls).toBeLessThanOrEqual(17);
  });

  it("combines photo and text matches without duplicates or more than five candidates", async () => {
    const base = {
      sightingId: ids.sighting, method: "photo" as const, decision: "pending" as const,
      retentionUntil: "2027-01-31T00:00:00Z", action: "push" as const,
    };
    mocks.matchPhoto.mockResolvedValueOnce([
      { ...base, id: ids.candidate, petId: ids.pet, score: 0.9, rank: 1 },
      { ...base, id: "00000000-0000-4000-8000-000000000053", petId: "00000000-0000-4000-8000-000000000003", score: 0.8, rank: 2 },
      { ...base, id: "00000000-0000-4000-8000-000000000054", petId: "00000000-0000-4000-8000-000000000004", score: 0.7, rank: 3 },
    ] as never);
    mocks.matchText.mockResolvedValueOnce([
      { ...base, method: "text" as const, action: "queue" as const, id: ids.candidate, petId: ids.pet, score: 0.95, rank: 1 },
      { ...base, method: "text" as const, action: "queue" as const, id: "00000000-0000-4000-8000-000000000055", petId: "00000000-0000-4000-8000-000000000005", score: 0.6, rank: 2 },
      { ...base, method: "text" as const, action: "queue" as const, id: "00000000-0000-4000-8000-000000000056", petId: "00000000-0000-4000-8000-000000000006", score: 0.5, rank: 3 },
    ] as never);
    const combined = await tools.match({ sightingId: ids.sighting });
    expect(combined).toHaveLength(5);
    expect(new Set(combined.map(item => item.petId)).size).toBe(5);
    expect(combined.find(item => item.petId === ids.pet)?.method).toBe("photo");
    expect(combined.map(item => item.rank)).toEqual([1, 2, 3, 4, 5]);
  });
});
