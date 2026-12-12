import { randomUUID } from "node:crypto";
import sharp from "sharp";
import type { AdFormat, Platform } from "@marketone/core";
import { must, ok, type Json } from "@marketone/core/db";
import { createIntegrations, IntegrationError, type FalSubmitInput, type Integrations, type LlmDoubleCall } from "@marketone/integrations";
import { createFontLoader } from "@marketone/renderer";
import { ASPECT_PIXELS } from "@marketone/core";
import { createDeps } from "@/server/deps.ts";
import type { GenDeps } from "@/server/generation/context.ts";
import { putMedia } from "@/server/media.ts";
import { admin } from "../support/db.ts";

export const PLATFORMS_IN_TEXT: [Platform, string][] = [["meta", "Meta"], ["tiktok", "TikTok"], ["snapchat", "Snapchat"], ["reddit", "Reddit"], ["x", "X"]];
export interface Shop { workspaceId: string; brandId: string; productId: string; factIds: string[] }

/** A made-up shop with everything the pipeline reads: card, facts, buyers' words, a product and its photo. */
export async function makeShop(workspaceId: string, o: { photo?: boolean } = {}): Promise<Shop> {
  const brandId = randomUUID(), productId = randomUUID(), own = { workspace_id: workspaceId, brand_id: brandId };
  ok(await admin.from("brands").insert({
    id: brandId, workspace_id: workspaceId, url: "https://northmill.example", name: "Northmill", status: "ready",
    card: {
      name: "Northmill", oneLiner: "Hand-built coffee grinders for people who brew at home.", whatTheySell: "Coffee grinders", whoItsFor: ["Home brewers"], voice: { summary: "Dry and plain, like a good barista.", adjectives: ["plain", "dry"], do: ["Say the number"], dont: ["Shout"], examples: [] },
      colors: [{ hex: "#1f3d36", role: "primary" }, { hex: "#e9e2d3", role: "secondary" }, { hex: "#c8622e", role: "accent" }], fonts: [{ family: "Archivo", role: "display" }], languages: ["en"], countries: ["GB"], industry: "home", sector: "retail", keyPages: [], people: [],
    } as unknown as NonNullable<Json>,
    positioning: { promise: "One grinder for life", priceTier: "mid", differentiators: ["Built and repaired in Leeds"], businessModel: "online_shop", likelyGoals: ["sales"], seasonality: [] }, answers: { specialCategories: [] },
  }));
  ok(await admin.from("products").insert({ id: productId, ...own, name: "Northmill One", price: 189, currency: "GBP", price_text: "£189", best_seller: true, description: "A burr grinder with 38 settings." }));
  const facts = must(await admin.from("facts").insert([
    ["price", "The Northmill One costs £189"], ["number", "It has 38 grind settings"], ["guarantee", "You can send it back free within 60 days"], ["award", "Built and repaired in Leeds"], ["number", "A dose takes 12 seconds to grind"], ["review", "It is quieter than my kettle", "It is quieter than my kettle"], ["number", "The burrs are 48 mm steel"],
  ].map(([kind, text, quote]) => ({ ...own, kind: kind as string, text: text as string, quote: quote ?? null, source_url: "https://northmill.example/one" }))).select("id"));
  ok(await admin.from("phrases").insert(["my coffee tastes thin at home", "I do not want to wake the baby", "not another gadget"].map((text, i) => ({ ...own, kind: i === 2 ? "objection" : "phrase", text, source_type: "review_site" }))));
  if (o.photo !== false) {
    const bytes = await sharp({ create: { width: 1200, height: 1500, channels: 3, background: "#b9a78b" } }).composite([{ input: await sharp({ create: { width: 420, height: 760, channels: 3, background: "#4a4f52" } }).png().toBuffer(), gravity: "south" }]).jpeg().toBuffer();
    const { path } = await putMedia({ workspaceId, brandId, folder: "photos", bytes: new Uint8Array(bytes), mime: "image/jpeg" });
    ok(await admin.from("brand_assets").insert({ ...own, product_id: productId, kind: "product_photo", storage_path: path, mime: "image/jpeg", width: 1200, height: 1500, description: "The Northmill One grinder on a plain ground" }));
  }
  return { workspaceId, brandId, productId, factIds: facts.map((f) => f.id) };
}

