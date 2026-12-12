import "server-only";
import { AdTraits, AudienceTargeting, PLATFORMS, type AdFormat, type Goal, type Platform } from "@marketone/core";
import type { Json, Row } from "@marketone/core/db";
import { benchmarkElsewhere, brandTaste, estimateAudience, hiddenAppeal, hiddenAppeals, type Appeal, type BenchmarkRow } from "@marketone/simulator";
import { must, ok, serviceDb } from "@/server/db.ts";
import { convert, usdRates, type UsdRates } from "@/server/plan/fx.ts";
import { brandFacts } from "@/server/plan/inputs.ts";
import { cached } from "@/server/reference.ts";
import { benchmarkRows, industryRows } from "@/server/results/reference.ts";
import { demoSettings } from "./settings.ts";
import { demoDb, type PinnedAppeal, type PinnedProfile, type SimGroupRow } from "./tables.ts";

type Campaign = Pick<Row<"campaigns">, "id" | "workspace_id" | "brand_id" | "goal" | "currency" | "product_id">;
const asJson = (v: unknown) => v as NonNullable<Json>;

const bestFormats = () => cached("demo:best-formats", async () => new Map(must(await serviceDb().from("goal_platforms").select("goal, platform, best_formats")).map((r) => [`${r.goal}:${r.platform}`, r.best_formats as AdFormat[]])));
/** Read once a minute and handed over as the same list each time, so the simulator can recognise it. */
export const fxRates = () => cached("demo:fx", async (): Promise<UsdRates> => usdRates(must(await serviceDb().from("fx_rates").select("base, quote, date, rate").order("date", { ascending: false }).limit(2000))));

export interface BrandSide { industry: string | null; country: string | null; judgeAccuracy: number }
/** The parts of the brand card the simulator runs on. */
export async function brandSide(brandId: string): Promise<BrandSide> {
  const db = serviceDb(), brand = must(await db.from("brands").select("card, answers").eq("id", brandId).single()), { industry: key, country } = brandFacts(brand);
  const card = (brand.card ?? {}) as { sector?: string };
  const [industry, sectors] = await Promise.all([
    key ? db.from("industries").select("benchmark_key, sector").eq("key", key).maybeSingle().then(ok) : null,
    db.from("sectors").select("key, brox_prior").then(must),
  ]);
  const sector = sectors.find((s) => s.key === card.sector) ?? sectors.find((s) => s.key === industry?.sector);
  const prior = sector ? Number(sector.brox_prior) : sectors.length ? sectors.reduce((sum, s) => sum + Number(s.brox_prior), 0) / sectors.length : 0.5;
  return { industry: industry?.benchmark_key ?? null, country, judgeAccuracy: prior };
}

/** The key the published figures use for an industry from our list. */
export const benchmarkIndustry = async (key: string | null | undefined): Promise<string | null> => (key ? ((await industryRows()).find((r) => r.key === key)?.benchmark_key ?? null) : null);

/** A typical order is worth at least one of the product. Null leaves it to the published figure for the industry. */
export async function orderValue(i: { brandId: string; productId: string | null; industry: string | null; country: string | null; currency: string }): Promise<number | null> {
  const [products, rates, benchmarks] = await Promise.all([serviceDb().from("products").select("id, price, currency, best_seller").eq("brand_id", i.brandId).eq("active", true).not("price", "is", null).limit(500).then(must), fxRates(), benchmarkRows()]);
  const priced = products.flatMap((p) => { const v = convert(Number(p.price), p.currency ?? i.currency, i.currency, rates); return v && v > 0 ? [{ id: p.id, value: v }] : []; }).sort((a, b) => a.value - b.value);
  const price = priced.find((p) => p.id === i.productId)?.value ?? priced[Math.floor(priced.length / 2)]?.value ?? null;
  const usual = typicalOrder(benchmarks, i);
  const floor = usual ? convert(usual.mid, usual.currency, i.currency, rates) : null;
  return price !== null && (floor === null || price > floor) ? Math.round(price * 100) / 100 : null;
}
/** Any platform's figure will do: what people spend depends on the shop, not on where they saw the ad. */
const typicalOrder = (rows: BenchmarkRow[], i: { industry: string | null; country: string | null }) =>
  PLATFORMS.map((platform) => benchmarkElsewhere(rows, { platform, metric: "aov", goal: "sales", industry: i.industry, country: i.country })).find((b) => b !== null) ?? null;

/** Only the rates this workspace needs, so later rate changes leave earlier results alone. */
export function ratesFor(rates: UsdRates, currencies: Iterable<string>): Record<string, number> {
  return Object.fromEntries([...new Set([...currencies, "USD"])].flatMap((c) => (rates[c] ? [[c, rates[c]]] : [])));
}

/**
 * Writes down what the simulator is told about a campaign's audience groups the first time it is asked, and never changes it again.
 * Keys count campaigns, groups and ads instead of using their ids, so the same seed plays the same way after a reset.
 */
