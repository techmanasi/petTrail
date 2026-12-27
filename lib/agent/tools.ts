// G1 agent tool implementations. Each tool calls its owning module through the
// contracts; downstream stubs are handled only as a local fallback.
import type { z } from "zod";
import { agentTools } from "@/contracts/agent";
import type { AgentTools } from "@/contracts/agent";
import type { ExtractedAttributes, MatchCandidate } from "@/contracts/domain";
import { NotImplemented } from "@/contracts/stub";
import { projectPublicPet } from "@/contracts/public-pet";
import { extract } from "@/lib/extract";
import { matchPhoto } from "@/lib/match/photo";
import { matchText } from "@/lib/match/text";
import { searchRadius } from "@/lib/zone";
import { notify as deliverNotification } from "@/lib/notify";
import { createAgentStore, type AgentStore, type PetRecord } from "./store";

type ExtractionOutput = z.infer<typeof agentTools.extract.output>;
type MatchOutput = z.infer<typeof agentTools.match.output>;
type RadiusInput = z.infer<typeof agentTools.searchRadius.input>;
type Drafts = z.infer<typeof agentTools.draft.output>;

export type ToolContext = {
  store?: AgentStore;
  allowModelExtract?: boolean;
  fallbackAttributes?: ExtractedAttributes | null;
};

async function ignoreStub<T>(task: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await task();
  } catch (error) {
    if (error instanceof NotImplemented) return fallback;
    throw error;
  }
}

function fallbackAttributesFromText(text: string | undefined): ExtractedAttributes {
  const source = (text ?? "").toLowerCase();
  const species: ExtractedAttributes["species"] = /\bcats?\b/.test(source) ? "cat"
    : /\bdogs?\b/.test(source) ? "dog"
      : /\bbirds?\b/.test(source) ? "bird"
        : "unknown";
  const colours = ["black", "white", "grey", "gray", "brown", "tan", "orange", "cream", "golden"]
    .filter(colour => new RegExp(`\\b${colour}\\b`).test(source));
  const markings = ["white tail tip", "white chest", "striped", "spotted", "floppy ears"]
    .filter(mark => source.includes(mark));
  const size: ExtractedAttributes["size"] = /\b(small|tiny)\b/.test(source) ? "small"
    : /\b(large|big)\b/.test(source) ? "large"
      : /\bmedium\b/.test(source) ? "medium"
        : "unknown";
  return { species, colours: [...new Set(colours)], markings: [...new Set(markings)], size };
}

function fallbackRadius(input: RadiusInput): number | null {
  // Mirrors the published POC table only when R1 is still an unimplemented stub.
  const table: Record<string, { start: number; end: number; hours: number }> = {
    "cat:indoor": { start: 39, end: 137, hours: 7 * 24 },
    "cat:outdoor": { start: 300, end: 1609, hours: 7 * 24 },
    "cat:unknown": { start: 50, end: 500, hours: 7 * 24 },
    "dog:indoor": { start: 122, end: 1600, hours: 3 * 24 },
    "dog:outdoor": { start: 122, end: 1600, hours: 3 * 24 },
    "dog:unknown": { start: 122, end: 1600, hours: 3 * 24 },
  };
  const entry = table[`${input.species}:${input.outdoorAccess}`];
  if (!entry) return null;
  const progress = Math.min(1, input.elapsedHours / entry.hours);
  return entry.start + (entry.end - entry.start) * progress;
}

function hoursSince(instant: string): number {
  const at = Date.parse(instant);
  if (!Number.isFinite(at)) return 0;
  return Math.max(0, (Date.now() - at) / 3_600_000);
}

function combineMatches(photo: MatchOutput, text: MatchOutput): MatchOutput {
  const byPair = new Map<string, MatchCandidate>();
  for (const candidate of [...text, ...photo]) {
    const key = `${candidate.petId}:${candidate.sightingId}`;
    const existing = byPair.get(key);
    if (existing?.method === "photo" && candidate.method === "text") continue;
    byPair.set(key, candidate);
  }
  return [...byPair.values()]
    .sort((a, b) => b.score - a.score || a.petId.localeCompare(b.petId))
    .slice(0, 5)
    .map((candidate, index) => ({ ...candidate, rank: index + 1 }));
}

