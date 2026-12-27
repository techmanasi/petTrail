// L1 lib/llm/ and config/ implement this registry.
import { z } from "zod";
import type { LanguageModel } from "ai";
export const modelRole = z.enum(["extraction", "agent"]);
export type ModelRole = z.infer<typeof modelRole>;
const models = z.array(z.string().regex(/^(google|anthropic|openai):[^\s:]+$/)).nonempty();
export const modelConfig = z.strictObject({ extraction: models, agent: models });
export const registryEnvironment = z.object({
  LLM_FAKE: z.enum(["0", "1"]).default("0"),
  GOOGLE_AI_STUDIO_KEY: z.string().optional(), ANTHROPIC_API_KEY: z.string().optional(), OPENAI_API_KEY: z.string().optional(),
});
// A single SDK-compatible model handles call-time fallbacks in config order.
// With LLM_FAKE=1 use a deterministic local model, without keys or network.
export type GetModel = (role: ModelRole) => Exclude<LanguageModel, string>;
