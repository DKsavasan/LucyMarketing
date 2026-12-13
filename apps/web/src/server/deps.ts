import "server-only";
import { ModelRegistryRow, type ModelTask } from "@marketone/core";
import type { Json } from "@marketone/core/db";
import { IntegrationError, type CallContext, type IntegrationDeps, type PromptTemplate, type UsageRecord, type Vendor } from "@marketone/integrations";
import { ok, serviceDb } from "./db.ts";
import { memo } from "./memo.ts";
import { cached } from "./reference.ts";
import { reportError } from "./report.ts";
import { rpc } from "./rpc.ts";
import { budgetError, checkSiteBudget, money, unitPrice } from "./spending.ts";

const setupError = (message: string) => new IntegrationError({ vendor: "llm", kind: "not_configured", message, plain: "A part of the app is not set up yet. Ask the person who runs it to check the admin page.", retryable: false });

/** A failed write here must not fail the paid call it describes, so it is reported instead of thrown. */
async function recordUsage(u: UsageRecord): Promise<void> {
  const save = (about: { workspace_id: string | null; campaign_id: string | null; ad_id: string | null }) => serviceDb().from("usage_costs").insert({
    ...about, vendor: u.vendor, task: u.task, model_id: u.modelId, units: u.units, cost_usd: u.costUsd, latency_ms: Math.round(u.latencyMs), cached: u.cached, ok: u.ok, error: u.error ?? null,
  });
  let { error } = await save({ workspace_id: u.workspaceId, campaign_id: u.campaignId ?? null, ad_id: u.adId ?? null });
  // The ad, the campaign or the whole workspace was deleted while this ran. It was paid for all the same, so it still counts
  if (error?.code === "23503") ({ error } = await save({ workspace_id: u.workspaceId, campaign_id: null, ad_id: null }));
  if (error?.code === "23503") ({ error } = await save({ workspace_id: null, campaign_id: null, ad_id: null }));
  if (error) reportError(new Error(`usage_costs: ${error.message}`), "record usage", { vendor: u.vendor });
}

/** Three caps: what the whole site may spend today, what the workspace may spend this month, and what one campaign may spend in total when that cap is set. */
async function assertBudget(ctx: CallContext): Promise<void> {
  const most = await checkSiteBudget();
  if (!ctx.workspaceId) return;
  const db = serviceDb();
  const [workspace, campaign, spent] = await Promise.all([
    db.from("workspaces").select("monthly_generation_cap_usd, settings").eq("id", ctx.workspaceId).maybeSingle().then(ok),
    ctx.campaignId ? db.from("campaigns").select("advanced").eq("id", ctx.campaignId).maybeSingle().then(ok) : null,
    rpc("generation_spend", { p_workspace: ctx.workspaceId, p_campaign: ctx.campaignId ?? null }),
  ]);
  if (!workspace) throw new Error("Budget check: workspace not found");
  const monthly = Math.min(Number(workspace.monthly_generation_cap_usd), most);
  const { workspace_month = 0, campaign_total = 0 } = spent[0] ?? {};
  if (Number(workspace_month) >= monthly) throw budgetError(`This workspace has reached its ${money(monthly)} limit for making ads this month. ${monthly < most ? "An owner or admin can raise it in Settings." : "It starts again on the 1st."}`);
  const campaignCap = capFrom(campaign?.advanced, "generationCapUsd") ?? capFrom(workspace.settings, "campaignGenerationCapUsd");
  if (ctx.campaignId && campaignCap !== null && Number(campaign_total) >= campaignCap) throw budgetError(`This campaign has reached its ${money(campaignCap)} limit for making ads. Raise the limit in settings to carry on.`);
}

function capFrom(json: Json | undefined, key: string): number | null {
  const v = json && typeof json === "object" && !Array.isArray(json) ? json[key] : null;
  return typeof v === "number" && v > 0 ? v : null;
}

const replay = memo<boolean>(10_000);
/** In replay mode stored answers are used whatever their age, so a demo can run from an earlier real run. */
function inReplay(workspaceId: string | null): Promise<boolean> {
  if (!workspaceId) return Promise.resolve(false);
  return replay.get(workspaceId, async () => ok(await serviceDb().from("demo_settings").select("replay_mode").eq("workspace_id", workspaceId).maybeSingle())?.replay_mode ?? false);
}

function getModel(task: ModelTask): Promise<ModelRegistryRow> {
  return cached(`model:${task}`, async () => {
    const r = ok(await serviceDb().from("model_registry").select("*").eq("task", task).maybeSingle());
    if (!r?.enabled) throw setupError(`model_registry has no enabled row for ${task}`);
    return ModelRegistryRow.parse({
      task: r.task, provider: r.provider, modelId: r.model_id, params: r.params, price: r.price,
      fallbackProvider: r.fallback_provider, fallbackModelId: r.fallback_model_id, fallbackParams: r.fallback_params, enabled: r.enabled,
    });
  });
}

function getPrompt(key: string): Promise<PromptTemplate> {
  return cached(`prompt:${key}`, async () => {
    const r = ok(await serviceDb().from("prompt_templates").select("key, version, task, system, template").eq("key", key).eq("active", true).maybeSingle());
    if (!r) throw setupError(`prompt_templates has no active row for ${key}`);
    return { ...r, task: r.task as ModelTask };
  });
}

/** Everything the integration clients need from the app, backed by the database. */
export function createDeps(workspaceId: string | null): IntegrationDeps {
  return {
    recordUsage,
    assertBudget,
    unitPrice,
    cache: {
      async get(key) {
        const r = ok(await serviceDb().from("integration_cache").select("response, expires_at").eq("key", key).maybeSingle());
        if (!r) return null;
        const fresh = r.expires_at === null || new Date(r.expires_at).getTime() > Date.now();
        return fresh || (await inReplay(workspaceId)) ? r.response : null;
      },
      async set(key: string, vendor: Vendor, value: unknown, ttlSeconds: number | null) {
        const { error } = await serviceDb().from("integration_cache").upsert({
          key, vendor, response: value as NonNullable<Json>, expires_at: ttlSeconds === null ? null : new Date(Date.now() + ttlSeconds * 1000).toISOString(), created_at: new Date().toISOString(),
        });
        if (error) reportError(new Error(`integration_cache: ${error.message}`), "cache write", { vendor });
      },
    },
    models: { get: getModel },
    prompts: { get: getPrompt },
  };
}
