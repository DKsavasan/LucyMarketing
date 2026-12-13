import "server-only";
import { AdFormat, AdTraits, CampaignPlan, daysInclusive, formatMoney, type Platform } from "@marketone/core";
import type { Db, Row } from "@marketone/core/db";
import { routes } from "@/lib/routes.ts";
import { requireWorkspace } from "@/server/access.ts";
import { settingsOf } from "@/server/brand/context.ts";
import { sourceFor } from "@/server/clock.ts";
import { must, serviceDb } from "@/server/db.ts";
import { signedUrls } from "@/server/media.ts";
import { platformRows } from "@/server/results/reference.ts";
import { chunk, pages } from "@/server/results/rpc.ts";
import { asObject } from "@/server/results/util.ts";
import { preferencesOf } from "@/server/settings/preferences.ts";
import { branchOf } from "./branch.ts";
import type { DigestContent } from "./digest.ts";
import { evidenceOf, evidenceWords, sidesOf } from "./evidence.ts";
import { panelRecord, type PanelRecord } from "./judge.ts";
import { learningDb, type LessonRow } from "./tables.ts";
import { capital, TRAIT_LABELS, traitPairs, traitWords } from "./traits.ts";
import { frameworkRows, winRates, type WinRate } from "./win-rates.ts";

export interface Proof { adId: string; name: string; hook: string; imageUrl: string | null; /** Null when its campaign has been deleted since. */ href: string | null; platform: string; platformName: string; index: number; cost: string | null; spend: string; side: "with" | "without" }
export interface LessonCard {
  id: string; text: string; nextTime: string | null; confidence: "clear" | "early"; enabled: boolean; better: boolean | null;
  /** "Format: video", or the platform or audience it is about. */
  about: string; platformName: string | null; audience: string | null; learnedAt: string;
  /** `isExample` when it was added as an example and the brand never ran it. */
  campaign: { id: string; name: string; href: string; isExample: boolean } | null;
  /** "With it, £640 brought 128 sales, £5 each. Without it, £480 brought 24 sales, £20 each." */
  evidence: string; /** What the two sides are called under the proof. */ sides: { with: string; without: string }; proof: Proof[]; /** How high the usual ad on the other side stands, on the scale of `proof`. */ usual: number; mayChange: boolean; stopped: { at: string; reason: string } | null;
}
export interface TriedGroup { key: string; label: string; tried: { key: string; label: string; ads: number; judged: number; wins: number; index: number | null }[]; never: { key: string; label: string }[] }
export interface DigestCard extends DigestContent { id: string; weekStart: string; draft: { campaignId: string; href: string } | null; emailed: boolean }
export interface PlanChange { campaignId: string; name: string; href: string; createdAt: string; changes: { lesson: string; change: string; evidence: string }[]; compared: { name: string; rows: { label: string; before: string; after: string; changed: boolean }[] } | null }
export interface LearningScreen {
  source: "demo" | "live"; lessons: LessonCard[]; switchedOff: LessonCard[];
  panel: PanelRecord & { source: string; weights: { platform: string; platformName: string; weight: number }[] };
  reviews: { campaignId: string; name: string; href: string; verdict: string; kept: number; refused: number; at: string; toTest: { idea: string; why: string }[] }[];
  tried: TriedGroup[]; frameworks: WinRate[]; playbooks: WinRate[]; digests: DigestCard[]; planChanges: PlanChange[]; voice: { rule: string; learnedFrom: string; at: string }[]; weeklyDigest: boolean;
  /** Ads that were judged so far. Nothing above can exist before this is above zero. */
  judgedAds: number;
  /** Ads that spent anything so far, judged or not. */
  ranAds: number; canEdit: boolean;
}

export async function learningScreen(): Promise<LearningScreen | null> {
  const { workspace, brand, role } = await requireWorkspace();
  return brand ? loadLearning({ workspace, brand, canEdit: role !== "viewer" }) : null;
}