function genericDrafts(): Drafts {
  return agentTools.draft.output.parse({
    searchPlan: "Search around the area where the pet was last seen, check quiet spots at dawn and dusk, ask neighbours, and review possible sightings.",
    alert: "Possible sighting reported nearby. This is not confirmed. Check the photo and contact the owner through PetTrail if you saw this pet.",
    flyer: "Lost pet. Please report possible sightings. Scan the QR code to report a sighting.",
  });
}

function buildDrafts(pet: PetRecord, radius: number | null): Drafts {
  const share = projectPublicPet(pet, [], null);
  const area = pet.generalArea.trim() || "the area";
  const ring = radius === null ? "" : ` within ${Math.round(radius)} m`;
  return agentTools.draft.output.parse({
    searchPlan: `Search around ${area}${ring}. Check quiet spots at dawn and dusk, ask neighbours, and review possible sightings.`,
    alert: `Possible sighting near ${area}. This is not confirmed. Check the photo and contact the owner through PetTrail if you saw this ${share.publicDescription}.`,
    flyer: `Lost pet. ${share.publicDescription}. Please report possible sightings. Scan the QR code to report a sighting.`,
  });
}

export function createTools(context: ToolContext = {}): AgentTools {
  const store = async (): Promise<AgentStore> => context.store ?? (await createAgentStore()).store;

  const extractTool: AgentTools["extract"] = async (input) => {
    const fallback = (): ExtractionOutput => {
      const attributes = context.fallbackAttributes ?? fallbackAttributesFromText(input.text);
      return agentTools.extract.output.parse({ attributes, source: "fallback" });
    };
    if (context.allowModelExtract === false) return fallback();
    return ignoreStub(async () => agentTools.extract.output.parse(await extract(input)), fallback());
  };

  const matchTool: AgentTools["match"] = async (input) => {
    const [photo, text] = await Promise.all([
      ignoreStub(() => matchPhoto(input), [] as MatchOutput),
      ignoreStub(() => matchText(input), [] as MatchOutput),
    ]);
    return agentTools.match.output.parse(combineMatches(photo, text));
  };

  const notifyTool: AgentTools["notify"] = async (input) =>
    ignoreStub(
      async () => agentTools.notify.output.parse(await deliverNotification(input)),
      { delivered: 0, skipped: 0 },
    );

  const queueTool: AgentTools["queue"] = async (input) => {
    const queued = await (await store()).queueCandidate(input.candidateId);
    return agentTools.queue.output.parse({ queued });
  };

  const rankTool: AgentTools["rankSightings"] = async (input) => {
    const ids = await (await store()).rankSightings(input.petId);
    return agentTools.rankSightings.output.parse(ids);
  };

  const radiusTool: AgentTools["searchRadius"] = async (input) => {
    let value: number | null;
    try {
      value = searchRadius(input);
    } catch (error) {
      if (!(error instanceof NotImplemented)) throw error;
      value = fallbackRadius(input);
    }
    return agentTools.searchRadius.output.parse(value);
  };

  const draftTool: AgentTools["draft"] = async (input) => {
    const pet = await (await store()).loadPet(input.petId);
    if (!pet) return genericDrafts();
    const radius = await radiusTool({
      species: pet.species,
      outdoorAccess: pet.outdoorAccess,
      elapsedHours: hoursSince(pet.lastSeenAt),
    });
    return buildDrafts(pet, radius);
  };

  return {
    extract: extractTool,
    match: matchTool,
    notify: notifyTool,
    queue: queueTool,
    rankSightings: rankTool,
    searchRadius: radiusTool,
    draft: draftTool,
  };
}

export const tools: AgentTools = createTools();
