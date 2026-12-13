import "server-only";
import { createIntegrations, type ExtraProviderKeys, type IntegrationConfig, type Integrations, type Vendor } from "@marketone/integrations";
import { serverEnv } from "@/env.ts";
import { must, serviceDb } from "./db.ts";
import { doubled, doubles } from "./demo/doubles.ts";
import { rehearsal } from "./demo/rehearsal.ts";
import { withReplay } from "./demo/replay.ts";
import { createDeps } from "./deps.ts";
import { memo } from "./memo.ts";

const LLM_KEYS: Record<string, string> = { anthropic: "ANTHROPIC_API_KEY", openai: "OPENAI_API_KEY", google: "GOOGLE_GENERATIVE_AI_API_KEY" };

function config(judgeAdapter?: IntegrationConfig["judgeAdapter"]): IntegrationConfig & ExtraProviderKeys {
  const env = serverEnv();
  return {
    llmProvider: env.LLM_PROVIDER, anthropicApiKey: env.ANTHROPIC_API_KEY, openaiApiKey: env.OPENAI_API_KEY, googleApiKey: env.GOOGLE_GENERATIVE_AI_API_KEY, falKey: env.FAL_KEY, firecrawlApiKey: env.FIRECRAWL_API_KEY, firecrawlWebhookSecret: env.FIRECRAWL_WEBHOOK_SECRET,
    panoApiKey: env.PANO_API_KEY, memoryUrl: env.MEMORY_SERVICE_URL, memoryToken: env.MEMORY_SERVICE_TOKEN, broxUrl: env.BROX_MCP_URL, broxToken: env.BROX_MCP_TOKEN,
    judgeAdapter, doubles: doubles(),
  };
}

const clients = memo<Integrations>(10 * 60_000, 100);

/** The vendor clients for one workspace, with its own judge and spending cap. A stand-in for the language model answers with sentences a person could have read. */
export async function integrationsFor(workspaceId: string): Promise<Integrations> {
  const { judge_adapter } = must(await serviceDb().from("workspaces").select("judge_adapter").eq("id", workspaceId).maybeSingle());
  const judge = judge_adapter as IntegrationConfig["judgeAdapter"];
  return clients.get(`${workspaceId}:${judge}`, async () => withReplay(workspaceId, createIntegrations(config(judge), createDeps(workspaceId), doubled("llm") ? { llm: { overrides: rehearsal } } : {})));
}

/** For work that belongs to no workspace, such as checking the signature of a webhook. */
export function systemIntegrations(): Promise<Integrations> {
  return clients.get("system", async () => createIntegrations(config(), createDeps(null)));
}

/** Names of the keys that are not set and not covered by a test double. */
export function missingKeys(): string[] {
  const env = serverEnv();
  const llmKey = LLM_KEYS[env.LLM_PROVIDER] ?? "ANTHROPIC_API_KEY";
  const needed: [vendor: Vendor, name: string][] = [
    ["llm", llmKey], ["fal", "FAL_KEY"], ["firecrawl", "FIRECRAWL_API_KEY"], ["pano", "PANO_API_KEY"], ["memory", "MEMORY_SERVICE_TOKEN"], ["brox", "BROX_MCP_TOKEN"],
  ];
  return needed.filter(([vendor, name]) => !doubled(vendor) && !process.env[name]?.trim()).map(([, name]) => name);
}
