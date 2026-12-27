// G2 pipeline boundary: dispatch only after intake or owner confirmation has committed.
import { agentEvent } from "@/contracts/agent";
import type { RunAgent } from "@/contracts/agent";
import { runAgent } from "@/lib/agent";

// A committed event is processed once per (sightingId, kind). Retries while a
// run is in flight share its promise; a failed run is evicted so it can retry.
const dispatched = new Map<string, ReturnType<RunAgent>>();

export const dispatch: RunAgent = async (event) => {
  const committed = agentEvent.parse(event);
  const key = `${committed.kind}:${committed.sightingId}`;
  const existing = dispatched.get(key);
  if (existing) return existing;
  const pending = runAgent(committed);
  dispatched.set(key, pending);
  try {
    return await pending;
  } catch (error) {
    dispatched.delete(key);
    throw error;
  }
};
