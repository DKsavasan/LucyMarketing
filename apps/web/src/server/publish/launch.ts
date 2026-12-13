import "server-only";
import { addDays, AdCopy, AudienceTargeting, startOfDay, type AdFormat, type AdsMode, type AspectRatio, type Goal, type Platform, type PlatformCopy, type RuleSubject } from "@marketone/core";
import type { Connection, GoalMapping, LaunchAd, LaunchGroup, LaunchSpec, MediaFile, RuleRow } from "@marketone/connectors";
import type { Row } from "@marketone/core/db";
import { workspaceNow } from "@/server/clock.ts";
import { connectionsFor, goalMapping, modeFor, rulesFor } from "@/server/connectors.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { UserError } from "@/server/errors.ts";
import { signedUrls } from "@/server/media.ts";
import { cached } from "@/server/reference.ts";
import { convert, usdRates, type UsdRates } from "@/server/plan/fx.ts";
import { roundMoney } from "./budgets.ts";
import { appIdsIn, taggedLink } from "./links.ts";
import type { Edit, PreflightState } from "./types.ts";

export interface PlatformSetup {
  platform: Platform; name: string; row: Row<"platforms">; saved: Row<"campaign_platforms">; mode: AdsMode;
  connection: Connection | null; connectionStatus: string | null; rules: RuleRow[]; mapping: GoalMapping;
}
/** Everything a launch is built from, read once. */
export interface LaunchData {
  workspace: Row<"workspaces">; campaign: Row<"campaigns">; brand: Row<"brands">; groups: { row: Row<"audience_groups">; targeting: AudienceTargeting }[];
  ads: Row<"ads">[]; assets: Map<string, Row<"assets">[]>; budgets: { groupId: string; platform: Platform; daily: number }[]; setups: PlatformSetup[]; rates: UsdRates; now: Date;
  /** Null when nobody has answered the special categories question yet. */
  specialKeys: string[] | null; special: Row<"special_categories">[]; appIds: { ios: string | null; android: string | null }; landingUrl: string | null; legalName: string | null;
}
export type Laid = Pick<PreflightState, "edits" | "maxAds" | "budgets" | "link" | "legalName" | "excluded" | "excludedAds">;
export const nothingLaid = (): Laid => ({ edits: [], maxAds: {}, budgets: [], link: null, legalName: null, excluded: [], excludedAds: {} });

const asObject = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

export const platformRows = () => cached("publish:platforms", async () => must(await serviceDb().from("platforms").select("*").order("launch_order")));
const specialRows = () => cached("publish:special", async () => must(await serviceDb().from("special_categories").select("*").order("key")));
export const ratesNow = () => cached("publish:fx", async () => usdRates(must(await serviceDb().from("fx_rates").select("base, quote, date, rate").order("date", { ascending: false }).limit(2000))));

