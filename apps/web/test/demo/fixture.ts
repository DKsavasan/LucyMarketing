import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { PLATFORMS, type AdTraits, type Goal, type Platform } from "@marketone/core";
import { demoExternalId } from "@marketone/connectors";
import { must, ok } from "@marketone/core/db";
import type { BenchmarkRow } from "@marketone/simulator";
import { connectDemoAccount } from "@/server/brand/connections.ts";
import { forgetWorld } from "@/server/demo/world.ts";
import { putMedia } from "@/server/media.ts";
import { reference } from "@/server/reference.ts";
import { admin, makePerson, removePeople, type Person } from "../support/db.ts";

const figure = (platform: Platform, metric: string, mid: number, o: Partial<BenchmarkRow> = {}): BenchmarkRow => ({ platform, industry: "all", goal: null, country: "all", metric, low: mid * 0.7, mid, high: mid * 1.4, unit: "usd", currency: "USD", ...o });
/** Round figures for these tests only, so they do not move when the seeded ones are updated. */
const FIGURES = PLATFORMS.flatMap((p) => [
  figure(p, "cpm", 8), figure(p, "ctr", 0.012, { unit: "fraction", currency: null }), figure(p, "hook_rate", 0.3, { unit: "fraction", currency: null }), figure(p, "completion_rate", 0.1, { unit: "fraction", currency: null }), figure(p, "frequency", 2, { unit: "ratio", currency: null }), figure(p, "aov", 45, { goal: "sales" }),
  ...([["sales", 0.03], ["leads", 0.07], ["app_installs", 0.09]] as const).map(([goal, rate]) => figure(p, "conversion_rate", rate, { goal, unit: "fraction", currency: null })),
]);
const RATES = [{ base: "USD", quote: "GBP", date: "2026-01-01", rate: 0.75 }, { base: "USD", quote: "EUR", date: "2026-01-01", rate: 0.9 }];
/** The app keeps these lists for a minute; the tests fill them with their own. */
export function useFigures(): void {
  for (const key of ["results:benchmarks", "results:fx", "demo:fx"]) reference.delete(key);
  void reference.get("results:benchmarks", async () => FIGURES);
  void reference.get("results:fx", async () => RATES);
  void reference.get("demo:fx", async () => ({ USD: 1, GBP: 0.75, EUR: 0.9 }));
}

export interface Shop { person: Person; workspaceId: string; brandId: string; productId: string }
const brief = (situation: string, phrases: string[]) => ({ situation, jobToBeDone: "Keep drinks hot", pains: ["My coffee is cold by the second bus"], desiredResult: "Coffee that is still hot at eleven", objections: ["Does it leak in a bag?"], phrases });
export const TARGETING = { countries: ["GB"], cities: [], ageMin: 25, ageMax: 54, genders: ["all"], languages: ["en"], interests: ["coffee"], keywords: [], communities: ["Coffee"], broad: false };

