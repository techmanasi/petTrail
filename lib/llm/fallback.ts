import type { LanguageModel } from "ai";

export type SdkModel = Exclude<LanguageModel, string>;
export type LanguageModelV4Like = Extract<SdkModel, { specificationVersion: "v4" }>;
export const DEFAULT_ATTEMPT_TIMEOUT_MS = 30_000;
export type FallbackOptions = { timeoutMs?: number };

type CallOptions = Parameters<LanguageModelV4Like["doGenerate"]>[0];
type GenerateResult = Awaited<ReturnType<LanguageModelV4Like["doGenerate"]>>;
type StreamResult = Awaited<ReturnType<LanguageModelV4Like["doStream"]>>;
type StreamPart = StreamResult["stream"] extends ReadableStream<infer Part> ? Part : never;

function resolveTimeout(timeoutMs: number | undefined): number {
  const value = timeoutMs ?? DEFAULT_ATTEMPT_TIMEOUT_MS;
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`LLM attempt timeout must be a positive number of milliseconds, got ${String(timeoutMs)}.`);
  }
  return value;
}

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

function abortError(reason: unknown): Error {
  if (reason instanceof Error) return reason;
  const error = new Error(typeof reason === "string" ? reason : "Aborted");
  error.name = "AbortError";
  return error;
}

// Run one provider attempt under a timeout and link the caller's abort signal
// to it. A provider that hangs is aborted and counted as a failure so the next
// configured model gets a chance.
function runAttempt<T>(
  model: LanguageModelV4Like,
  options: CallOptions,
  timeoutMs: number,
  work: (signal: AbortSignal) => PromiseLike<T>,
): Promise<T> {
  const callerSignal = options.abortSignal;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let removeCallerListener = () => {};

  return new Promise<T>((resolvePromise, rejectPromise) => {
    let settled = false;
    const finish = (action: () => void) => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      removeCallerListener();
      action();
    };
    const abortWith = (reason: unknown) => {
      const error = abortError(reason);
      try {
        controller.abort(error);
      } catch {
        // Abort itself must not hide the rejection.
      }
      finish(() => rejectPromise(error));
    };

    if (callerSignal?.aborted) {
      abortWith(callerSignal.reason);
      return;
    }
    if (callerSignal) {
      const onCallerAbort = () => abortWith(callerSignal.reason);
      callerSignal.addEventListener("abort", onCallerAbort, { once: true });
      removeCallerListener = () => callerSignal.removeEventListener("abort", onCallerAbort);
    }

    timer = setTimeout(() => {
      const error = new Error(`Model ${model.provider}:${model.modelId} timed out after ${timeoutMs}ms`);
      error.name = "TimeoutError";
      abortWith(error);
    }, timeoutMs);

    Promise.resolve(work(controller.signal)).then(
      value => finish(() => resolvePromise(value)),
      error => finish(() => rejectPromise(error)),
    );
  });
}

// Wrap the ordered models in one SDK LanguageModel. Each call tries the chain
// from the start; provider failures or timeouts move to the next configured model.
export function createFallbackModel(
  models: LanguageModelV4Like[],
  label = "model",
  options: FallbackOptions = {},
): LanguageModelV4Like {
  if (models.length === 0) throw new Error(`No LLM models configured for ${label}`);
  const timeoutMs = resolveTimeout(options.timeoutMs);
  if (models.length === 1) return models[0];
  const first = models[0];

  async function openStream(callOptions: CallOptions): Promise<StreamResult> {
    let lastError: unknown;
    for (const model of models) {
      let activeReader: ReadableStreamDefaultReader<StreamPart> | undefined;
      try {
        const attempt = await runAttempt(model, callOptions, timeoutMs, async signal => {
          const result = await model.doStream({ ...callOptions, abortSignal: signal });
          const reader = result.stream.getReader();
          activeReader = reader;
          const buffered: StreamPart[] = [];
          let failed = false;
          let failure: unknown;
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              buffered.push(value);
              if (value && typeof value === "object" && "type" in value) {
                if (value.type === "error") {
                  failed = true;
                  failure = (value as { error?: unknown }).error ?? lastError;
                  break;
                }
                if (value.type === "finish" && (value as { finishReason?: { unified?: string } }).finishReason?.unified === "error") {
                  failed = true;
                  failure = lastError ?? new Error(`Model ${model.provider}:${model.modelId} returned an error finish reason`);
                  break;
                }
                if (!isMetadataPart(value)) break;
              }
            }
          } catch (error) {
            if (isAbortError(error, callOptions.abortSignal)) throw error;
            failed = true;
            failure = error;
          }
          return { result, reader, buffered, failed, failure };
        });

        if (attempt.failed) {
          await attempt.reader.cancel().catch(() => {});
          lastError = attempt.failure ?? lastError;
          continue;
        }

        const { buffered, reader } = attempt;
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
        return { ...attempt.result, stream };
      } catch (error) {
        if (activeReader) await activeReader.cancel().catch(() => {});
        if (isAbortError(error, callOptions.abortSignal)) throw error;
        lastError = error;
      }
    }
    throw allFailed(label, models, lastError);
  }

  return {
    specificationVersion: "v4",
    provider: first.provider,
    modelId: first.modelId,
    supportedUrls: mergeSupportedUrls(models),
    async doGenerate(callOptions: CallOptions): Promise<GenerateResult> {
      let lastError: unknown;
      for (const model of models) {
        try {
          const result = await runAttempt(
            model,
            callOptions,
            timeoutMs,
            signal => model.doGenerate({ ...callOptions, abortSignal: signal }),
          );
          if (result.finishReason?.unified === "error") {
            lastError = new Error(`Model ${model.provider}:${model.modelId} returned an error finish reason`);
            continue;
          }
          return result;
        } catch (error) {
          if (isAbortError(error, callOptions.abortSignal)) throw error;
          lastError = error;
        }
      }
      throw allFailed(label, models, lastError);
    },
    doStream: openStream,
  };
}
