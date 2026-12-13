import "server-only";
import { dateInZone, Goal, PLATFORMS, type Platform } from "@marketone/core";
import type { Db, Row } from "@marketone/core/db";
import { answersOf } from "@/server/brand/context.ts";
import { planPhotos, type PlanPhotos } from "@/server/brand/photo-state.ts";
import { sourceFor } from "@/server/clock.ts";
import { must, serviceDb } from "@/server/db.ts";
import { signedUrls } from "@/server/media.ts";
import { goalRows } from "@/server/results/reference.ts";
import { asObject } from "@/server/results/util.ts";
import { advancedChoices, advancedOptions, type AdvancedInput, type AdvancedOption } from "./advanced.ts";
import { computePlan } from "./compute.ts";
import { costOfPlan, loadCostInputs, type CostInputs } from "./cost.ts";
import { canEdit } from "./edit.ts";
import type { CostEstimate } from "./estimate.ts";
import { convert, type UsdRates } from "./fx.ts";
import { currentRates, loadPlanInputs, workspaceToday } from "./inputs.ts";
import { draftOf, loadSaved, stateOf, type SavedPlan } from "./save.ts";
import { buildSuggestions, readGaps, readPositioning, type Suggestion } from "./suggestions.ts";
import type { PlanInputs, PlanState } from "./types.ts";

/* ---------- The plan screen ---------- */

export interface PlanScreen {
  campaign: { id: string; name: string; status: Row<"campaigns">["status"]; request: string | null; error: string | null; isExample: boolean; isTemplate: boolean; updatedAt: string };
  /** "all": everything can change. "some": ads exist, so only name, budget, dates, shares, platforms, target and landing page. "none": read only. */
  editable: "all" | "some" | "none";
  /** What the campaign may spend today, in all and a day, when either was changed while it ran. The plan keeps the amounts it was made for. */
  budgetNow: { total: number; perDay: number; /** YYYY-MM-DD */ changedOn: string | null } | null;
  /** Platforms that were left out after the campaign was sent, and what was planned before that. The plan is already without them. */
  leftOutLater: { platforms: Platform[]; planned: number } | null;
  /** Null while the plan is being made or when making it failed. */
  plan: {
    state: PlanState;
    /** Hand this to previewPlan together with `state` to work out a change in the browser. */
    inputs: PlanInputs;
    cost: CostEstimate; costInputs: CostInputs;
    /** One US dollar in the campaign's currency, to say roughly what making the ads costs there. Null when it is the dollar, or when there is no rate. */
    usdRate: number | null;
    advanced: { options: AdvancedOption[]; chosen: AdvancedInput; generationCapUsd: number | null };
  } | null;
  /** Where the person signed up from, when their browser said. A guess to start from, never used without asking. */
  homeCountry: string | null;
  /** Saved audiences that are not in the plan yet. */
  personas: { id: string; name: string; description: string }[];
  products: { id: string; name: string; kind: string; priceText: string | null; url: string | null }[];
  /** The photos of the product the ads are for. Null once ads exist, and when nobody could photograph what is advertised. */
  photos: PlanPhotos | null;
}