export async function loadLaunch(workspaceId: string, campaignId: string, o: { adIds?: string[] } = {}): Promise<LaunchData> {
  const db = serviceDb();
  const campaign = ok(await db.from("campaigns").select("*").eq("id", campaignId).eq("workspace_id", workspaceId).maybeSingle());
  if (!campaign) throw new UserError("That campaign could not be found. It may have been removed.");
  const ads = db.from("ads").select("*").eq("campaign_id", campaignId);
  const [workspace, brand, groups, adRows, assets, budgets, platforms, saved, connections, products, special, rates, now] = await Promise.all([
    db.from("workspaces").select("*").eq("id", workspaceId).single().then(must), db.from("brands").select("*").eq("id", campaign.brand_id).single().then(must),
    db.from("audience_groups").select("*").eq("campaign_id", campaignId).eq("status", "active").order("position").order("id").then(must),
    (o.adIds ? ads.in("id", o.adIds) : ads.eq("status", "approved")).order("created_at").order("id").then(must),
    db.from("assets").select("*").eq("campaign_id", campaignId).eq("status", "ready").not("ad_id", "is", null).not("storage_path", "is", null).in("kind", ["image", "carousel_frame", "video", "poster"]).order("position").order("id").then(must),
    db.from("budget_allocations").select("*").eq("campaign_id", campaignId).then(must), platformRows(),
    db.from("campaign_platforms").select("*").eq("campaign_id", campaignId).then(must), connectionsFor(workspaceId),
    campaign.product_id ? db.from("products").select("url, meta").eq("id", campaign.product_id).then(must) : db.from("products").select("url, meta").eq("brand_id", campaign.brand_id).eq("kind", "app").then(must),
    specialRows(), ratesNow(), workspaceNow(workspaceId),
  ]);
  const setups = await Promise.all(platforms.flatMap((row) => {
    const own = saved.find((s) => s.platform === row.key), platform = row.key as Platform;
    if (!own || own.status === "excluded") return [];
    const connection = connections.find((c) => c.platform === platform) ?? null;
    return [Promise.all([rulesFor(platform), goalMapping(campaign.goal, platform)]).then(([rules, mapping]): PlatformSetup => ({
      platform, name: row.name, row, saved: own, mode: modeFor(workspace, platform), connection, connectionStatus: connection?.status ?? null, rules, mapping: { ...mapping, objective: own.objective || mapping.objective },
    }))];
  }));
  const answers = asObject(brand.answers), settings = asObject(workspace.settings);
  const byAd = new Map<string, Row<"assets">[]>();
  for (const a of assets) if (isFinished(a)) byAd.set(a.ad_id!, [...(byAd.get(a.ad_id!) ?? []), a]);
  return {
    workspace, campaign, brand, groups: groups.map((row) => ({ row, targeting: AudienceTargeting.parse(row.targeting) })), ads: adRows, assets: byAd,
    budgets: budgets.map((b) => ({ groupId: b.group_id, platform: b.platform as Platform, daily: Number(b.daily_budget) })), setups, rates, now,
    specialKeys: Array.isArray(answers.specialCategories) ? answers.specialCategories.map(String) : null, special,
    appIds: appIdsIn([campaign.landing_url, ...products.flatMap((p) => [p.url, JSON.stringify(p.meta ?? {})]), JSON.stringify(brand.socials ?? [])]),
    landingUrl: campaign.landing_url ?? products[0]?.url ?? brand.url, legalName: text(settings.legalName) ?? text(answers.legalName),
  };
}

/** Drafts, video key frames and raw shots stay in the app. */
function isFinished(a: Row<"assets">): boolean {
  const stage = asObject(asObject(a.params).meta).stage;
  return stage !== "draft" && stage !== "frame" && stage !== "shot" && stage !== "own_photo";
}

const aspectRule = (rules: RuleRow[], format: AdFormat): { allowed: string[]; preferred: string | null } | null => {
  const fits = rules.filter((r) => r.kind === "aspect" && (r.field === "media.aspect" || r.field === (format === "video" ? "media.video" : "media.image")));
  const formats = (r: RuleRow) => (Array.isArray(r.params.formats) ? (r.params.formats as string[]) : null);
  const rule = fits.find((r) => formats(r)?.includes(format)) ?? fits.find((r) => !formats(r));
  return rule ? { allowed: (rule.params.allowed as string[] | undefined) ?? [], preferred: text(rule.params.preferred) } : null;
};

/** The finished files this platform takes, best shape first. With none in a shape it takes, all of them, so the check can say what is wrong. */
export function mediaFor(assets: Row<"assets">[], format: AdFormat, rules: RuleRow[], urls: Record<string, string>): MediaFile[] {
  if (format === "text") return [];
  const kind = format === "video" ? "video" : format === "carousel" ? "carousel_frame" : "image";
  const rule = aspectRule(rules, format);
  const rank = (a: Row<"assets">) => (a.aspect === rule?.preferred ? 0 : 1);
  const main = assets.filter((a) => a.kind === kind).sort((a, b) => rank(a) - rank(b) || a.position - b.position);
  const taken = rule ? main.filter((a) => rule.allowed.includes(a.aspect ?? "")) : main;
  const files = taken.length ? taken : main;
  const aspects = new Set(files.map((a) => a.aspect));
  const posters = kind === "video" ? assets.filter((a) => a.kind === "poster" && aspects.has(a.aspect)) : [];
  return [...files, ...posters].map((a) => ({
    assetId: a.id, kind: a.kind === "video" ? "video" : a.kind === "poster" ? "poster" : "image", aspect: (a.aspect ?? "1:1") as AspectRatio, url: urls[a.storage_path!] ?? `media/${a.id}`, width: a.width ?? 0, height: a.height ?? 0,
    durationSeconds: a.duration_seconds === null ? null : Number(a.duration_seconds), mime: a.mime ?? (a.kind === "video" ? "video/mp4" : "image/jpeg"), bytes: typeof asObject(a.params).bytes === "number" ? (asObject(a.params).bytes as number) : null,
  }));
}

