import { generateText } from "ai";
import { describe, expect, it } from "vitest";
import config from "@/config/models.json";
import { createModelResolver, parseModelConfig } from "./registry";
import { getModel } from "./index";

const envWithKeys = {
  LLM_FAKE: "0",
  GOOGLE_AI_STUDIO_KEY: "google-test-key",
  ANTHROPIC_API_KEY: "anthropic-test-key",
  OPENAI_API_KEY: "openai-test-key",
};

type WithHeaders = { config?: { headers?: () => unknown } };

describe("model registry", () => {
  it("returns a deterministic fake model under LLM_FAKE=1 without keys or network", async () => {
    const model = getModel("extraction");
    expect(model.provider).toBe("fake");
    expect(model.modelId).toContain("extraction");
    const first = await generateText({ model, prompt: "hello" });
    const second = await generateText({ model, prompt: "hello" });
    expect(first.text).toBe(second.text);
    expect(first.text.length).toBeGreaterThan(0);
  });

  it("switches the configured model by editing only the config", () => {
    const one = createModelResolver({ extraction: ["google:test-one"], agent: ["google:test-agent"] }, envWithKeys);
    const two = createModelResolver({ extraction: ["anthropic:test-two"], agent: ["google:test-agent"] }, envWithKeys);
    const first = one("extraction");
    const second = two("extraction");
    expect(first.provider).toBe("google.generative-ai");
    expect(first.modelId).toBe("test-one");
    expect(second.provider).toBe("anthropic.messages");
    expect(second.modelId).toBe("test-two");
  });

  it("passes the Google key from GOOGLE_AI_STUDIO_KEY explicitly", async () => {
    const resolver = createModelResolver(
      { extraction: ["google:test-google"], agent: ["google:test-google"] },
      { ...envWithKeys, GOOGLE_GENERATIVE_AI_API_KEY: "wrong-env-key" },
    );
    const model = resolver("extraction") as unknown as WithHeaders;
    const headers = await Promise.resolve(model.config?.headers?.());
    expect(headers).toMatchObject({ "x-goog-api-key": "google-test-key" });
  });

  it("supports anthropic and openai through their usual environment keys", async () => {
    const resolver = createModelResolver(
      { extraction: ["anthropic:test-anthropic"], agent: ["openai:test-openai"] },
      envWithKeys,
    );
    const anthropicModel = resolver("extraction") as unknown as WithHeaders;
    const openaiModel = resolver("agent") as unknown as WithHeaders;
    expect(anthropicModel).toMatchObject({ provider: "anthropic.messages", modelId: "test-anthropic" });
    expect(openaiModel).toMatchObject({ provider: "openai.responses", modelId: "test-openai" });
    expect(await Promise.resolve(anthropicModel.config?.headers?.())).toMatchObject({ "x-api-key": "anthropic-test-key" });
    expect(await Promise.resolve(openaiModel.config?.headers?.())).toMatchObject({ authorization: "Bearer openai-test-key" });
  });

  it("validates the checked-in config and fails clearly on unknown providers, roles and missing keys", () => {
    expect(parseModelConfig(config)).toEqual(config);
    expect(() => parseModelConfig({ extraction: ["mistral:test"], agent: ["google:test"] }))
      .toThrow(/Unknown LLM provider "mistral".*Supported providers: google, anthropic, openai/);
    expect(() => createModelResolver({ extraction: ["google:test"], agent: ["google:test"] }, { LLM_FAKE: "0" })("extraction"))
      .toThrow(/Missing LLM API key for provider "google": set GOOGLE_AI_STUDIO_KEY/);
    const resolver = createModelResolver({ extraction: ["google:test"], agent: ["google:test"] }, envWithKeys);
    expect(() => resolver("other" as never)).toThrow(/Unknown LLM role "other"/);
  });

  it("rejects an invalid LLM_FAKE value and extra config roles", () => {
    expect(() => createModelResolver(config, { LLM_FAKE: "yes" })).toThrow(/Invalid LLM environment/);
    expect(() => parseModelConfig({ extraction: ["google:test"], agent: ["google:test"], extra: ["google:test"] })).toThrow();
  });
});