export async function pinGroups(campaign: Campaign, groupIds: string[], o: { now: Date; currencies: string[] }): Promise<SimGroupRow[]> {
  const db = demoDb(serviceDb()), real = serviceDb();
  const [pinned, others, groups, settings] = await Promise.all([
    db.from("sim_groups").select("*").eq("campaign_id", campaign.id).then(must), db.from("sim_groups").select("campaign_id, campaign_key, profile").eq("workspace_id", campaign.workspace_id).neq("campaign_id", campaign.id).then(must),
    real.from("audience_groups").select("id, name, targeting").eq("campaign_id", campaign.id).order("position").order("created_at").order("id").then(must), demoSettings(campaign.workspace_id),
  ]);
  const fresh = groups.filter((g) => groupIds.includes(g.id) && !pinned.some((p) => p.group_id === g.id));
  if (fresh.length === 0) return pinned as SimGroupRow[];
  const first = pinned[0] as SimGroupRow | undefined, side = await brandSide(campaign.brand_id);
  const industry = (await benchmarkIndustry(settings.profile.industry)) ?? side.industry, country = settings.profile.country ?? side.country;
  const starts = others.flatMap((r) => (r.profile as unknown as PinnedProfile).startedAt ?? []).sort();
  const profile: PinnedProfile = first ? (first.profile as unknown as PinnedProfile) : {
    age: settings.profile.age, industry, country, currency: campaign.currency, startedAt: starts[0] ?? o.now.toISOString(),
    aov: settings.profile.aov ?? (await orderValue({ brandId: campaign.brand_id, productId: campaign.product_id, industry, country, currency: campaign.currency })), fx: ratesFor(await fxRates(), [...o.currencies, campaign.currency]),
  };
  const campaign_key = first?.campaign_key ?? `campaign-${new Set(others.filter((r) => !r.campaign_key.startsWith("history")).map((r) => r.campaign_id)).size + 1}`;
  const seed = first ? Number(first.seed) : settings.seed;
  const rows = fresh.map((g, n) => {
    const targeting = AudienceTargeting.parse(g.targeting);
    return {
      group_id: g.id, workspace_id: campaign.workspace_id, campaign_id: campaign.id, campaign_key, group_key: `${campaign_key}-g${pinned.length + n + 1}`, seed, profile: asJson(profile), targeting: asJson(targeting),
      audience: asJson(Object.fromEntries(PLATFORMS.map((platform) => [platform, estimateAudience({ targeting, platform, seed: `${seed}|${g.name}` })]))),
    };
  });
  ok(await db.from("sim_groups").upsert(rows, { onConflict: "group_id", ignoreDuplicates: true }));
  return must(await db.from("sim_groups").select("*").eq("campaign_id", campaign.id)) as SimGroupRow[];
}

/** Each ad's hidden appeal, decided once. Ads that start together are drawn together, so the audience test is right as often as it says. */
export async function pinAds(campaign: Campaign, groups: SimGroupRow[], adIds: string[]): Promise<void> {
  const db = serviceDb();
  const had = must(await db.from("sim_ads").select("ad_id").in("ad_id", adIds));
  const missing = adIds.filter((id) => !had.some((h) => h.ad_id === id));
  if (missing.length === 0) return;
  const [ads, formats, side] = await Promise.all([
    db.from("ads").select("id, group_id, format, traits, judge_score, status, concepts (position)").eq("campaign_id", campaign.id).in("group_id", groups.map((g) => g.group_id)).order("created_at").order("id").then(must), bestFormats(), brandSide(campaign.brand_id),
  ]);
  const known = ads.length ? must(await db.from("sim_ads").select("ad_id, components").in("ad_id", ads.map((a) => a.id))) : [];
  const goal = campaign.goal as Goal, rows: { ad_id: string; workspace_id: string; appeal: number; components: NonNullable<Json> }[] = [];
  for (const g of groups) {
    const own = ads.filter((a) => a.group_id === g.group_id), before = own.filter((a) => known.some((k) => k.ad_id === a.id)), seed = Number(g.seed), taste = brandTaste(seed);
    // On the first launch every ad the person approved takes part, also those that only start later
    const fresh = own.filter((a) => !before.includes(a) && (missing.includes(a.id) || (before.length === 0 && a.status === "approved")))
      .sort((a, b) => (a.concepts?.position ?? 0) - (b.concepts?.position ?? 0));
    const drafts = fresh.map((a, n) => ({ id: a.id, key: `${g.group_key}-a${before.length + n + 1}`, traits: traitsOf(a), twinScore: a.judge_score === null ? null : Number(a.judge_score) }));
    const byPlatform = new Map<Platform, Record<string, Appeal>>(PLATFORMS.map((platform) => {
      const best = formats.get(`${goal}:${platform}`), shared = { platform, goal, taste, ...(best ? { bestFormats: best } : {}) };
      return [platform, before.length === 0 ? hiddenAppeals({ ...shared, seed: `${seed}|${g.group_key}`, judgeAccuracy: side.judgeAccuracy, ads: drafts }) : Object.fromEntries(drafts.map((d) => [d.key, hiddenAppeal({ ...shared, seed: `${seed}|${d.key}`, traits: d.traits, twinScore: d.twinScore })]))];
    }));
    for (const d of drafts) {
      const platforms = Object.fromEntries(PLATFORMS.map((p) => [p, byPlatform.get(p)![d.key]!])) as NonNullable<PinnedAppeal["platforms"]>;
      rows.push({ ad_id: d.id, workspace_id: campaign.workspace_id, appeal: PLATFORMS.reduce((sum, p) => sum + platforms[p]!.appeal, 0) / PLATFORMS.length, components: asJson({ key: d.key, platforms } satisfies PinnedAppeal) });
    }
  }
  if (rows.length) ok(await db.from("sim_ads").upsert(rows, { onConflict: "ad_id", ignoreDuplicates: true }));
}

/** An ad without tagged traits counts as a plain one. */
function traitsOf(ad: { format: string; traits: Json | null }): AdTraits {
  const parsed = AdTraits.safeParse(ad.traits);
  return parsed.success ? parsed.data : { hookType: "statement", format: ad.format as AdFormat, style: "product_photo", angle: "", framework: "", hasPerson: false, hasPrice: false, hasProof: false, realProductPhoto: true, concreteOffer: false, lengthSeconds: null, wordCount: 20 };
}
