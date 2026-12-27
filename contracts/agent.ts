// G1 lib/agent/ owns tools, runAgent and step logs. G2 lib/pipeline/ dispatches committed events.
import { z } from "zod";
import { id, instant, nonempty, MatchCandidate } from "./domain";
import { extractionRequest, extractionResult } from "./extract";
import { matchRequest } from "./match";
import { radiusRequest, radiusMetres } from "./zone";
import { notification, delivery } from "./notify";

export const agentEvent = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("sighting"), sightingId: id }),
  z.strictObject({ kind: z.literal("confirmation"), sightingId: id, petId: id, candidateId: id }),
]);
const drafts = z.strictObject({ searchPlan: nonempty, alert: nonempty, flyer: nonempty });
const petInput = z.strictObject({ petId: id });
export const agentTools = {
  extract: { input: extractionRequest, output: extractionResult },
  match: { input: matchRequest, output: z.array(MatchCandidate).max(5) },
  notify: { input: notification, output: delivery },
  queue: { input: z.strictObject({ candidateId: id }), output: z.strictObject({ queued: z.boolean() }) },
  rankSightings: { input: petInput, output: z.array(id) },
  searchRadius: { input: radiusRequest, output: radiusMetres },
  draft: { input: petInput, output: drafts },
} as const;
export type AgentTools = { [K in keyof typeof agentTools]:
  (input: z.infer<(typeof agentTools)[K]["input"]>) => Promise<z.infer<(typeof agentTools)[K]["output"]>> };
export const agentStep = z.strictObject({
  id, runId: id, sequence: z.int().positive(), createdAt: instant,
  tool: z.enum(["extract", "match", "notify", "queue", "rankSightings", "searchRadius", "draft"]), summary: nonempty,
});
export type AgentStep = z.infer<typeof agentStep>;
export const agentResult = z.strictObject({ runId: id, steps: z.array(agentStep), drafts: drafts.nullable() });
export type RunAgent = (event: z.infer<typeof agentEvent>) => Promise<z.infer<typeof agentResult>>;
