import "server-only";
import { Goal, type Platform } from "@marketone/core";
import type { Db, Row } from "@marketone/core/db";
import { answersOf } from "@/server/brand/context.ts";
import { sourceFor } from "@/server/clock.ts";
import { must, serviceDb } from "@/server/db.ts";
import { signedUrls } from "@/server/media.ts";
import { goalRows } from "@/server/results/reference.ts";
import { advancedChoices, advancedOptions, type AdvancedInput, type AdvancedOption } from "./advanced.ts";
import { computePlan } from "./compute.ts";
import { costOfPlan, loadCostInputs, type CostInputs } from "./cost.ts";
import { canEdit } from "./edit.ts";
import type { CostEstimate } from "./estimate.ts";
import { loadPlanInputs, workspaceToday } from "./inputs.ts";
import { draftOf, loadSaved, stateOf } from "./save.ts";
import { buildSuggestions, readGaps, readPositioning, type Suggestion } from "./suggestions.ts";
import type { PlanInputs, PlanState } from "./types.ts";

/* ---------- The plan screen ---------- */

export interface PlanScreen {
  campaign: { id: string; name: string; status: Row<"campaigns">["status"]; request: string | null; error: string | null; isExample: boolean; isTemplate: boolean; updatedAt: string };
  /** "all": everything can change. "some": ads exist, so only name, budget, dates, shares, platforms, target and landing page. "none": read only. */
  editable: "all" | "some" | "none";
  /** Null while the plan is being made or when making it failed. */
  plan: {
    state: PlanState;
    /** Hand this to previewPlan together with `state` to work out a change in the browser. */
    inputs: PlanInputs;
    cost: CostEstimate; costInputs: CostInputs;
    advanced: { options: AdvancedOption[]; chosen: AdvancedInput; generationCapUsd: number | null };
  } | null;
  /** Saved audiences that are not in the plan yet. */
  personas: { id: string; name: string; description: string }[];
  products: { id: string; name: string; kind: string; priceText: string | null; url: string | null }[];
}

export async function planScreenFor(workspace: Pick<Row<"workspaces">, "id" | "settings" | "monthly_generation_cap_usd">, campaignId: string, db: Db = serviceDb()): Promise<PlanScreen> {
  const { campaign, saved } = await loadSaved(workspace.id, campaignId, db), editable = canEdit(campaign.status);
  const [personas, products, plan] = await Promise.all([
    db.from("personas").select("id, name, description").eq("brand_id", campaign.brand_id).eq("workspace_id", workspace.id).eq("active", true).order("created_at").order("id").then(must),
    db.from("products").select("id, name, kind, price_text, url").eq("brand_id", campaign.brand_id).eq("workspace_id", workspace.id).eq("active", true).order("best_seller", { ascending: false }).order("name").limit(200).then(must),
    saved && campaign.status !== "planning" ? (async (): Promise<PlanScreen["plan"]> => {
      const [inputs, costInputs, options] = await Promise.all([loadPlanInputs({ workspaceId: workspace.id, brandId: campaign.brand_id, currency: campaign.currency }), loadCostInputs(workspace, campaign), advancedOptions(Goal.parse(campaign.goal))]);
      // Worked out again while it can still change, so a platform connected a minute ago shows up
      const state = editable === "none" ? stateOf(saved) : computePlan(draftOf(saved), inputs);
      const cap = (campaign.advanced as { generationCapUsd?: unknown } | null)?.generationCapUsd;
      return { state, inputs, costInputs, cost: costOfPlan(state.plan, costInputs), advanced: { options: options.filter((x) => state.plan.platforms.some((p) => p.platform === x.platform)), chosen: advancedChoices(campaign.advanced), generationCapUsd: typeof cap === "number" ? cap : null } };
    })() : null,
  ]);
  const used = new Set(saved?.plan.groups.map((g) => g.personaId));
  return {
    campaign: { id: campaign.id, name: campaign.name, status: campaign.status, request: campaign.request_text, error: campaign.error, isExample: campaign.is_history, isTemplate: campaign.is_template, updatedAt: campaign.updated_at },
    editable, plan, personas: personas.filter((p) => !used.has(p.id)), products: products.map((p) => ({ id: p.id, name: p.name, kind: p.kind, priceText: p.price_text, url: p.url })),
  };
}

