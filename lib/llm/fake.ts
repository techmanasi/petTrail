import type { ModelRole } from "@/contracts/llm";
import { heuristicAttributes } from "@/lib/extract/heuristics";
import type { LanguageModelV4Like } from "./fallback";

type CallOptions = Parameters<LanguageModelV4Like["doGenerate"]>[0];
type GenerateResult = Awaited<ReturnType<LanguageModelV4Like["doGenerate"]>>;
type StreamResult = Awaited<ReturnType<LanguageModelV4Like["doStream"]>>;
type StreamPart = StreamResult["stream"] extends ReadableStream<infer Part> ? Part : never;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export const MAX_FAKE_ARRAY_ITEMS = 32;

function promptText(options: CallOptions, includeSystem = false): string {
  const parts: string[] = [];
  for (const message of options.prompt) {
    if (message.role === "system") {
      if (includeSystem) parts.push(message.content);
      continue;
    }
    if (message.role !== "user") continue;
    for (const part of message.content) if (part.type === "text") parts.push(part.text);
  }
  return parts.join("\n").trim();
}

function looksLikeAttributesSchema(schema: Record<string, unknown>): boolean {
  const properties = schema.properties;
  if (!isRecord(properties)) return false;
  return "species" in properties && ("colours" in properties || "markings" in properties || "size" in properties);
}

function isNullableBranch(schema: unknown): boolean {
  return isRecord(schema) && schema.type === "null";
}

function fillSchema(schema: unknown, prompt: string): unknown {
  if (!isRecord(schema)) return null;
  if ("const" in schema) return schema.const;
  if (Array.isArray(schema.enum) && schema.enum.length > 0) return schema.enum[0];
  for (const key of ["anyOf", "oneOf"] as const) {
    const branches = schema[key];
    if (Array.isArray(branches) && branches.length > 0) {
      const nonNull = branches.find(branch => !isNullableBranch(branch)) ?? branches[0];
      return fillSchema(nonNull, prompt);
    }
  }
  if (looksLikeAttributesSchema(schema)) return heuristicAttributes(prompt);

  const declaredType = Array.isArray(schema.type)
    ? schema.type.find(value => value !== "null") ?? schema.type[0]
    : schema.type;

  if (declaredType === "object" || isRecord(schema.properties)) {
    const result: Record<string, unknown> = {};
    const properties = isRecord(schema.properties) ? schema.properties : {};
    for (const [key, child] of Object.entries(properties)) result[key] = fillSchema(child, prompt);
    return result;
  }
  if (declaredType === "array") {
    const requested = typeof schema.minItems === "number" && Number.isFinite(schema.minItems)
      ? Math.floor(schema.minItems)
      : 0;
    const minItems = Math.min(Math.max(0, requested), MAX_FAKE_ARRAY_ITEMS);
    if (minItems <= 0) return [];
    return Array.from({ length: minItems }, () => fillSchema(schema.items, prompt));
  }
  if (declaredType === "string") return "fake";
  if (declaredType === "number" || declaredType === "integer") return 0;
  if (declaredType === "boolean") return false;
  if (declaredType === "null") return null;
  return "fake";
}

function fakeAnswer(options: CallOptions, role: ModelRole): string {
  const user = promptText(options);
  const responseFormat = options.responseFormat;
  if (responseFormat?.type === "json") {
    const schema = isRecord(responseFormat.schema) ? responseFormat.schema : {};
    return JSON.stringify(fillSchema(schema, user));
  }
  return `Deterministic fake response for ${role}.`;
}

const FAKE_USAGE: GenerateResult["usage"] = {
  inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 0, text: 0, reasoning: 0 },
};

// Deterministic offline model used when LLM_FAKE=1. It never touches the network
// or needs provider keys, and returns schema-shaped JSON for structured calls.
export function createFakeModel(role: ModelRole): LanguageModelV4Like {
  const modelId = `fake-${role}`;
  return {
    specificationVersion: "v4",
    provider: "fake",
    modelId,
    supportedUrls: {},
    async doGenerate(options: CallOptions): Promise<GenerateResult> {
      const text = fakeAnswer(options, role);
      return {
        content: [{ type: "text", text }],
        finishReason: { unified: "stop", raw: "stop" },
        usage: FAKE_USAGE,
        warnings: [],
        response: { modelId, timestamp: new Date(0) },
      };
    },
    async doStream(options: CallOptions): Promise<StreamResult> {
      const text = fakeAnswer(options, role);
      const parts: StreamPart[] = [
        { type: "stream-start", warnings: [] },
        { type: "text-start", id: "0" },
        { type: "text-delta", id: "0", delta: text },
        { type: "text-end", id: "0" },
        { type: "finish", finishReason: { unified: "stop", raw: "stop" }, usage: FAKE_USAGE },
      ];
      const stream = new ReadableStream<StreamPart>({
        start(controller) {
          for (const part of parts) controller.enqueue(part);
          controller.close();
        },
      });
      return { stream };
    },
  };
}
