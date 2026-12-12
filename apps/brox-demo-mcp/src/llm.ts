import { createLlm, createLlmDouble, type IntegrationDeps, type LlmClient } from "@marketone/integrations";
import { doubleAnswers } from "./double.ts";
import type { Env } from "./env.ts";

export function createLlmFor(env: Env, deps: IntegrationDeps): LlmClient {
  const config = {
    llmProvider: env.LLM_PROVIDER, anthropicApiKey: env.ANTHROPIC_API_KEY, openaiApiKey: env.OPENAI_API_KEY, googleApiKey: env.GOOGLE_GENERATIVE_AI_API_KEY,
    memoryUrl: "", memoryToken: "", broxUrl: "", broxToken: "",
  };
  return env.INTEGRATION_DOUBLES ? createLlmDouble(config, deps, { overrides: doubleAnswers }) : createLlm(config, deps);
}
