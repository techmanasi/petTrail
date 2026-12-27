import { describe, expect, it, vi } from "vitest";
import type { LanguageModelV4Like } from "@/lib/llm/fallback";

const capturedPrompts: unknown[] = [];

const captureModel: LanguageModelV4Like = {
  specificationVersion: "v4",
  provider: "capture",
  modelId: "capture",
  supportedUrls: {},
  async doGenerate(options) {
    capturedPrompts.push(options.prompt);
    return {
      content: [{ type: "text", text: JSON.stringify({ species: "cat", colours: ["grey"], markings: ["white chest"], size: "small" }) }],
      finishReason: { unified: "stop", raw: "stop" },
      usage: {
        inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 0, text: 0, reasoning: 0 },
      },
      warnings: [],
    };
  },
  async doStream() {
    throw new Error("stream not used");
  },
};

vi.mock("@/lib/llm", () => ({ getModel: () => captureModel }));

import { extract } from "./index";

describe("extraction prompt privacy", () => {
  it("strips emails, phone numbers and URLs before the text reaches the model", async () => {
    const result = await extract({
      text: "Lost grey cat, white chest, small. Email finder@example.invalid, "
        + "call +1 (202) 555-0148 or visit https://example.invalid/post?ref=42.",
    });
    expect(result.source).toBe("model");
    const serialized = JSON.stringify(capturedPrompts);
    expect(serialized).not.toContain("finder@example.invalid");
    expect(serialized).not.toContain("555-0148");
    expect(serialized).not.toContain("example.invalid");
    expect(serialized).toContain("Lost grey cat, white chest, small.");
  });
});