export async function planScreenFor(workspace: Pick<Row<"workspaces">, "id" | "settings" | "monthly_generation_cap_usd" | "timezone">, campaignId: string, db: Db = serviceDb()): Promise<PlanScreen> {
  const { campaign, saved } = await loadSaved(workspace.id, campaignId, db), editable = canEdit(campaign.status);
  const productId = saved?.plan.promoted.productId;
  const [personas, products, plan, photos] = await Promise.all([
    db.from("personas").select("id, name, description").eq("brand_id", campaign.brand_id).eq("workspace_id", workspace.id).eq("active", true).order("created_at").order("id").then(must),
    db.from("products").select("id, name, kind, price_text, url").eq("brand_id", campaign.brand_id).eq("workspace_id", workspace.id).eq("active", true).order("best_seller", { ascending: false }).order("name").limit(200).then(must),
    saved && campaign.status !== "planning" ? (async (): Promise<PlanScreen["plan"]> => {
      const [inputs, costInputs, rates, options] = await Promise.all([loadPlanInputs({ workspaceId: workspace.id, brandId: campaign.brand_id, currency: campaign.currency }), loadCostInputs(workspace, campaign), currentRates(), advancedOptions(Goal.parse(campaign.goal))]);
      // Worked out again while it can still change, so a platform connected a minute ago shows up
      const state = editable === "none" ? stateOf(saved) : computePlan(draftOf(saved), inputs);
      const cap = (campaign.advanced as { generationCapUsd?: unknown } | null)?.generationCapUsd;
      return { state, inputs, costInputs, cost: costOfPlan(state.plan, costInputs), usdRate: campaign.currency === "USD" ? null : convert(1, "USD", campaign.currency, rates), advanced: { options: options.filter((x) => state.plan.platforms.some((p) => p.platform === x.platform)), chosen: advancedChoices(campaign.advanced), generationCapUsd: typeof cap === "number" ? cap : null } };
    })() : null,
    productId && editable === "all" && !campaign.is_template ? planPhotos({ workspaceId: workspace.id, brandId: campaign.brand_id, productId }) : null,
  ]);
  const used = new Set(saved?.plan.groups.map((g) => g.personaId));
  const home = asObject(workspace.settings).country;
  return {
    homeCountry: typeof home === "string" && /^[A-Z]{2}$/.test(home) ? home : null,
    campaign: { id: campaign.id, name: campaign.name, status: campaign.status, request: campaign.request_text, error: campaign.error, isExample: campaign.is_history, isTemplate: campaign.is_template, updatedAt: campaign.updated_at },
    editable, budgetNow: editable === "none" && saved ? changedBudget(saved, workspace.timezone) : null, leftOutLater: saved ? leftOutLater(saved) : null, plan, personas: personas.filter((p) => !used.has(p.id)), products: products.map((p) => ({ id: p.id, name: p.name, kind: p.kind, priceText: p.price_text, url: p.url })), photos,
  };
}

function leftOutLater({ campaign, plan }: SavedPlan): PlanScreen["leftOutLater"] {
  const left = asObject(asObject(campaign.advanced).leftOut), names = new Set<unknown>(Array.isArray(left.platforms) ? left.platforms : []);
  const platforms = PLATFORMS.filter((p) => names.has(p) && !plan.platforms.some((x) => x.platform === p));
  return platforms.length && typeof left.planned === "number" && left.planned > plan.totalBudget ? { platforms, planned: left.planned } : null;
}

function changedBudget({ campaign, plan: { totalBudget: planned, platforms }, split }: SavedPlan, timeZone: string): PlanScreen["budgetNow"] {
  const total = campaign.total_budget === null ? planned : Number(campaign.total_budget), perDay = split.reduce((n, s) => n + s.dailyBudget, 0), plannedDaily = platforms.reduce((n, p) => n + p.dailyBudget, 0);
  const at = Date.parse(String(asObject(asObject(campaign.advanced).budgetFrom).at ?? ""));
  // A daily budget can go up or down inside the same total. Small differences are only rounding
  if (Math.abs(total - planned) < 0.005 && (Number.isNaN(at) || Math.abs(perDay - plannedDaily) < 0.02 * plannedDaily)) return null;
  return { total, perDay, changedOn: Number.isNaN(at) ? null : dateInZone(new Date(at), timeZone || "UTC") };
}

/* ---------- New campaign ---------- */

export interface NewCampaign {
  suggestions: (Suggestion & { imageUrl: string | null })[];
  goals: { key: Goal; label: string; description: string }[];
  products: { id: string; name: string; kind: string; priceText: string | null; bestSeller: boolean }[];
  /** Platforms that are ready to publish on. Empty means ads can be made but not published yet. */
  connected: Platform[];
  currency: string;
  /** So the page can say what a budget typed in another currency comes to. */
  rates: UsdRates;
}

