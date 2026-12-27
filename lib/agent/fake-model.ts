// Deterministic local model for LLM_FAKE=1. Drives the same Vercel AI SDK
// tool loop as a configured provider model, without network access or keys.
import type { LanguageModel } from "ai";

type LanguageModelValue = Exclude<LanguageModel, string>;

type PromptPart = { type?: string; text?: string; toolName?: string; toolCallId?: string; input?: unknown;
  output?: { type?: string; value?: unknown } };
type PromptMessage = { role?: string; content?: string | PromptPart[] };

type GenerateOptions = {
  prompt?: PromptMessage[];
  tools?: Array<{ name?: string }>;
};

type ToolCallPart = { type: "tool-call"; toolCallId: string; toolName: string; input: string };

type AgentContext = {
  event: { kind: "sighting"; sightingId: string } | { kind: "confirmation"; sightingId: string; petId: string; candidateId: string };
  sighting: { description?: string; photoId?: string | null; reportedPetId?: string | null; attributes?: { species?: string } | null };
  pet?: { id?: string } | null;
  radiusInput: { species: string; outdoorAccess: string; elapsedHours: number };
};

type CandidateHint = { id?: string; petId?: string; action?: string };

function promptText(prompt: PromptMessage[] | undefined): string {
  if (!prompt) return "";
  for (let index = prompt.length - 1; index >= 0; index -= 1) {
    const message = prompt[index];
    if (message.role !== "user") continue;
    if (typeof message.content === "string") return message.content;
    if (Array.isArray(message.content)) {
      return message.content.filter(part => part.type === "text" && typeof part.text === "string")
        .map(part => part.text ?? "").join("\n");
    }
  }
  return "";
}

function parseContext(prompt: PromptMessage[] | undefined): AgentContext | null {
  const text = promptText(prompt);
  const match = text.match(/AGENT_CONTEXT (\{.*\})/);
  if (!match) return null;
  try {
    return JSON.parse(match[1]) as AgentContext;
  } catch {
    return null;
  }
}

function toolResults(prompt: PromptMessage[] | undefined): Array<{ toolName: string; value: unknown }> {
  const results: Array<{ toolName: string; value: unknown }> = [];
  for (const message of prompt ?? []) {
    if (!Array.isArray(message.content)) continue;
    for (const part of message.content) {
      if (part.type !== "tool-result" || !part.toolName) continue;
      const output = part.output;
      const value = output && output.type === "json" ? output.value : output?.value;
      results.push({ toolName: part.toolName, value });
    }
  }
  return results;
}

function result(name: string, results: Array<{ toolName: string; value: unknown }>): unknown {
  const found = results.filter(item => item.toolName === name);
  return found.length ? found[found.length - 1].value : undefined;
}

function resultCount(name: string, results: Array<{ toolName: string; value: unknown }>): number {
  return results.filter(item => item.toolName === name).length;
}

function usage() {
  return {
    inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 1, text: 1, reasoning: 0 },
  };
}

function toolCall(toolCallId: string, toolName: string, input: unknown) {
  const content: ToolCallPart[] = [{ type: "tool-call", toolCallId, toolName, input: JSON.stringify(input) }];
  return {
    content,
    finishReason: { unified: "tool-calls" as const, raw: "tool_calls" },
    usage: usage(),
  };
}

function finalText(text: string) {
  return {
    content: [{ type: "text" as const, text }],
    finishReason: { unified: "stop" as const, raw: "stop" },
    usage: usage(),
  };
}

export function createDeterministicAgentModel(): LanguageModelValue {
  let calls = 0;

  return {
    specificationVersion: "v4",
    provider: "pettrail-local",
    modelId: "deterministic-fixture",
    supportedUrls: {},
    async doGenerate(options: GenerateOptions) {
      calls += 1;
      const prompt = options.prompt;
      const context = parseContext(prompt);
      const results = toolResults(prompt);
      const available = new Set((options.tools ?? []).map(item => item.name).filter((name): name is string => !!name));
      const nextId = () => `fake-call-${calls}`;

      if (!context) {
        return finalText("Nothing to process.");
      }

      const canCall = (name: string) => available.has(name);
      const call = (name: string, input: unknown) => toolCall(nextId(), name, input);

      if (context.event.kind === "confirmation") {
        const petId = context.event.petId;
        if (canCall("rankSightings") && resultCount("rankSightings", results) === 0) {
          return call("rankSightings", { petId });
        }
        if (canCall("searchRadius") && resultCount("searchRadius", results) === 0) {
          return call("searchRadius", context.radiusInput);
        }
        if (canCall("draft") && petId && resultCount("draft", results) === 0) {
          return call("draft", { petId });
        }
        return finalText("Confirmation logged. Search plan, alert and flyer drafts are ready for the owner.");
      }

      if (canCall("extract") && resultCount("extract", results) === 0) {
        const text = (context.sighting.description ?? "").trim() || "animal sighted";
        const input: Record<string, unknown> = { text };
        if (context.sighting.photoId) input.photoId = context.sighting.photoId;
        return call("extract", input);
      }

      if (canCall("match") && resultCount("match", results) === 0) {
        return call("match", { sightingId: context.event.sightingId });
      }

      const rawCandidates = result("match", results);
      const candidates: CandidateHint[] = Array.isArray(rawCandidates)
        ? rawCandidates.filter((item): item is CandidateHint => !!item && typeof item === "object")
        : [];
      const pushCandidates = candidates.filter(candidate => candidate.action === "push" && candidate.id);
      const queueCandidates = candidates.filter(candidate => candidate.action !== "push" && candidate.id);

      if (canCall("notify") && resultCount("notify", results) < pushCandidates.length) {
        return call("notify", { kind: "candidate", candidateId: pushCandidates[resultCount("notify", results)].id });
      }
      if (canCall("queue") && resultCount("queue", results) < queueCandidates.length) {
        return call("queue", { candidateId: queueCandidates[resultCount("queue", results)].id });
      }

      const primaryPetId = candidates[0]?.petId ?? context.pet?.id ?? context.sighting.reportedPetId ?? null;

      if (primaryPetId && canCall("rankSightings") && resultCount("rankSightings", results) === 0) {
        return call("rankSightings", { petId: primaryPetId });
      }
      if (canCall("searchRadius") && resultCount("searchRadius", results) === 0) {
        return call("searchRadius", context.radiusInput);
      }
      if (primaryPetId && canCall("draft") && resultCount("draft", results) === 0) {
        return call("draft", { petId: primaryPetId });
      }

      return finalText("Sighting processed. Possible matches are queued for the owner; no match was confirmed and the zone did not move.");
    },
    async doStream(): Promise<never> {
      throw new Error("The deterministic local agent model does not support streaming.");
    },
  } as unknown as LanguageModelValue;
}