/** A workspace whose website has been read: products, facts, buyers and a photo, with sample accounts on the platforms given. */
export async function makeShop(label: string, o: { platforms?: readonly Platform[]; seed?: number; photo?: boolean } = {}): Promise<Shop> {
  useFigures();
  const person = await makePerson(label), workspaceId = person.workspaceId, brandId = randomUUID(), productId = randomUUID();
  ok(await admin.from("workspaces").update({ ads_mode: "demo" }).eq("id", workspaceId));
  ok(await admin.from("demo_settings").upsert({ workspace_id: workspaceId, seed: o.seed ?? 4711 }, { onConflict: "workspace_id" }));
  ok(await admin.from("brands").insert({
    id: brandId, workspace_id: workspaceId, name: "Kestrel", url: "https://kestrel.example.com", status: "ready", answers: { win: "sales", monthlyBudget: { min: 900, max: 1500 } }, positioning: { likelyGoals: ["sales", "traffic"], promise: "", priceTier: "mid", differentiators: [], businessModel: "online_shop", seasonality: [] },
    card: { name: "Kestrel", oneLiner: "Steel bottles for people who commute", whatTheySell: "Insulated steel bottles", whoItsFor: ["Commuters"], voice: { adjectives: ["plain"], summary: "Plain", do: [], dont: [], examples: [] }, colors: [{ hex: "#1F4D3A", role: "primary" }, { hex: "#F4F1EA", role: "background" }], fonts: [], languages: ["en"], countries: ["GB"], industry: "other", sector: "retail", keyPages: [], people: [] },
  }));
  ok(await admin.from("products").insert([
    { id: productId, workspace_id: workspaceId, brand_id: brandId, name: "Kestrel 500", description: "Keeps coffee hot for 12 hours", price: 29, currency: "GBP", price_text: "£29", url: "https://kestrel.example.com/500", best_seller: true },
    { id: randomUUID(), workspace_id: workspaceId, brand_id: brandId, name: "Kestrel 750", description: "Keeps water cold for 24 hours", price: 35, currency: "GBP", price_text: "£35", url: "https://kestrel.example.com/750", best_seller: false },
  ]));
  ok(await admin.from("facts").insert([
    { kind: "number", text: "Keeps drinks hot for 12 hours" }, { kind: "review", text: "Rated 4.7 from 2,311 reviews" }, { kind: "guarantee", text: "Lifetime guarantee on the lid" }, { kind: "delivery", text: "Free delivery over £30" }, { kind: "spec", text: "Weighs 310 grams empty" },
    { kind: "review", text: "A customer still had hot tea at midnight", quote: "Still hot at midnight", attribution: "Priya" },
  ].map((f) => ({ ...f, workspace_id: workspaceId, brand_id: brandId, source_url: "https://kestrel.example.com" }))));
  ok(await admin.from("personas").insert([
    { name: "Train commuters", description: "People who travel an hour to work", brief: brief("Standing on a platform at seven", ["Is it worth it?"]), targeting: TARGETING }, { name: "Weekend walkers", description: "People who walk on Sundays", brief: brief("Halfway up a hill", ["Will it fit my pack?"]), targeting: { ...TARGETING, interests: ["hiking"] } },
  ].map((p) => ({ ...p, workspace_id: workspaceId, brand_id: brandId }))));
  if (o.photo) {
    const bytes = new Uint8Array(await sharp({ create: { width: 1200, height: 1200, channels: 3, background: "#8CA79A" } }).composite([{ input: Buffer.from('<svg width="1200" height="1200"><rect x="480" y="260" width="240" height="700" rx="60" fill="#1F4D3A"/></svg>') }]).jpeg().toBuffer());
    const { path } = await putMedia({ workspaceId, brandId, folder: "photos", bytes, mime: "image/jpeg" });
    ok(await admin.from("brand_assets").insert({ workspace_id: workspaceId, brand_id: brandId, product_id: productId, kind: "product_photo", storage_path: path, mime: "image/jpeg", width: 1200, height: 1200, usable: true, consent: true }));
  }
  const shop = { person, workspaceId, brandId, productId };
  shopsMade.push(workspaceId);
  for (const platform of o.platforms ?? []) await connect(shop, platform);
  return shop;
}

export async function connect(s: Shop, platform: Platform): Promise<string> {
  const [workspace, brand] = await Promise.all([admin.from("workspaces").select("*").eq("id", s.workspaceId).single().then(must), admin.from("brands").select("*").eq("id", s.brandId).single().then(must)]);
  return (await connectDemoAccount(workspace, brand, platform, s.person.id)).id;
}

const traits = (n: number): AdTraits => ({ hookType: (["offer", "question", "number", "story"] as const)[n % 4]!, format: n % 2 ? "video" : "image", style: "lifestyle", angle: "benefit", framework: "", hasPerson: n % 2 === 1, hasPrice: n % 4 === 0, hasProof: n % 4 === 2, realProductPhoto: true, concreteOffer: n % 4 === 0, lengthSeconds: n % 2 ? 12 : null, wordCount: 24 });
export interface Launched { campaignId: string; groups: string[]; ads: string[]; entity: (platform: Platform, level: "campaign" | "group" | "ad", id?: string) => string }