type Score = { ad_id: string; platform: string; day: number; quality_index: number; enough_spend: boolean; source: string };
export async function loadLearning(i: { workspace: Row<"workspaces">; brand: Row<"brands">; canEdit: boolean }, db: Db = serviceDb()): Promise<LearningScreen> {
  const { workspace, brand } = i, mine = { workspace_id: workspace.id, brand_id: brand.id }, source = await sourceFor(workspace.id);
  const campaigns = must(await db.from("campaigns").select("id, name, plan, created_at, launched_at, is_template, is_history").match(mine).order("created_at", { ascending: false }).limit(500));
  const ids = campaigns.filter((c) => c.launched_at).map((c) => c.id), nameOf = new Map(campaigns.map((c) => [c.id, c.is_history ? `${c.name} (example)` : c.name]));
  const perCampaign = async <T,>(load: (part: string[]) => Promise<T[]>): Promise<T[]> => (await Promise.all(chunk(ids, 100).map(load))).flat();
  const [lessons, grades, reviews, digests, platforms, frameworks, rates, ads, scores] = await Promise.all([
    learningDb(db).from("lessons").select("*").match(mine).eq("branch", branchOf(source)).order("created_at", { ascending: false }).limit(200).then(must),
    perCampaign(async (part) => must(await db.from("judge_grades").select("campaign_id, platform, round, comparisons, matches, weight, created_at").in("campaign_id", part).eq("source", source).order("created_at", { ascending: false }).limit(1000))),
    perCampaign(async (part) => must(await learningDb(db).from("campaign_reviews").select("*").in("campaign_id", part))),
    db.from("digests").select("*").match(mine).order("week_start", { ascending: false }).limit(12).then(must), platformRows(), frameworkRows(), winRates({ workspaceId: workspace.id, source, brand }, db),
    perCampaign((part) => pages<{ id: string; traits: unknown }>((a, b) => db.from("ads").select("id, traits").in("campaign_id", part).order("id").range(a, b))),
    perCampaign((part) => pages<Score>((a, b) => db.from("outcomes").select("ad_id, platform, day, quality_index, enough_spend, source").in("campaign_id", part).eq("source", source).order("id").range(a, b))),
  ]);
  const names = new Map(platforms.map((p) => [p.key, p.name])), copy = new Map(frameworks.map((f) => [f.key, f.name]));
  const proofAds = [...new Set(lessons.flatMap((l) => evidenceOf(l.evidence)?.ads.map((a) => a.adId) ?? []))], pictures = await picturesOf(db, proofAds);
  // What the brand's own ads taught comes before what the examples did
  const ran = new Map(campaigns.map((c) => [c.id, { name: c.name, isExample: c.is_history }])), cards = lessons.map((l) => cardOf(l, { names, copy, pictures, ran })).sort((a, b) => Number(!!a.campaign?.isExample) - Number(!!b.campaign?.isExample));
  const tried = triedGroups(ads, scores, platforms.filter((p) => p.enabled !== false).map((p) => ({ key: p.key, label: p.name })), frameworks.filter((f) => f.enabled).map((f) => ({ key: f.key, label: f.name })));
  const weights = new Map<string, number>();
  for (const g of [...grades].sort((a, b) => b.created_at.localeCompare(a.created_at))) if (g.round === 2 && !weights.has(g.platform)) weights.set(g.platform, Number(g.weight));

  return {
    source, lessons: cards.filter((c) => c.enabled), switchedOff: cards.filter((c) => !c.enabled),
    panel: { ...panelRecord(grades.map((g) => ({ ...g, comparisons: Number(g.comparisons), matches: Number(g.matches) })), names, source === "demo"), source: workspace.judge_adapter, weights: [...weights].map(([platform, weight]) => ({ platform, platformName: names.get(platform) ?? platform, weight })) },
    reviews: reviews.map((r) => ({ campaignId: r.campaign_id, name: nameOf.get(r.campaign_id) ?? "", href: routes.campaignResults(r.campaign_id), verdict: r.verdict, kept: r.kept, refused: r.refused, at: r.updated_at, toTest: (Array.isArray(r.to_test) ? r.to_test : []) as { idea: string; why: string }[] })).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 12),
    tried, frameworks: rates.frameworks, playbooks: rates.playbooks,
    digests: digests.map((d) => ({ ...(d.content as unknown as DigestContent), id: d.id, weekStart: d.week_start, draft: d.draft_campaign_id ? { campaignId: d.draft_campaign_id, href: routes.campaign(d.draft_campaign_id) } : null, emailed: d.emailed_at !== null })),
    planChanges: planChanges(campaigns.filter((c) => !c.is_template), names), voice: settingsOf(brand).voicePreferences, weeklyDigest: preferencesOf(workspace).weeklyDigest,
    judgedAds: new Set(scores.filter((s) => s.enough_spend).map((s) => s.ad_id)).size, ranAds: new Set(scores.map((s) => s.ad_id)).size, canEdit: i.canEdit,
  };
}