/** An ad whose video could not be finished runs as the picture it has, the way its own page says. */
export const formatNow = (ad: Pick<Row<"ads">, "format">, assets: Row<"assets">[]): AdFormat =>
  ad.format === "video" && !assets.some((a) => a.kind === "video") && assets.some((a) => a.kind === "image") ? "image" : (ad.format as AdFormat);

/** An ad runs on a platform when it has words for it and the plan uses its format there. */
export const runsOn = (ad: Row<"ads">, setup: PlatformSetup): boolean =>
  !!AdCopy.safeParse(ad.copy).data?.platforms[setup.platform] && (setup.saved.formats.length === 0 || setup.saved.formats.includes(ad.format));

/** "#2" marks the second half of an audience that had to be split on one platform. The saved group is the part before it. */
export const baseGroup = (id: string): string => id.split("#")[0]!;

export function dailyFor(data: LaunchData, laid: Laid, groupId: string, platform: Platform): number {
  return laid.budgets.find((b) => b.groupId === groupId && b.platform === platform)?.daily ?? data.budgets.find((b) => b.groupId === groupId && b.platform === platform)?.daily ?? 0;
}

/** The words this platform wants for the declared categories, such as HOUSING in special_ad_categories. A platform that takes a yes or no instead gets our own key. */
export function specialValues(data: LaunchData, platform: Platform): string[] {
  const words = data.special.filter((s) => data.specialKeys?.includes(s.key)).flatMap((s) => {
    const declared = asObject(s.platform_values)[platform], fields = Object.values(asObject(asObject(declared).campaign));
    const named = fields.flatMap((v) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []));
    // Some platforms have no list to name it in but mark the campaign or the audience, and their connector goes by our own key
    // A platform that does not take the category at all gets the key too, so its connector stops instead of sending the ads undeclared.
    return named.length ? named : Object.keys(asObject(declared)).length || asObject(asObject(s.limits)[platform]).allowed === false ? [s.key] : [];
  });
  return [...new Set(words)];
}

/** Limits of every declared category side by side. Where two disagree the stricter one counts. */
function specialLimits(data: LaunchData): Record<string, unknown> {
  const out: Record<string, Record<string, unknown>> = {};
  for (const s of data.special.filter((x) => data.specialKeys?.includes(x.key))) {
    for (const [platform, raw] of Object.entries(asObject(s.limits))) {
      const own = (out[platform] ??= {});
      for (const [k, v] of Object.entries(asObject(raw))) {
        const had = own[k];
        if (typeof v === "number" && typeof had === "number") own[k] = k.includes("max") ? Math.min(v, had) : Math.max(v, had);
        else if (Array.isArray(v) && Array.isArray(had)) own[k] = [...new Set([...had, ...v])];
        else if (had === undefined || v === false || v === "all") own[k] = v;
      }
    }
  }
  return out;
}

/** One campaign on one platform in the ad account's own currency, with every pre-flight decision laid over it. Null when nothing would run there. */
export function buildSpec(data: LaunchData, setup: PlatformSetup, laid: Laid, o: { runId: string; urls?: Record<string, string> }): LaunchSpec | null {
  const { campaign, brand } = data, { platform, connection } = setup;
  if (!connection || laid.excluded.includes(platform)) return null;
  const tz = connection.timezone, left = laid.excludedAds[platform] ?? [];
  const start = campaign.starts_on ? startOfDay(campaign.starts_on, tz) : data.now;
  const startsAt = start > data.now ? start : data.now;
  const endsAt = campaign.ends_on ? new Date(startOfDay(addDays(campaign.ends_on, 1), tz).getTime() - 1000) : new Date(startsAt.getTime() + 30 * 86_400_000);
  const page = laid.link ?? data.landingUrl ?? "", link = URL.canParse(/^[a-z][a-z0-9+.-]*:\/\//i.test(page) ? page : `https://${page}`) ? page : "";

  const groups = data.groups.flatMap(({ row, targeting }): LaunchGroup[] => {
    const daily = dailyFor(data, laid, row.id, platform);
    const ads = data.ads.filter((a) => a.group_id === row.id && !left.includes(a.id) && runsOn(a, setup)).map((a) => ({ a, files: data.assets.get(a.id) ?? [] })).map(({ a, files }): LaunchAd => ({
      adId: a.id, name: a.name, format: formatNow(a, files), copy: AdCopy.parse(a.copy), media: mediaFor(files, formatNow(a, files), setup.rules, o.urls ?? {}),
      link: link ? taggedLink(link, { platform, campaignId: campaign.id, campaignName: campaign.name, groupId: row.id, adId: a.id }) : "", aiGenerated: a.ai_generated,
    }));
    if (!ads.length || daily <= 0) return [];
    const size = laid.maxAds[platform] ?? ads.length, parts = Math.ceil(ads.length / size);
    const share = roundMoney(convert(daily / parts, campaign.currency, connection.currency, data.rates) ?? daily / parts, connection.currency);
    return Array.from({ length: parts }, (_, i) => ({ groupId: i ? `${row.id}#${i + 1}` : row.id, name: i ? `${row.name} (${i + 1})` : row.name, targeting, dailyBudget: share, ads: ads.slice(i * size, (i + 1) * size) }));
  });
  if (!groups.length) return null;

  const spec: LaunchSpec = {
    campaignId: campaign.id, runId: o.runId, platform, name: campaign.name, goal: campaign.goal as Goal, mapping: setup.mapping, connection, brandName: text(asObject(brand.card).name) ?? brand.name,
    startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), groups, specialCategories: specialValues(data, platform), specialCategoryLimits: specialLimits(data), advanced: asObject(campaign.advanced),
    advertiserLegalName: laid.legalName ?? data.legalName, appIds: data.appIds,
  };
  return applyEdits(spec, laid.edits.filter((e) => e.platform === platform));
}

