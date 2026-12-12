import { createFalDouble, type FalDoubleOptions } from "./doubles/fal.ts";
import { createFirecrawlDouble } from "./doubles/firecrawl.ts";
import { createJudgeDouble } from "./doubles/judge.ts";
import { createLlmDouble, type LlmDoubleOptions } from "./doubles/llm.ts";
import { createMemoryDouble } from "./doubles/memory.ts";
import { createPanoDouble } from "./doubles/pano.ts";
import { createFal } from "./fal.ts";
import { createFirecrawl } from "./firecrawl.ts";
import { createJudge } from "./judge.ts";
import { createLlm, type ExtraProviderKeys } from "./llm.ts";
import { createMemory } from "./memory.ts";
import { createPano } from "./pano.ts";
import type { IntegrationConfig, IntegrationDeps, Integrations, Vendor } from "./types.ts";

export interface DoubleOptions { llm?: LlmDoubleOptions; fal?: FalDoubleOptions }

/** Never throws for a missing key. A client without its key fails on first use, with kind not_configured and a message naming the key. */
export function createIntegrations(config: IntegrationConfig & ExtraProviderKeys, deps: IntegrationDeps, doubles: DoubleOptions = {}): Integrations {
  const faked = (vendor: Vendor) => config.doubles === true || (Array.isArray(config.doubles) && config.doubles.includes(vendor));
  return {
    llm: faked("llm") ? createLlmDouble(config, deps, doubles.llm) : createLlm(config, deps),
    fal: faked("fal") ? createFalDouble(config, deps, doubles.fal) : createFal(config, deps),
    firecrawl: faked("firecrawl") ? createFirecrawlDouble(config, deps) : createFirecrawl(config, deps),
    pano: faked("pano") ? createPanoDouble(config, deps) : createPano(config, deps),
    memory: faked("memory") ? createMemoryDouble(config, deps) : createMemory(config, deps),
    judge: faked("brox") ? createJudgeDouble(config, deps) : createJudge(config, deps),
  };
}
