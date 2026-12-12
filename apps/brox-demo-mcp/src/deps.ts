import { ModelRegistryRow, type ModelTask } from "@marketone/core";
import { ok, type Db, type Json } from "@marketone/core/db";
import { IntegrationError, type IntegrationDeps, type PromptTemplate } from "@marketone/integrations";
import type { Log } from "./types.ts";

const TTL_MS = 60_000;
const setupError = (message: string) => new IntegrationError({ vendor: "llm", kind: "not_configured", message, plain: "The audience test is not set up yet.", retryable: false });

/** What the language model client needs, read from the app's own tables. */
export function createDeps(db: Db, log: Log): IntegrationDeps {
  const kept = new Map<string, { at: number; value: Promise<unknown> }>();
  const keep = <T>(key: string, load: () => Promise<T>): Promise<T> => {
    const hit = kept.get(key);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.value as Promise<T>;
    const value = load();
    kept.set(key, { at: Date.now(), value });
    value.catch(() => kept.delete(key));
    return value;
  };

  return {
    /** A failed write must not fail the paid call it describes. */
    async recordUsage(u) {
      const { error } = await db.from("usage_costs").insert({
        workspace_id: u.workspaceId, campaign_id: u.campaignId ?? null, ad_id: u.adId ?? null, vendor: u.vendor, task: u.task, model_id: u.modelId, units: u.units,
        cost_usd: u.costUsd, latency_ms: Math.round(u.latencyMs), cached: u.cached, ok: u.ok, error: u.error ?? null,
      });
      if (error) log("usage_not_saved", { reason: error.message });
    },
    cache: {
      async get(key) {
        const r = ok(await db.from("integration_cache").select("response, expires_at").eq("key", key).maybeSingle());
        return r && (r.expires_at === null || new Date(r.expires_at).getTime() > Date.now()) ? r.response : null;
      },
      async set(key, vendor, value, ttlSeconds) {
        const now = Date.now();
        const { error } = await db.from("integration_cache").upsert({ key, vendor, response: value as NonNullable<Json>, expires_at: ttlSeconds === null ? null : new Date(now + ttlSeconds * 1000).toISOString(), created_at: new Date(now).toISOString() });
        if (error) log("cache_not_saved", { reason: error.message });
      },
    },
    models: {
      get: (task: ModelTask) => keep(`model:${task}`, async () => {
        const r = ok(await db.from("model_registry").select("*").eq("task", task).maybeSingle());
        if (!r?.enabled) throw setupError(`model_registry has no enabled row for ${task}`);
        return ModelRegistryRow.parse({ task: r.task, provider: r.provider, modelId: r.model_id, params: r.params, price: r.price, fallbackProvider: r.fallback_provider, fallbackModelId: r.fallback_model_id, fallbackParams: r.fallback_params, enabled: r.enabled });
      }),
    },
    prompts: {
      get: (key) => keep(`prompt:${key}`, async (): Promise<PromptTemplate> => {
        const r = ok(await db.from("prompt_templates").select("key, version, task, system, template").eq("key", key).eq("active", true).maybeSingle());
        if (!r) throw setupError(`prompt_templates has no active row for ${key}`);
        return { ...r, task: r.task as ModelTask };
      }),
    },
  };
}
