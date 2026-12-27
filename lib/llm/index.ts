import rawConfig from "@/config/models.json";
import type { GetModel } from "@/contracts/llm";
import { createModelResolver, parseModelConfig } from "./registry";

export { modelConfig, registryEnvironment } from "@/contracts/llm";
export type { GetModel, ModelRole } from "@/contracts/llm";
export { parseModelConfig, createModelResolver } from "./registry";
export { createFallbackModel } from "./fallback";
export { createFakeModel } from "./fake";

const config = parseModelConfig(rawConfig);

export const getModel: GetModel = role => createModelResolver(config, process.env)(role);