function cardOf(l: LessonRow, o: { names: Map<string, string>; copy: Map<string, string>; pictures: Map<string, string>; ran: Map<string, { name: string; isExample: boolean }> }): LessonCard {
  const e = evidenceOf(l.evidence), money = (n: number | null) => (n === null || !e ? null : formatMoney(n, e.currency)), platformName = l.platform ? (o.names.get(l.platform) ?? l.platform) : null;
  const words = e && evidenceWords(e, l, platformName ?? undefined), side = sidesOf(l, platformName ?? undefined), from = l.campaign_id ? o.ran.get(l.campaign_id) : undefined;
  return {
    id: l.id, text: l.text, nextTime: l.next_time, confidence: l.confidence, enabled: l.enabled, better: l.effect === null ? null : Number(l.effect) > 0, platformName, audience: l.audience, learnedAt: l.created_at,
    about: l.trait ? `${TRAIT_LABELS[l.trait] ?? l.trait}: ${capital(traitWords(l.trait, l.value ?? "", o.copy))}` : l.audience ? `Audience: ${l.audience}` : platformName ? `Platform: ${platformName}` : "This brand",
    campaign: l.campaign_id ? { id: l.campaign_id, name: from?.name ?? "", href: routes.campaignResults(l.campaign_id), isExample: from?.isExample ?? false } : null,
    evidence: words?.facts ?? "", sides: { with: capital(side.with), without: capital(side.without) }, usual: (l.trait || l.audience ? e?.without.index : 1) || 1, mayChange: e ? !e.final : false,
    proof: (e?.ads ?? []).map((a) => ({ adId: a.adId, name: a.name, hook: a.hook, imageUrl: o.pictures.get(a.adId) ?? null, href: o.ran.has(a.campaignId) ? routes.ad(a.campaignId, a.adId) : null, platform: a.platform, platformName: o.names.get(a.platform) ?? a.platform, index: a.index, cost: money(a.cost), spend: money(a.spend) ?? "", side: a.side })),
    stopped: l.retired_at ? { at: l.retired_at, reason: l.retired_reason ?? "" } : null,
  };
}

async function picturesOf(db: Db, adIds: string[]): Promise<Map<string, string>> {
  const kinds = ["poster", "image", "carousel_frame"], best = new Map<string, { path: string; rank: number }>();
  for (const part of chunk(adIds, 100)) for (const a of must(await db.from("assets").select("ad_id, kind, aspect, storage_path").in("ad_id", part).in("kind", kinds).eq("status", "ready").eq("position", 0).limit(1000))) {
    const rank = kinds.indexOf(a.kind) * 2 + (a.aspect === "1:1" ? 0 : 1);
    if (a.ad_id && a.storage_path && rank < (best.get(a.ad_id)?.rank ?? Infinity)) best.set(a.ad_id, { path: a.storage_path, rank });
  }
  const urls = best.size ? await signedUrls([...best.values()].map((b) => b.path)) : {};
  return new Map([...best].flatMap(([id, b]) => (urls[b.path] ? [[id, urls[b.path]!] as const] : [])));
}