/* ---------- New campaign ---------- */

export interface NewCampaign {
  suggestions: (Suggestion & { imageUrl: string | null })[];
  goals: { key: Goal; label: string; description: string }[];
  products: { id: string; name: string; kind: string; priceText: string | null; bestSeller: boolean }[];
  /** Platforms that are ready to publish on. Empty means ads can be made but not published yet. */
  connected: Platform[];
  currency: string;
}

export async function newCampaignFor(workspace: Pick<Row<"workspaces">, "id" | "timezone" | "currency">, brand: Row<"brands">, connected: Platform[], db: Db = serviceDb()): Promise<NewCampaign> {
  const mine = { workspace_id: workspace.id, brand_id: brand.id }, branch = (await sourceFor(workspace.id)) === "live" ? "main" : "demo";
  const [goals, products, photos, facts, lessons, campaigns, today] = await Promise.all([
    goalRows(), db.from("products").select("*").match({ ...mine, active: true }).order("best_seller", { ascending: false }).order("created_at").limit(100).then(must),
    db.from("brand_assets").select("id, product_id, storage_path").match({ ...mine, usable: true }).eq("consent", true).not("storage_path", "is", null).in("kind", ["product_photo", "product_cutout", "photo"]).order("created_at").limit(200).then(must),
    db.from("facts").select("id, kind, text, product_id, active, rating").match({ ...mine, active: true }).order("created_at").limit(300).then(must),
    db.from("lessons").select("id, text, effect, created_at").match({ ...mine, enabled: true, branch }).order("created_at", { ascending: false }).limit(20).then(must),
    db.from("campaigns").select("status, product_id").match({ ...mine, is_template: false }).not("product_id", "is", null).limit(500).then(must), workspaceToday(workspace),
  ]);
  const answers = answersOf(brand), positioning = readPositioning(brand.positioning), open = new Set(["planning", "plan_ready", "generating", "review", "publishing", "live"]);
  const country = answers.locations?.countries?.[0] ?? (brand.card as { countries?: string[] } | null)?.countries?.[0] ?? "";
  const suggestions = buildSuggestions({
    today, southern: SOUTHERN.has(country.toUpperCase()), defaultGoal: answers.win ?? positioning.likelyGoals?.[0] ?? "sales", products, photos: photos.map((p) => ({ id: p.id, productId: p.product_id })), facts, seasonality: positioning.seasonality ?? [],
    gaps: readGaps(brand.market_map), lessons, busyProductIds: campaigns.filter((c) => open.has(c.status)).map((c) => c.product_id!), advertisedProductIds: campaigns.map((c) => c.product_id!),
  });
  const pathOf = (id: string | null) => photos.find((p) => p.id === id)?.storage_path ?? null, urls = await signedUrls(suggestions.map((s) => pathOf(s.imageAssetId)));
  return {
    suggestions: suggestions.map((s) => ({ ...s, imageUrl: urls[pathOf(s.imageAssetId) ?? ""] ?? null })), goals: goals.map((g) => ({ key: g.key as Goal, label: g.label, description: g.description })),
    products: products.map((p) => ({ id: p.id, name: p.name, kind: p.kind, priceText: p.price_text, bestSeller: p.best_seller })), connected, currency: workspace.currency,
  };
}
/** Countries where summer is around December. */
const SOUTHERN = new Set(["AU", "NZ", "ZA", "AR", "CL", "UY", "PY", "BO", "BW", "NA", "ZW", "MZ", "MG", "LS", "SZ", "FJ", "MU", "BR", "PE"]);
