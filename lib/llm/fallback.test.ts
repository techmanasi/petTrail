import { generateText, streamText } from "ai";
import { describe, expect, it } from "vitest";
import { createFallbackModel, type LanguageModelV4Like } from "./fallback";

type GenerateResult = Awaited<ReturnType<LanguageModelV4Like["doGenerate"]>>;
type StreamResult = Awaited<ReturnType<LanguageModelV4Like["doStream"]>>;

const usage: GenerateResult["usage"] = {
  inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 0, text: 0, reasoning: 0 },
};

function textResult(text: string): GenerateResult {
  return {
    content: [{ type: "text", text }],
    finishReason: { unified: "stop", raw: "stop" },
    usage,
    warnings: [],
  };
}

function textStream(text: string): StreamResult {
  return {
    stream: new ReadableStream({
      start(controller) {
        controller.enqueue({ type: "stream-start", warnings: [] });
        controller.enqueue({ type: "text-start", id: "0" });
        controller.enqueue({ type: "text-delta", id: "0", delta: text });
        controller.enqueue({ type: "text-end", id: "0" });
        controller.enqueue({ type: "finish", finishReason: { unified: "stop", raw: "stop" }, usage });
        controller.close();
      },
    }),
  };
}

function mockModel(
  modelId: string,
  handlers: {
    generate?: () => Promise<GenerateResult>;
    stream?: () => Promise<StreamResult>;
  },
): LanguageModelV4Like {
  return {
    specificationVersion: "v4",
    provider: "test",
    modelId,
    supportedUrls: {},
    doGenerate: handlers.generate ?? (async () => textResult(modelId)),
    doStream: handlers.stream ?? (async () => textStream(modelId)),
  };
}

describe("createFallbackModel", () => {
  it("falls back in configured order when a model fails", async () => {
    const calls: string[] = [];
    const first = mockModel("first", {
      generate: async () => {
        calls.push("first");
        throw new Error("overloaded");
      },
    });
    const second = mockModel("second", {
      generate: async () => {
        calls.push("second");
        return textResult("from second");
      },
    });
    const third = mockModel("third", {
      generate: async () => {
        calls.push("third");
        return textResult("from third");
      },
    });
    const wrapper = createFallbackModel([first, second, third]);
    expect(wrapper.provider).toBe("test");
    expect(wrapper.modelId).toBe("first");

    const result = await generateText({ model: wrapper, prompt: "hello" });
    expect(result.text).toBe("from second");
    expect(calls).toEqual(["first", "second"]);
  });

  it("falls back when a stream cannot start and when it errors before content", async () => {
    const calls: string[] = [];
    const rejects = mockModel("rejects", {
      stream: async () => {
        calls.push("rejects");
        throw new Error("high demand");
      },
    });
    const errorPart = mockModel("error-part", {
      stream: async () => {
        calls.push("error-part");
        return {
          stream: new ReadableStream({
            start(controller) {
              controller.enqueue({ type: "stream-start", warnings: [] });
              controller.enqueue({ type: "error", error: new Error("overloaded") });
              controller.close();
            },
          }),
        };
      },
    });
    const good = mockModel("good", {
      stream: async () => {
        calls.push("good");
        return textStream("streamed");
      },
    });
    const wrapper = createFallbackModel([rejects, errorPart, good]);
    const result = await streamText({ model: wrapper, prompt: "hello" });
    expect(await result.text).toBe("streamed");
    expect(calls).toEqual(["rejects", "error-part", "good"]);
  });

  it("falls back on an error finish reason and reports every model when all fail", async () => {
    const failedReason = mockModel("failed-reason", {
      generate: async () => ({
        ...textResult(""),
        finishReason: { unified: "error", raw: "error" },
      }),
    });
    const broken = mockModel("broken", {
      generate: async () => { throw new Error("next failure"); },
    });
    const wrapper = createFallbackModel([failedReason, broken], 'role "extraction"');
    await expect(generateText({ model: wrapper, prompt: "hello" })).rejects.toThrow(
      /All LLM models failed for role "extraction" \(test:failed-reason -> test:broken\): next failure/,
    );
  });

  it("falls back on a generate timeout instead of waiting for a hung provider", async () => {
    const calls: string[] = [];
    const hung = mockModel("hung", {
      generate: () => {
        calls.push("hung");
        return new Promise<GenerateResult>(() => {});
      },
    });
    const good = mockModel("good", {
      generate: async () => {
        calls.push("good");
        return textResult("after timeout");
      },
    });
    const wrapper = createFallbackModel([hung, good], "role \"extraction\"", { timeoutMs: 20 });
    const result = await generateText({ model: wrapper, prompt: "hello" });
    expect(result.text).toBe("after timeout");
    expect(calls).toEqual(["hung", "good"]);
  });

  it("falls back on a stream timeout before the first content part", async () => {
    const calls: string[] = [];
    const hung = mockModel("hung-stream", {
      stream: async () => {
        calls.push("hung-stream");
        return {
          stream: new ReadableStream({
            start(controller) {
              controller.enqueue({ type: "stream-start", warnings: [] });
            },
          }),
        };
      },
    });
    const good = mockModel("good-stream", {
      stream: async () => {
        calls.push("good-stream");
        return textStream("streamed after timeout");
      },
    });
    const wrapper = createFallbackModel([hung, good], "role \"agent\"", { timeoutMs: 20 });
    const result = await streamText({ model: wrapper, prompt: "hello" });
    expect(await result.text).toBe("streamed after timeout");
    expect(calls).toEqual(["hung-stream", "good-stream"]);
  });

  it("reports a timeout when every model hangs", async () => {
    const hungOne = mockModel("hung-one", { generate: () => new Promise<GenerateResult>(() => {}) });
    const hungTwo = mockModel("hung-two", { generate: () => new Promise<GenerateResult>(() => {}) });
    const wrapper = createFallbackModel([hungOne, hungTwo], "role \"extraction\"", { timeoutMs: 15 });
    await expect(generateText({ model: wrapper, prompt: "hello" })).rejects.toThrow(
      /All LLM models failed .*hung-two.*timed out after 15ms/,
    );
  });

  it("does not try another model after the caller aborts", async () => {
    const controller = new AbortController();
    const calls: string[] = [];
    const aborted = mockModel("aborted", {
      generate: async () => {
        calls.push("aborted");
        controller.abort();
        const error = new Error("aborted");
        error.name = "AbortError";
        throw error;
      },
    });
    const never = mockModel("never", {
      generate: async () => {
        calls.push("never");
        return textResult("unused");
      },
    });
    const wrapper = createFallbackModel([aborted, never]);
    await expect(generateText({ model: wrapper, prompt: "hello", abortSignal: controller.signal })).rejects.toThrow(/aborted/);
    expect(calls).toEqual(["aborted"]);
  });
});
