import "server-only";
import { AdvancedSettings, CampaignPlan, BuyerBrief, AudienceTargeting, Platform, type AdFormat } from "@marketone/core";
import { must, ok, type Db, type Json, type Row } from "@marketone/core/db";
import type { Integrations } from "@marketone/integrations";
import type { RuleRow } from "@marketone/connectors";
import type { FontLoader, PlacedImageRenderer, PlacedVideoRenderer } from "@marketone/renderer";
import { brandContext } from "@/server/brand/context.ts";
import { rulesFor } from "@/server/connectors.ts";
import { serviceDb } from "@/server/db.ts";
import { memo } from "@/server/memo.ts";
import { factsAbout } from "./material.ts";
import { generationSettings, type GenerationSettings } from "./settings.ts";
import { warmFirst } from "./warm.ts";

/** Everything the pipelines touch from outside, passed in so tests can swap any of it. */
export interface GenDeps {
  db: Db; ai: Integrations; image: PlacedImageRenderer; video: PlacedVideoRenderer; fonts: FontLoader;
  /** Set when fal can reach this server; without it the jobs are checked on a timer. */
  falWebhookUrl: string | null;
}

export interface Group { row: Row<"audience_groups">; brief: BuyerBrief; targeting: AudienceTargeting }
export interface GenContext {
  workspace: Row<"workspaces">; campaign: Row<"campaigns">; plan: CampaignPlan; settings: GenerationSettings; capUsd: number;
  brand: Awaited<ReturnType<typeof brandContext>>; groups: Group[]; platforms: Platform[]; platformRows: Row<"platforms">[]; platformFormats: Partial<Record<Platform, AdFormat[]>>;
  rules: Partial<Record<Platform, RuleRow[]>>; frameworks: Row<"frameworks">[]; playbook: Row<"playbooks"> | null; banned: Row<"banned_phrases">[];
  goal: Row<"goals">; sector: Row<"sectors"> | null; special: Row<"special_categories">[]; product: Row<"products"> | null; photos: Row<"brand_assets">[];
}

const contexts = memo<GenContext>(15_000, 50);
export const forgetContext = (campaignId: string) => contexts.delete(campaignId);

/** Steps run one at a time in separate requests, so each one reads what it needs here instead of passing it along. */
export function loadContext(deps: Pick<GenDeps, "db">, campaignId: string): Promise<GenContext> {
  return contexts.get(campaignId, () => read(deps.db, campaignId));
}

async function read(db: Db, campaignId: string): Promise<GenContext> {
  const campaign = must(await db.from("campaigns").select("*").eq("id", campaignId).maybeSingle());
  const plan = CampaignPlan.parse(campaign.plan);
  const [workspace, brand, groups, chosen, platformRows, frameworks, playbooks, banned, goal, photos] = await Promise.all([
    db.from("workspaces").select("*").eq("id", campaign.workspace_id).single().then(must),
    brandContext(campaign.workspace_id, campaign.brand_id),
    db.from("audience_groups").select("*").eq("campaign_id", campaignId).eq("status", "active").order("position").then(ok),
    db.from("campaign_platforms").select("platform, formats, status").eq("campaign_id", campaignId).then(ok),
    db.from("platforms").select("*").order("launch_order").then(ok),
    db.from("frameworks").select("*").eq("enabled", true).order("key").then(ok),
    db.from("playbooks").select("*").eq("enabled", true).order("key").then(ok),
    db.from("banned_phrases").select("*").or(`workspace_id.is.null,workspace_id.eq.${campaign.workspace_id}`).then(ok),
    db.from("goals").select("*").eq("key", campaign.goal).single().then(must),
    db.from("brand_assets").select("*").eq("brand_id", campaign.brand_id).eq("usable", true).eq("consent", true).not("storage_path", "is", null).order("created_at").then(ok),
  ]);
  const planned = chosen?.filter((p) => p.status !== "excluded") ?? [];
  const platforms = (planned.length ? planned.map((p) => Platform.parse(p.platform)) : plan.platforms.map((p) => p.platform))
    .sort((a, b) => Platform.options.indexOf(a) - Platform.options.indexOf(b));
  const formats: GenContext["platformFormats"] = {};
  for (const p of platforms) formats[p] = (planned.find((c) => c.platform === p)?.formats as AdFormat[] | undefined)?.filter(Boolean) ?? plan.platforms.find((x) => x.platform === p)?.formats ?? plan.formats;
  const ruleSets = await Promise.all(platforms.map((p) => rulesFor(p)));
  const sector = brand.card?.sector ? ok(await db.from("sectors").select("*").eq("key", brand.card.sector).maybeSingle()) : null;
  const specialKeys = (brand.brand.answers as { specialCategories?: string[] | null } | null)?.specialCategories ?? [];
  const special = specialKeys.length ? ok(await db.from("special_categories").select("*").in("key", specialKeys)) ?? [] : [];
  const settings = generationSettings(workspace, plan.size);
  const productId = campaign.product_id ?? plan.promoted.productId ?? null, product = brand.products.find((p) => p.id === productId) ?? null;
  return {
    workspace, campaign, plan, settings, capUsd: capOf(workspace, campaign, settings), brand: { ...brand, facts: factsAbout(brand.facts, product) }, platforms, platformRows: platformRows ?? [], platformFormats: formats,
    groups: (groups ?? []).map(toGroup), rules: Object.fromEntries(platforms.map((p, i) => [p, ruleSets[i] ?? []])), frameworks: frameworks ?? [],
    playbook: pickPlaybook(playbooks ?? [], brand.brand.positioning, campaign.goal), banned: banned ?? [], goal, sector, special,
    product, photos: photos ?? [],
  };
}

