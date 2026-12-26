import type { LanguageModel } from "ai";

export type SdkModel = Exclude<LanguageModel, string>;
export type LanguageModelV4Like = Extract<SdkModel, { specificationVersion: "v4" }>;
type CallOptions = Parameters<LanguageModelV4Like["doGenerate"]>[0];
type GenerateResult = Awaited<ReturnType<LanguageModelV4Like["doGenerate"]>>;
type StreamResult = Awaited<ReturnType<LanguageModelV4Like["doStream"]>>;
type StreamPart = StreamResult["stream"] extends ReadableStream<infer Part> ? Part : never;

function mergeSupportedUrls(models: LanguageModelV4Like[]): Promise<Record<string, RegExp[]>> {
  return Promise.all(models.map(async model => {
    try { return (await model.supportedUrls) ?? {}; } catch { return {}; }
  })).then(maps => {
    const merged: Record<string, RegExp[]> = {};
    const seen = new Map<string, Set<string>>();
    for (const map of maps) {
      for (const [mediaType, patterns] of Object.entries(map)) {
        const list = merged[mediaType] ?? [];
        const keys = seen.get(mediaType) ?? new Set<string>();
        for (const pattern of patterns) {
          const key = `${pattern.source}/${pattern.flags}`;
          if (keys.has(key)) continue;
          keys.add(key);
          list.push(pattern);
        }
        merged[mediaType] = list;
        seen.set(mediaType, keys);
      }
    }
    return merged;
  });
}

function allFailed(label: string, models: LanguageModelV4Like[], lastError: unknown): Error {
  const chain = models.map(model => `${model.provider}:${model.modelId}`).join(" -> ");
  const detail = lastError instanceof Error ? lastError.message : String(lastError);
  const error = new Error(`All LLM models failed for ${label} (${chain}): ${detail}`);
  error.name = "LLMProviderError";
  if (lastError !== undefined) (error as Error & { cause?: unknown }).cause = lastError;
  return error;
}

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return error instanceof Error && error.name === "AbortError";
}

function isMetadataPart(part: StreamPart): boolean {
  if (!part || typeof part !== "object" || !("type" in part)) return false;
  return part.type === "stream-start" || part.type === "response-metadata" || part.type === "ping" || part.type === "raw";
}

// Wrap the ordered models in one SDK LanguageModel. Each call tries the chain
// from the start; provider failures move to the next configured model.
export function createFallbackModel(models: LanguageModelV4Like[], label = "model"): LanguageModelV4Like {
  if (models.length === 0) throw new Error(`No LLM models configured for ${label}`);
  if (models.length === 1) return models[0];
  const first = models[0];

  async function openStream(options: CallOptions): Promise<StreamResult> {
    let lastError: unknown;
    for (const model of models) {
      let result: StreamResult;
      try {
        result = await model.doStream(options);
      } catch (error) {
        if (isAbortError(error, options.abortSignal)) throw error;
        lastError = error;
        continue;
      }

      const reader = result.stream.getReader();
      const buffered: StreamPart[] = [];
      let failed = false;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffered.push(value);
          if (value && typeof value === "object" && "type" in value) {
            if (value.type === "error") {
              failed = true;
              lastError = (value as { error?: unknown }).error ?? lastError;
              break;
            }
            if (value.type === "finish" && (value as { finishReason?: { unified?: string } }).finishReason?.unified === "error") {
              failed = true;
              lastError = lastError ?? new Error(`Model ${model.provider}:${model.modelId} returned an error finish reason`);
              break;
            }
            if (!isMetadataPart(value)) break;
          }
        }
      } catch (error) {
        if (isAbortError(error, options.abortSignal)) {
          await reader.cancel().catch(() => {});
          throw error;
        }
        failed = true;
        lastError = error;
      }

      if (failed) {
        await reader.cancel().catch(() => {});
        continue;
      }

      let closed = false;
      const stream = new ReadableStream<StreamPart>({
        async pull(controller) {
          if (closed) return;
          if (buffered.length > 0) {
            controller.enqueue(buffered.shift() as StreamPart);
            return;
          }
          try {
            const { done, value } = await reader.read();
            if (done) {
              closed = true;
              reader.releaseLock();
              controller.close();
              return;
            }
            controller.enqueue(value);
          } catch (error) {
            closed = true;
            reader.releaseLock();
            controller.enqueue({ type: "error", error } as StreamPart);
            controller.close();
          }
        },
        async cancel(reason) {
          closed = true;
          await reader.cancel(reason).catch(() => {});
        },
      });
      return { ...result, stream };
    }
    throw allFailed(label, models, lastError);
  }

  return {
    specificationVersion: "v4",
    provider: first.provider,
    modelId: first.modelId,
    supportedUrls: mergeSupportedUrls(models),
    async doGenerate(options: CallOptions): Promise<GenerateResult> {
      let lastError: unknown;
      for (const model of models) {
        try {
          const result = await model.doGenerate(options);
          if (result.finishReason?.unified === "error") {
            lastError = new Error(`Model ${model.provider}:${model.modelId} returned an error finish reason`);
            continue;
          }
          return result;
        } catch (error) {
          if (isAbortError(error, options.abortSignal)) throw error;
          lastError = error;
        }
      }
      throw allFailed(label, models, lastError);
    },
    doStream: openStream,
  };
}
