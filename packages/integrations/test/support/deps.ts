import type { IntegrationConfig, IntegrationDeps, UsageRecord } from "../../src/types.ts";

export interface TestDeps extends IntegrationDeps { usage: UsageRecord[]; store: Map<string, { value: unknown; ttl: number | null }> }

export function webDeps(): TestDeps {
  const usage: UsageRecord[] = [];
  const store: TestDeps["store"] = new Map();
  return {
    usage, store,
    recordUsage: async (r) => { usage.push(r); },
    cache: { get: async (k) => structuredClone(store.get(k)?.value ?? null), set: async (k, _v, value, ttl) => { store.set(k, { value: structuredClone(value), ttl }); } },
    models: { get: async () => { throw new Error("not used"); } },
    prompts: { get: async () => { throw new Error("not used"); } },
  };
}

export const webConfig = (over: Partial<IntegrationConfig> = {}): IntegrationConfig => ({ llmProvider: "none", memoryUrl: "", memoryToken: "memory-token", broxUrl: "", broxToken: "brox-token", ...over });
export const ctx = { workspaceId: "ws1" };