export async function newCampaignFor(workspace: Pick<Row<"workspaces">, "id" | "timezone" | "currency">, brand: Row<"brands">, connected: Platform[], db: Db = serviceDb()): Promise<NewCampaign> {
  const mine = { workspace_id: workspace.id, brand_id: brand.id }, branch = (await sourceFor(workspace.id)) === "live" ? "main" : "demo";
  const [goals, products, photos, facts, lessons, campaigns, today, examples, rates] = await Promise.all([
    goalRows(), db.from("products").select("*").match({ ...mine, active: true }).order("best_seller", { ascending: false }).order("created_at").limit(100).then(must),
    db.from("brand_assets").select("id, product_id, storage_path").match({ ...mine, usable: true }).eq("consent", true).not("storage_path", "is", null).in("kind", ["product_photo", "product_cutout", "photo"]).order("created_at").limit(200).then(must),
    db.from("facts").select("id, kind, text, product_id, active, rating").match({ ...mine, active: true }).order("created_at").limit(300).then(must),
    db.from("lessons").select("id, text, effect, created_at, campaign_id").match({ ...mine, enabled: true, branch }).order("created_at", { ascending: false }).limit(20).then(must),
    db.from("campaigns").select("status, product_id").match({ ...mine, is_template: false }).not("product_id", "is", null).limit(500).then(must), workspaceToday(workspace),
    db.from("campaigns").select("id").match({ ...mine, is_history: true }).limit(200).then(must), currentRates(),
  ]);
  const answers = answersOf(brand), positioning = readPositioning(brand.positioning), open = new Set(["planning", "plan_ready", "generating", "review", "publishing", "live"]);
  const country = answers.locations?.countries?.[0] ?? (brand.card as { countries?: string[] } | null)?.countries?.[0] ?? "";
  const suggestions = buildSuggestions({
    today, southern: SOUTHERN.has(country.toUpperCase()), defaultGoal: answers.win ?? positioning.likelyGoals?.[0] ?? "sales", products, photos: photos.map((p) => ({ id: p.id, productId: p.product_id })), facts, seasonality: positioning.seasonality ?? [],
    gaps: readGaps(brand.market_map), lessons: lessons.map((l) => ({ ...l, example: examples.some((c) => c.id === l.campaign_id) })), busyProductIds: campaigns.filter((c) => open.has(c.status)).map((c) => c.product_id!), advertisedProductIds: campaigns.map((c) => c.product_id!),
  });
  const pathOf = (id: string | null) => photos.find((p) => p.id === id)?.storage_path ?? null, urls = await signedUrls(suggestions.map((s) => pathOf(s.imageAssetId)));
  // An idea without its own photo is shown with one of the brand's general ones, each used once. Only here: the ads choose their own
  const spare = photos.filter((p) => p.product_id === null).slice(0, suggestions.length), loose = Object.values(await signedUrls(spare.map((p) => p.storage_path))).filter((u): u is string => !!u);
  return {
    suggestions: suggestions.map((s) => ({ ...s, imageUrl: urls[pathOf(s.imageAssetId) ?? ""] ?? loose.shift() ?? null })), goals: goals.map((g) => ({ key: g.key as Goal, label: g.label, description: g.description })),
    products: products.map((p) => ({ id: p.id, name: p.name, kind: p.kind, priceText: p.price_text, bestSeller: p.best_seller })), connected, currency: workspace.currency, rates,
  };
}
/** Countries where summer is around December. */
const SOUTHERN = new Set(["AU", "NZ", "ZA", "AR", "CL", "UY", "PY", "BO", "BW", "NA", "ZW", "MZ", "MG", "LS", "SZ", "FJ", "MU", "BR", "PE"]);