const targeting = { countries: ["GB"], cities: [], ageMin: 25, ageMax: 54, genders: ["all"], languages: ["en"], interests: ["coffee"], keywords: [], communities: [], broad: true };
export async function makeCampaign(shop: Shop, o: { groups?: number; platforms?: Partial<Record<Platform, AdFormat[]>>; capUsd?: number; adsPerGroup?: number; size?: string } = {}): Promise<{ campaignId: string; groupIds: string[] }> {
  const platforms = o.platforms ?? { meta: ["image", "video", "carousel"], tiktok: ["video"] }, campaignId = randomUUID();
  const groups = Array.from({ length: o.groups ?? 1 }, (_, i) => ({
    id: randomUUID(), name: ["New parents", "Filter fans", "Flat sharers"][i] as string, description: "People who brew at home", budgetShare: 1 / (o.groups ?? 1), isTest: false, targeting,
    brief: { situation: "Up at six with a baby", jobToBeDone: "Make one good cup quietly", pains: ["noise"], desiredResult: "A round cup", objections: ["not another gadget"], phrases: ["my coffee tastes thin at home"] },
  }));
  const plan = {
    name: "Northmill One", goal: "sales", promoted: { kind: "product", title: "Northmill One", productId: shop.productId, detail: "£189, 60 days to try it" }, landingUrl: "https://northmill.example/one", groups: groups.map(({ id, ...g }) => ({ id, why: "", ...g, personaId: null })),
    platforms: Object.entries(platforms).map(([platform, formats]) => ({ platform, reason: "Fits", formats, objective: "OUTCOME_SALES", dailyBudget: 20, share: 0.5 })), totalBudget: 600, currency: "GBP", startsOn: "2026-12-14", endsOn: "2027-01-10", adsPerGroup: o.adsPerGroup ?? 3,
    formats: [...new Set(Object.values(platforms).flat())], size: o.size ?? "standard", successTarget: { metric: "cost_per_result", value: 30, label: "sales under £30 each" }, expect: { resultsLow: 10, resultsHigh: 30, costPerResultLow: 20, costPerResultHigh: 60, basis: "benchmarks", note: "" }, warnings: [], learned: [],
  };
  ok(await admin.from("campaigns").insert({
    id: campaignId, workspace_id: shop.workspaceId, brand_id: shop.brandId, name: "Northmill One", goal: "sales", status: "generating", request_text: "Sell our coffee grinder", plan: plan as unknown as Json, currency: "GBP", total_budget: 600, starts_on: plan.startsOn, ends_on: plan.endsOn, product_id: shop.productId,
    advanced: o.capUsd ? { generationCapUsd: o.capUsd } : {},
  }));
  ok(await admin.from("audience_groups").insert(groups.map((g, i) => ({ id: g.id, workspace_id: shop.workspaceId, campaign_id: campaignId, name: g.name, description: g.description, brief: g.brief, targeting: g.targeting, panel_key: `test-${g.id}`, position: i }))));
  ok(await admin.from("campaign_platforms").insert(Object.entries(platforms).map(([platform, formats]) => ({ campaign_id: campaignId, workspace_id: shop.workspaceId, platform, objective: "OUTCOME_SALES", formats: formats ?? [] }))));
  return { campaignId, groupIds: groups.map((g) => g.id) };
}

export interface Bench { deps: GenDeps; ai: Integrations; sent: FalSubmitInput[]; calls: LlmDoubleCall[]; /** Why fal refuses a job before it starts, or null. */ refuse: { reason: ((i: FalSubmitInput) => "quota" | "refused" | null) | null }; }
/** Doubles for every paid service, with a count of what was really sent, and a renderer that only draws plain cards so tests stay quick. */
export async function bench(workspaceId: string, answers: Record<string, unknown>, o: { failWhen?: (i: FalSubmitInput) => string | null; real?: Pick<GenDeps, "image" | "video"> } = {}): Promise<Bench> {
  const calls: LlmDoubleCall[] = [], sent: FalSubmitInput[] = [];
  const refuse: Bench["refuse"] = { reason: null };
  const overrides = Object.fromEntries(Object.entries(answers).map(([k, v]) => [k, (c: LlmDoubleCall) => { calls.push(c); return typeof v === "function" ? (v as (c: LlmDoubleCall) => unknown)(c) : v; }]));
  const ai = createIntegrations({ doubles: true } as unknown as Parameters<typeof createIntegrations>[0], createDeps(workspaceId), { llm: { overrides }, fal: { webhookDelayMs: null, failWhen: o.failWhen } });
  const fal: Integrations["fal"] = {
    ...ai.fal, upload: ai.fal.upload.bind(ai.fal), status: ai.fal.status.bind(ai.fal), result: ai.fal.result.bind(ai.fal), download: ai.fal.download.bind(ai.fal),
    async submit(i) {
      const why = refuse.reason?.(i);
      if (why) throw new IntegrationError({ vendor: "fal", kind: why, message: why, plain: why === "quota" ? "The image service is out of credit." : "The image service turned this picture down.", retryable: false });
      sent.push(i);
      const job = await ai.fal.submit(i);
      // Doubles are free, so the price the real service would charge is booked here for the limits to count
      ok(await admin.from("usage_costs").insert({ workspace_id: workspaceId, campaign_id: i.ctx.campaignId ?? null, ad_id: i.ctx.adId ?? null, vendor: "fal", task: i.task, cost_usd: job.estimatedCostUsd }));
      return job;
    },
  };
  const card = async (aspect: keyof typeof ASPECT_PIXELS) => { const { width, height } = ASPECT_PIXELS[aspect]; return { bytes: new Uint8Array(await sharp({ create: { width: 96, height: 96, channels: 3, background: { r: Math.floor(Math.random() * 255), g: 90, b: 80 } } }).jpeg().toBuffer()), mime: "image/jpeg" as const, width, height, textZone: null, contrast: 7 }; };
  const plain: Pick<GenDeps, "image" | "video"> = {
    image: { ad: (i) => card(i.aspect), carousel: (i) => Promise.all([...i.frames, i.closing].map(() => card(i.aspect))), crop: (i) => card(i.aspect) },
    video: { assemble: async (i) => ({ bytes: new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112, Math.floor(Math.random() * 255)]), mime: "video/mp4", width: 1080, height: 1920, durationSeconds: i.shots.reduce((s, x) => s + x.seconds, 0) + 2, poster: (await card(i.aspect)).bytes }), keyFrames: async (_, n) => Promise.all(Array.from({ length: n }, async () => (await card("9:16")).bytes)) },
  };
  const fonts = createFontLoader();
  return { deps: { db: admin, ai: { ...ai, fal }, fonts, falWebhookUrl: null, ...plain, ...o.real }, ai, sent, calls, refuse };
}
