// G2 pipeline boundary: dispatch only after intake or owner confirmation has committed.
import { agentEvent } from "@/contracts/agent";
import type { RunAgent } from "@/contracts/agent";
import { runAgent } from "@/lib/agent";

export const dispatch: RunAgent = async (event) => {
  const committed = agentEvent.parse(event);
  return runAgent(committed);
};