/** A campaign with two audiences and two ads each, made and switched on the way the publish step does it: objects first, switched on last. */
export async function launch(s: Shop, o: { platforms: readonly Platform[]; days?: number; daily?: number; goal?: Goal; launchedAt?: Date; salt?: string }): Promise<Launched> {
  const at = o.launchedAt ?? new Date(must(await admin.rpc("demo_now", { p_workspace: s.workspaceId }))), day = (add: number) => new Date(at.getTime() + add * 86_400_000).toISOString().slice(0, 10);
  const campaignId = randomUUID(), base = { workspace_id: s.workspaceId, campaign_id: campaignId }, salt = o.salt ?? campaignId;
  ok(await admin.from("campaigns").insert({ id: campaignId, workspace_id: s.workspaceId, brand_id: s.brandId, name: "Autumn", goal: o.goal ?? "sales", status: "live", currency: "GBP", total_budget: 1000, starts_on: day(0), ends_on: day((o.days ?? 14) - 1), launched_at: at.toISOString(), product_id: s.productId, target_cost: 12 }));
  const groups: string[] = [randomUUID(), randomUUID()], ads: string[] = [0, 1, 2, 3].map(() => randomUUID());
  ok(await admin.from("audience_groups").insert(groups.map((id, n) => ({ ...base, id, name: `Audience ${n + 1}`, description: "People nearby", brief: brief("", []), targeting: TARGETING, panel_key: `p${n}`, position: n, budget_share: 0.5 }))));
  ok(await admin.from("ads").insert(ads.map((id, n) => ({ ...base, id, brand_id: s.brandId, group_id: groups[n >> 1]!, name: `Ad ${n + 1}`, format: n % 2 ? "video" : "image", status: "approved", judge_score: 3 + n / 5, traits: traits(n), created_at: new Date(at.getTime() - 60_000 + n * 1000).toISOString() }))));
  ok(await admin.from("budget_allocations").insert(groups.flatMap((group_id) => o.platforms.map((platform) => ({ ...base, group_id, platform, daily_budget: o.daily ?? 60 })))));
  const entity: Launched["entity"] = (p, level, id = campaignId) => demoExternalId(p, level, `${salt}|${level}-${level === "campaign" ? 0 : level === "group" ? groups.indexOf(id) : ads.indexOf(id)}`);
  const accounts = must(await admin.from("ad_connections").select("id, platform").eq("workspace_id", s.workspaceId));
  for (const platform of o.platforms) {
    const connection_id = accounts.find((a) => a.platform === platform)!.id, row = { ...base, platform, connection_id, plain_status: "created" };
    ok(await admin.from("campaign_platforms").insert({ ...base, platform, connection_id, objective: "x", status: "in_review" }));
    ok(await admin.from("platform_entities").insert({ ...row, level: "campaign", external_id: entity(platform, "campaign") }));
    ok(await admin.from("platform_entities").insert(groups.map((g) => ({ ...row, level: "group", external_id: entity(platform, "group", g), parent_external_id: entity(platform, "campaign"), group_id: g, daily_budget: o.daily ?? 60 }))));
    ok(await admin.from("platform_entities").insert(ads.map((a, n) => ({ ...row, level: "ad", external_id: entity(platform, "ad", a), parent_external_id: entity(platform, "group", groups[n >> 1]), group_id: groups[n >> 1]!, ad_id: a }))));
    for (const level of ["campaign", "group", "ad"]) ok(await admin.from("platform_entities").update({ plain_status: "submitted" }).eq("campaign_id", campaignId).eq("platform", platform).eq("level", level));
  }
  forgetWorld(s.workspaceId);
  return { campaignId, groups, ads, entity };
}

/** Puts the demo clock somewhere and lets it stand still there. */
export async function setClock(workspaceId: string, at: Date | string, speed = 0): Promise<void> {
  ok(await admin.from("demo_settings").update({ clock_real_anchor: new Date().toISOString(), clock_sim_anchor: new Date(at).toISOString(), clock_speed: speed }).eq("workspace_id", workspaceId));
}
export const demoNow = async (workspaceId: string) => new Date(must(await admin.rpc("demo_now", { p_workspace: workspaceId })));
export const DAY = 86_400_000;

export const shopsMade: string[] = [];
/** Rows go with the workspace. Files, kept answers and counters are not tied to it, so they are removed by name. */
export async function removeShops(): Promise<void> {
  const store = admin?.storage.from("media");
  const files = async (path: string): Promise<string[]> => (await Promise.all(must(await store.list(path, { limit: 1000 })).map((f) => (f.id === null ? files(`${path}/${f.name}`) : [`${path}/${f.name}`])))).flat();
  for (const id of shopsMade.splice(0)) {
    const all = await files(id);
    for (let n = 0; n < all.length; n += 500) await store.remove(all.slice(n, n + 500));
    ok(await admin.from("integration_cache").delete().like("key", `replay:${id}:%`));
    await admin.from("rate_limits" as "workspaces").delete().like("key" as "id", `action:demo.%${id}%`);
  }
  await removePeople();
}