/** Lays fixes over a launch. The originals are never touched. */
export function applyEdits(spec: LaunchSpec, edits: Edit[]): LaunchSpec {
  if (!edits.length) return spec;
  const out = structuredClone(spec);
  for (const e of edits) {
    const [area, key] = e.field.split(".") as [string, string];
    if (area === "campaign") {
      if (key === "name") out.name = String(e.value);
      else if (key === "advertiserLegalName") out.advertiserLegalName = e.value as string | null;
      else if (key === "endsAt") out.endsAt = String(e.value);
      else if (key === "appId" && !e.value) out.appIds = { ios: null, android: null };
      else if (key === "specialCategories") out.specialCategories = e.value as string[];
    }
    for (const g of out.groups.filter((x) => x.groupId === e.groupId || (e.groupId !== null && baseGroup(x.groupId) === (e.adId ? baseGroup(e.groupId) : e.groupId)))) {
      if (area === "group" && key === "name") g.name = String(e.value);
      else if (e.field === "targeting.age") [g.targeting.ageMin, g.targeting.ageMax] = e.value as [number, number];
      else if (area === "targeting") (g.targeting as unknown as Record<string, unknown>)[key] = e.value;
      for (const ad of g.ads.filter((x) => x.adId === e.adId)) {
        if (area === "copy") ad.copy.platforms[spec.platform] = { ...(ad.copy.platforms[spec.platform] as PlatformCopy), [key]: e.value };
        else if (e.field === "ad.link") ad.link = String(e.value);
      }
    }
  }
  return out;
}

/** The same launch as the rule engine reads it. */
export function subjectOf(spec: LaunchSpec, i: { status: string | null; special: string[] | null }): RuleSubject {
  const c = spec.connection, extra = c.extra, id = (k: string) => text(extra[k]);
  return {
    platform: spec.platform, goal: spec.goal, currency: c.currency, asOf: spec.startsAt,
    connection: { pixelId: c.pixelId, profileId: c.profileId, pageId: id("pageId") ?? c.profileId, instagramId: id("instagramId"), fundingSourceId: id("fundingSourceId"), status: i.status, scopes: c.scopes },
    campaign: { name: spec.name, specialCategories: i.special, advertiserLegalName: spec.advertiserLegalName, appId: spec.appIds.ios ?? spec.appIds.android, endsAt: spec.endsAt },
    groups: spec.groups.map((g) => ({
      groupId: g.groupId, name: g.name, dailyBudget: g.dailyBudget, targeting: g.targeting,
      ads: g.ads.map((a) => ({ adId: a.adId, name: a.name, format: a.format, copy: withBrand(a.copy.platforms[spec.platform] ?? null, spec.brandName), link: a.link || null, media: a.media })),
    })),
  };
}
const withBrand = (copy: PlatformCopy | null, brandName: string) => (copy ? { ...copy, brandName: copy.brandName ?? brandName } : null);

/** Links the platforms can fetch the files from. They last a week, longer than any upload queue. */
export async function mediaUrls(data: LaunchData): Promise<Record<string, string>> {
  return signedUrls([...data.assets.values()].flat().map((a) => a.storage_path), 7 * 86_400);
}
