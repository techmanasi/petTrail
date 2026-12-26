import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createProviderRegistry } from "ai";
import { modelConfig, registryEnvironment, type ModelRole } from "@/contracts/llm";
import { createFakeModel } from "./fake";
import { createFallbackModel, type LanguageModelV4Like } from "./fallback";

export const SUPPORTED_PROVIDERS = ["google", "anthropic", "openai"] as const;
export type Provider = (typeof SUPPORTED_PROVIDERS)[number];
type ModelConfiguration = ReturnType<typeof modelConfig.parse>;
type RegistryEnv = ReturnType<typeof registryEnvironment.parse>;
type EnvSource = Record<string, string | undefined>;

const PROVIDER_ENV_KEYS: Record<Provider, "GOOGLE_AI_STUDIO_KEY" | "ANTHROPIC_API_KEY" | "OPENAI_API_KEY"> = {
  google: "GOOGLE_AI_STUDIO_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isProvider(value: string): value is Provider {
  return (SUPPORTED_PROVIDERS as readonly string[]).includes(value);
}

// Validate the config and fail clearly on an unknown provider before any model is built.
export function parseModelConfig(raw: unknown): ModelConfiguration {
  if (isRecord(raw)) {
    for (const role of ["extraction", "agent"] as const) {
      const entries = raw[role];
      if (!Array.isArray(entries)) continue;
      for (const entry of entries) {
        if (typeof entry !== "string") continue;
        const separator = entry.indexOf(":");
        if (separator <= 0) continue;
        const provider = entry.slice(0, separator);
        if (!isProvider(provider)) {
          throw new Error(`Unknown LLM provider "${provider}" in config/models.json for role "${role}". Supported providers: ${SUPPORTED_PROVIDERS.join(", ")}.`);
        }
      }
    }
  }
  return modelConfig.parse(raw);
}

function parseEnvironment(source: EnvSource): RegistryEnv {
  const parsed = registryEnvironment.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues.map(issue => `${issue.path.join(".") || "environment"}: ${issue.message}`).join("; ");
    throw new Error(`Invalid LLM environment: ${details}`);
  }
  return parsed.data;
}

function assertRole(role: ModelRole, config: ModelConfiguration): ModelRole {
  if (role !== "extraction" && role !== "agent") {
    throw new Error(`Unknown LLM role "${String(role)}". Supported roles: extraction, agent.`);
  }
  if (!Array.isArray(config[role])) throw new Error(`No models configured for LLM role "${role}"`);
  return role;
}

function splitModelId(id: string): { provider: Provider; modelId: string } {
  const separator = id.indexOf(":");
  const provider = id.slice(0, separator);
  const modelId = id.slice(separator + 1);
  if (separator <= 0 || !modelId) throw new Error(`Invalid model identifier "${id}" in config/models.json; expected "provider:model".`);
  if (!isProvider(provider)) {
    throw new Error(`Unknown LLM provider "${provider}" in config/models.json. Supported providers: ${SUPPORTED_PROVIDERS.join(", ")}.`);
  }
  return { provider, modelId };
}

function buildProviders(env: RegistryEnv) {
  return createProviderRegistry({
    google: createGoogleGenerativeAI({ apiKey: env.GOOGLE_AI_STUDIO_KEY ?? "" }),
    anthropic: createAnthropic({ apiKey: env.ANTHROPIC_API_KEY ?? "" }),
    openai: createOpenAI({ apiKey: env.OPENAI_API_KEY ?? "" }),
  });
}

function parseAttemptTimeout(envSource: EnvSource): number | undefined {
  const raw = envSource.LLM_ATTEMPT_TIMEOUT_MS;
  if (raw === undefined || raw === "") return undefined;
  if (!/^\d+$/.test(raw)) {
    throw new Error(`Invalid LLM_ATTEMPT_TIMEOUT_MS "${raw}": expected a positive integer of milliseconds.`);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`Invalid LLM_ATTEMPT_TIMEOUT_MS "${raw}": expected a positive integer of milliseconds.`);
  }
  return value;
}

// Build a role -> model resolver for a given config and environment. Exported
// for tests; the application uses getModel with config/models.json and process.env.
export function createModelResolver(rawConfig: unknown, envSource: EnvSource) {
  const config = parseModelConfig(rawConfig);
  const env = parseEnvironment(envSource);
  const timeoutMs = parseAttemptTimeout(envSource);
  if (env.LLM_FAKE === "1") {
    return (role: ModelRole): LanguageModelV4Like => createFakeModel(assertRole(role, config));
  }
  const registry = buildProviders(env);
  const languageModel = registry.languageModel.bind(registry) as (id: string) => LanguageModelV4Like;

  return (role: ModelRole): LanguageModelV4Like => {
    const checkedRole = assertRole(role, config);
    const ids = config[checkedRole];
    const candidates = ids.map(id => {
      const { provider } = splitModelId(id);
      const envKey = PROVIDER_ENV_KEYS[provider];
      return { id, provider, envKey, hasKey: Boolean(env[envKey]) };
    });
    const usable = candidates.filter(candidate => candidate.hasKey);
    if (usable.length === 0) {
      const first = candidates[0];
      throw new Error(
        `Missing LLM API key for provider "${first.provider}": set ${first.envKey} (or set LLM_FAKE=1 for offline local models).`
        + ` No configured model for role "${checkedRole}" has a key.`,
      );
    }
    for (const candidate of candidates) {
      if (!candidate.hasKey) {
        console.warn(`Skipping LLM model "${candidate.id}" for role "${checkedRole}": missing API key ${candidate.envKey}.`);
      }
    }
    const models = usable.map(candidate => languageModel(candidate.id));
    return createFallbackModel(models, `role "${checkedRole}"`, { timeoutMs });
  };
}