const toGroup = (row: Row<"audience_groups">): Group => ({ row, brief: BuyerBrief.parse(row.brief), targeting: AudienceTargeting.parse(row.targeting) });

const num = (json: Json | null, key: string) => {
  const v = json && typeof json === "object" && !Array.isArray(json) ? json[key] : null;
  return typeof v === "number" && v > 0 ? v : null;
};
/** Same order the spending check uses: the campaign's own limit, then the workspace's, then the size of the campaign. */
export const capOf = (workspace: Pick<Row<"workspaces">, "settings">, campaign: Pick<Row<"campaigns">, "advanced">, settings: GenerationSettings): number =>
  num(campaign.advanced, "generationCapUsd") ?? num(workspace.settings, "campaignGenerationCapUsd") ?? settings.campaignCapUsd;

/** The playbook whose conditions fit best; one that names this goal wins over one that only fits the kind of business. */
export function pickPlaybook(rows: Row<"playbooks">[], positioning: Json | null, goal: string): Row<"playbooks"> | null {
  const model = positioning && typeof positioning === "object" && !Array.isArray(positioning) ? positioning.businessModel : null;
  let best: { row: Row<"playbooks">; score: number } | null = null;
  for (const row of rows) {
    const m = (row.match ?? {}) as { businessModel?: string[]; goals?: string[] };
    if (m.businessModel?.length && !m.businessModel.includes(String(model))) continue;
    if (m.goals?.length && !m.goals.includes(goal)) continue;
    const score = (m.businessModel?.length ? 2 : 0) + (m.goals?.length ? 1 : 0);
    if (!best || score > best.score) best = { row, score };
  }
  return best?.row ?? rows.find((r) => Object.keys((r.match ?? {}) as object).length === 0) ?? null;
}

export function groupOf(ctx: GenContext, groupId: string): Group {
  const g = ctx.groups.find((x) => x.row.id === groupId);
  if (!g) throw new Error("This audience group is no longer part of the campaign");
  return g;
}

export async function genDeps(workspaceId: string): Promise<GenDeps> {
  const [{ integrationsFor }, renderer, { serverEnv }] = await Promise.all([import("@/server/integrations.ts"), import("@marketone/renderer"), import("@/env.ts")]);
  const ai = await integrationsFor(workspaceId), stand = serverEnv().INTEGRATION_DOUBLES;
  const url = new URL(serverEnv().NEXT_PUBLIC_APP_URL);
  const reachable = url.protocol === "https:" && !/^(localhost|127\.|10\.|192\.168\.)/.test(url.hostname);
  return {
    db: serviceDb(), ai: stand === true || (Array.isArray(stand) && stand.includes("llm")) ? { ...ai, llm: await rehearsing(workspaceId) } : { ...ai, llm: warmFirst(ai.llm) }, ...shared(renderer),
    falWebhookUrl: reachable ? new URL("/api/webhooks/fal", url).toString() : null,
  };
}
/** Used only when INTEGRATION_DOUBLES stands in for the language model, so never with a real one. */
async function rehearsing(workspaceId: string): Promise<Integrations["llm"]> {
  const [{ createLlmDouble }, { createDeps }, { rehearsal }] = await Promise.all([import("@marketone/integrations"), import("@/server/deps.ts"), import("./rehearsal.ts")]);
  return createLlmDouble({ llmProvider: "anthropic", memoryUrl: "", memoryToken: "", broxUrl: "", broxToken: "", doubles: ["llm"] }, createDeps(workspaceId), { overrides: rehearsal });
}
let tools: Pick<GenDeps, "image" | "video" | "fonts"> | null = null;
const shared = (r: typeof import("@marketone/renderer")) => (tools ??= { image: r.createImageRenderer(), video: r.createVideoRenderer(), fonts: r.createFontLoader() });

export const advancedOf = (campaign: Row<"campaigns">) => AdvancedSettings.safeParse(campaign.advanced).data ?? {};
