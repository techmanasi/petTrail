import type { AgentTools } from "@/contracts/agent";
import { NotImplemented } from "@/contracts/stub";

function unavailable(): never {
  throw new NotImplemented("G1 agent tool");
}
export const tools: AgentTools = {
  extract: unavailable, match: unavailable, notify: unavailable, queue: unavailable,
  rankSightings: unavailable, searchRadius: unavailable, draft: unavailable,
};