interface Named { key: string; label: string }
/** What this brand has run and how it went, next to everything it could still try. */
export function triedGroups(ads: { id: string; traits: unknown }[], scores: Score[], platforms: Named[], frameworks: Named[]): TriedGroup[] {
  const last = new Map<string, Score>();
  for (const s of scores) { const key = `${s.ad_id}|${s.platform}`, seen = last.get(key); if (!seen || s.day > seen.day) last.set(key, s); }
  const rows = [...last.values()], pairs = new Map(ads.map((a) => [a.id, traitPairs(a.traits as Partial<AdTraits> | null)]));
  const option = (trait: string, values: readonly string[]): Named[] => values.map((v) => ({ key: v, label: capital(traitWords(trait, v)) }));
  const groups: { key: string; label: string; options: Named[]; has: (s: Score, value: string) => boolean }[] = [
    { key: "hookType", label: "Ways to open", options: option("hookType", AdTraits.shape.hookType.options), has: (s, v) => pairs.get(s.ad_id)?.hookType === v },
    { key: "format", label: "Formats", options: option("format", AdFormat.options), has: (s, v) => pairs.get(s.ad_id)?.format === v },
    { key: "style", label: "Looks", options: option("style", AdTraits.shape.style.options), has: (s, v) => pairs.get(s.ad_id)?.style === v },
    { key: "framework", label: "Ways to write it", options: frameworks, has: (s, v) => pairs.get(s.ad_id)?.framework === v },
    { key: "platform", label: "Platforms", options: platforms, has: (s, v) => s.platform === v },
    { key: "content", label: "What the ad shows", options: (["hasPerson", "hasPrice", "hasProof", "realProductPhoto", "concreteOffer"] as const).map((t) => ({ key: t, label: capital(traitWords(t, "true")) })), has: (s, v) => pairs.get(s.ad_id)?.[v as "hasPerson"] === "true" },
  ];
  return groups.map((g) => {
    const tried: TriedGroup["tried"] = [], never: Named[] = [];
    for (const o of g.options) {
      const own = rows.filter((s) => g.has(s, o.key)), judged = own.filter((s) => s.enough_spend), ids = [...new Set(judged.map((s) => s.ad_id))];
      if (own.length === 0) { never.push(o); continue; }
      const per = ids.map((id) => { const mine = judged.filter((s) => s.ad_id === id); return mine.reduce((t, s) => t + Number(s.quality_index), 0) / mine.length; });
      tried.push({ ...o, ads: new Set(own.map((s) => s.ad_id)).size, judged: ids.length, wins: per.filter((v) => v > 1).length, index: per.length ? Math.round((per.reduce((a, b) => a + b, 0) / per.length) * 100) / 100 : null });
    }
    return { key: g.key, label: g.label, tried: tried.sort((a, b) => (b.index ?? 0) - (a.index ?? 0)), never };
  });
}

/** Plans that past results changed, next to the campaign before them. */
function planChanges(campaigns: { id: string; name: string; plan: unknown; created_at: string; launched_at: string | null }[], names: Map<string, string>): PlanChange[] {
  const plans = campaigns.flatMap((c) => { const plan = CampaignPlan.safeParse(c.plan).data; return plan ? [{ ...c, plan }] : []; });
  return plans.flatMap((c, n): PlanChange[] => {
    if (c.plan.learned.length === 0) return [];
    const before = plans.slice(n + 1).find((p) => p.launched_at && p.plan.goal === c.plan.goal) ?? plans.slice(n + 1).find((p) => p.launched_at);
    const rows = before ? Object.entries(planFacts(c.plan, names)).map(([label, after]) => { const was = planFacts(before.plan, names)[label] ?? ""; return { label, before: was, after, changed: was !== after }; }) : [];
    return [{ campaignId: c.id, name: c.name, href: routes.campaign(c.id), createdAt: c.created_at, changes: c.plan.learned, compared: before ? { name: before.name, rows } : null }];
  }).slice(0, 8);
}
function planFacts(p: CampaignPlan, names: Map<string, string>): Record<string, string> {
  const daily = p.platforms.reduce((s, x) => s + x.dailyBudget, 0), share = (b: number) => (daily > 0 ? ` ${Math.round((b / daily) * 100)}%` : ""), days = p.startsOn <= p.endsOn ? daysInclusive(p.startsOn, p.endsOn) : 0;
  return {
    Platforms: [...p.platforms].sort((a, b) => b.dailyBudget - a.dailyBudget).map((x) => `${names.get(x.platform satisfies Platform) ?? x.platform}${share(x.dailyBudget)}`).join(", "), Audiences: p.groups.map((g) => g.name).join(", "),
    Formats: [...p.formats].sort().join(", "), "Ads per audience": String(p.adsPerGroup), Budget: `${formatMoney(p.totalBudget, p.currency)}${days ? ` over ${days} days` : ""}`,
  };
}
