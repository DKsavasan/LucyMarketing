import type { SuccessTarget } from "../domain/campaign.ts";
import type { InsightDraft, InsightKind } from "../domain/insights.ts";
import type { AdFormat, Goal, PlainStatus, Platform } from "../domain/platforms.ts";
import type { InsightParams, InsightRuleRow, ParsedInsightRules } from "./insight-params.ts";
import { parseInsightRules } from "./insight-params.ts";
import type { AdditiveValues, RangeReach, Summary } from "./metrics.ts";
import { aggregate, divide, formatMoney, formatNumber, formatPercent, ratios } from "./metrics.ts";
import type { Arm } from "./sampling.ts";
import { beliefs, roundAmount } from "./sampling.ts";
import { chanceHigher, rateRatioPValue } from "./stats.ts";
import { DAY_MS, dateInZone, daysBetween, daysInclusive, startOfDay } from "./time.ts";

/** goals.result_singular and result_plural, for example sale and sales. */
export interface ResultWords { singular: string; plural: string }

export interface InsightCampaign {
  id: string; name: string; goal: Goal; currency: string; words: ResultWords;
  targetCost: number | null; totalBudget: number | null; startsOn: string; endsOn: string; /** Where the spending plan counts from: the launch, or the last time a person changed the budget. */ countFrom?: PaceStart | null; landingUrl?: string | null;
}
export interface InsightPlatform { platform: Platform; name: string; status: PlainStatus; totals: AdditiveValues; dailyBudget: number; minDailyBudget: number }
export interface InsightGroup { id: string; name: string; isTest: boolean; daysLive: number; /** The last 7 days only. */ lastWeek: AdditiveValues }
export interface InsightDay {
  date: string; platform: Platform; values: AdditiveValues;
  /** Views per person on that platform on that day. Never worked out across platforms. */
  frequency?: number | null;
}
export interface InsightAd { id: string; name: string; groupId: string; format: AdFormat; status: PlainStatus; totals: AdditiveValues; daily: InsightDay[] }
export interface InsightSlice { breakdown: string; value: string; label?: string | null; values: AdditiveValues }
export type Problem =
  | { kind: "ad_rejected"; platform: Platform; adId: string; adName: string; reason: string | null; replacementAdId?: string | null; dailyBudget?: number | null }
  | { kind: "payment_failed"; platform: Platform; detail?: string | null }
  | { kind: "pixel_silent"; platform: Platform; silentHours: number }
  | { kind: "connection_expiring"; platform: Platform; expiresAt: string }
  | { kind: "connection_lost"; platform: Platform; detail?: string | null };
export interface MarketChange { id: string; competitor: string; what: string; why?: string | null; url?: string | null; detectedAt: string }

/** One campaign. All money is in one currency (the workspace's): spend, budgets, minimums and target. */
export interface InsightInput {
  now: Date; timeZone: string; locale?: string;
  campaign: InsightCampaign;
  platforms: InsightPlatform[]; groups: InsightGroup[]; ads: InsightAd[];
  slices?: InsightSlice[]; problems?: Problem[]; marketChanges?: MarketChange[];
  /** What is normal for this goal, from the brand's history or the benchmarks table. */
  normal?: { conversionRate?: number | null };
  /** Where an "open" action leads. */
  links: { campaign: string; connections: string; market?: string; /** Where the whole budget can be changed. */ budget?: string; /** Where a copy of this campaign with another goal is started. */ copy?: string };
}

const HORIZON_DAYS = 7;
const num = (v: number | null | undefined) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const pos = (v: number | null | undefined) => Math.max(0, num(v));
const LIVE = new Set<PlainStatus>(["live", "learning"]);
const cents = (v: number) => Math.round(v * 100) / 100;

/**
 * The count a goal is judged by. Awareness is judged per 1,000 people reached, so its results are counted in thousands, which makes every
 * "cost per result" below a cost per 1,000 people, the same unit as a cpm_reach target. Views stand in when a platform reports no people.
 */
export function judgedResults(goal: Goal, v: AdditiveValues): number { return goal === "awareness" ? (pos(v.results) || pos(v.impressions)) / 1000 : pos(v.results); }
/** With no results yet, the true cost is at least what has been spent so far. */
const costSoFar = (spend: number, results: number) => (results > 0 ? spend / results : spend);
/** What an amount wastes when the same results cost `cheap` elsewhere instead of `dear` here. */
const waste = (amount: number, cheap: number, dear: number) => (dear > 0 ? Math.max(0, amount * (1 - cheap / dear)) : 0);

function talk(c: Pick<InsightCampaign, "goal" | "currency" | "words">, locale?: string) {
  const money = (v: number) => formatMoney(v, c.currency, { locale });
  const awareness = c.goal === "awareness", n = (v: number) => formatNumber(v, { locale, digits: 0 });
  return {
    money,
    count: (v: number) => (awareness ? `${n(v * 1000)} ${c.words.plural}` : `${n(v)} ${Math.round(v) === 1 ? c.words.singular : c.words.plural}`),
    more: (v: number) => (awareness ? `reach about ${n(v * 1000)} more people` : `bring about ${n(v)} more ${Math.round(v) === 1 ? c.words.singular : c.words.plural}`),
    per: (cost: number) => `${money(cost)} per ${awareness ? `1,000 ${c.words.plural}` : c.words.singular}`,
    things: c.words.plural,
    brings: awareness ? "reaches people" : `brings ${c.words.plural}`,
    nothing: awareness ? "without reaching anyone" : `without bringing any ${c.words.plural}`,
    percent: (v: number) => formatPercent(v, { locale }),
  };
}
/** Completes "for ...": "half the cost of X", "28% less than X". */
function lessThan(ratio: number, other: string): string {
  if (ratio >= 0.46 && ratio <= 0.54) return `half the cost of ${other}`;
  if (ratio >= 0.31 && ratio <= 0.36) return `a third of the cost of ${other}`;
  if (ratio >= 0.23 && ratio <= 0.27) return `a quarter of the cost of ${other}`;
  return `${Math.round((1 - ratio) * 100)}% less than ${other}`;
}

/* ---------- Enough data? ---------- */

export interface Readiness { enough: boolean; spent: number; needed: number; message: string | null }
/** The guard every judgement goes through. Without a target there is nothing to measure against, so it is always too early. */
export function readiness(spent: number, targetCost: number | null, multiple: number, currency: string, locale?: string): Readiness {
  const needed = targetCost && targetCost > 0 ? targetCost * multiple : Infinity, spend = pos(spent);
  if (spend >= needed) return { enough: true, spent: spend, needed, message: null };
  const money = (v: number) => formatMoney(v, currency, { locale });
  return { enough: false, spent: spend, needed, message: Number.isFinite(needed) ? `Too early to tell. ${money(spend)} spent of the ${money(needed)} needed to judge it.` : "Too early to tell. There is no target cost to judge it against yet." };
}

/** The target, or the campaign's own average until somebody sets one. */
export function referenceCost(i: Pick<InsightInput, "campaign" | "platforms">): number | null {
  if (i.campaign.targetCost && i.campaign.targetCost > 0) return i.campaign.targetCost;
  const spend = i.platforms.reduce((s, p) => s + pos(p.totals.spend), 0), results = i.platforms.reduce((s, p) => s + judgedResults(i.campaign.goal, p.totals), 0);
  return spend > 0 && results > 0 ? spend / results : null;
}

/* ---------- Pacing ---------- */

/** A moment, and what had been spent by then. */
export interface PaceStart { at: Date; spent: number }
export interface Pace {
  state: "not_started" | "on_track" | "fast" | "slow" | "ended";
  spent: number; budget: number; expected: number;
  /** Days gone, counting part of today, and days in total. */
  elapsedDays: number; totalDays: number; remainingDays: number;
  /** Daily spend that would land exactly on the budget. */
  neededPerDay: number;
  /** Average daily spend since the counting started. */
  perDay: number;
}
export function pace(i: { startsOn: string; endsOn: string; totalBudget: number; spent: number; now: Date; timeZone: string; tolerance: number; /** Ads that go live in the evening cannot spend that whole day, and a budget changed halfway starts a new plan. Without it, counting starts with the first day. */ from?: PaceStart | null; /** Days to count before calling it fast or slow. Platforms never spread a budget evenly over hours, and numbers arrive late. */ minDays?: number }): Pace {
  const dayStart = startOfDay(i.startsOn, i.timeZone).getTime(), allDays = Math.max(1, daysInclusive(i.startsOn, i.endsOn)), before = Math.max(0, num(i.from?.spent));
  const missed = Math.min(allDays - 0.01, Math.max(0, ((i.from?.at.getTime() ?? dayStart) - dayStart) / DAY_MS)), totalDays = allDays - missed;
  const elapsedDays = Math.min(totalDays, Math.max(0, (i.now.getTime() - dayStart) / DAY_MS - missed));
  const spent = num(i.spent), budget = pos(i.totalBudget), expected = Math.min(before, budget) + (Math.max(0, budget - before) * elapsedDays) / totalDays, remainingDays = totalDays - elapsedDays;
  const over = daysBetween(i.endsOn, dateInZone(i.now, i.timeZone)) > 0;
  const state: Pace["state"] = elapsedDays === 0 ? "not_started" : over ? "ended" : budget === 0 || elapsedDays < (i.minDays ?? 0) || Math.abs(spent - expected) <= i.tolerance * expected ? "on_track" : spent > expected ? "fast" : "slow";
  return { state, spent, budget, expected, elapsedDays, totalDays, remainingDays, neededPerDay: remainingDays > 0 ? Math.max(0, budget - spent) / Math.max(1, remainingDays) : 0, perDay: Math.max(0, spent - before) / Math.max(1, elapsedDays) };
}

/* ---------- Fatigue ---------- */

export interface Fatigue { platform: Platform; ctrBefore: number; ctrNow: number; drop: number; frequencyBefore: number | null; frequencyNow: number | null; spendPerDay: number }
/** The last `fatigueDays` days against the same number before them, on one platform at a time. Null when the ad is holding up. */
export function detectFatigue(ad: Pick<InsightAd, "daily">, p: InsightParams["ad_tiring"]): Fatigue | null {
  let worst: Fatigue | null = null;
  for (const platform of new Set(ad.daily.map((d) => d.platform))) {
    const days = ad.daily.filter((d) => d.platform === platform && pos(d.values.impressions) > 0).sort((a, b) => a.date.localeCompare(b.date));
    const recent = days.slice(-p.fatigueDays), before = days.slice(-2 * p.fatigueDays, -p.fatigueDays);
    if (recent.length < p.fatigueDays || before.length < p.fatigueDays) continue;
    const now = aggregate(recent.map((d) => d.values)), then = aggregate(before.map((d) => d.values));
    if (Math.min(pos(now.impressions), pos(then.impressions)) < (p.fatigueMinImpressions ?? 0)) continue;
    const ctrNow = ratios(now).ctr, ctrBefore = ratios(then).ctr;
    if (ctrNow === null || ctrBefore === null || ctrBefore <= 0) continue;
    const drop = 1 - ctrNow / ctrBefore;
    if (drop < p.fatigueCtrDrop) continue;
    // One bad day is not a trend: allow a single good day among the recent ones
    if (recent.filter((d) => (ratios(d.values).ctr ?? 0) < ctrBefore).length < Math.max(1, recent.length - 1)) continue;
    const average = (list: InsightDay[]) => {
      const known = list.filter((d) => typeof d.frequency === "number" && d.frequency > 0), views = known.reduce((s, d) => s + pos(d.values.impressions), 0);
      return views > 0 ? known.reduce((s, d) => s + num(d.frequency) * pos(d.values.impressions), 0) / views : null;
    };
    const frequencyNow = average(recent), frequencyBefore = average(before);
    if (p.fatigueFrequencyRise !== undefined && (frequencyNow === null || frequencyBefore === null || frequencyNow < frequencyBefore * (1 + p.fatigueFrequencyRise))) continue;
    if (p.fatigueMinFrequency !== undefined && (frequencyNow === null || frequencyNow < p.fatigueMinFrequency)) continue;
    if (!worst || drop > worst.drop) worst = { platform, ctrBefore, ctrNow, drop, frequencyBefore, frequencyNow, spendPerDay: pos(now.spend) / recent.length };
  }
  return worst;
}

/* ---------- Breakdown slices ---------- */

const dayNames = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const title = (text: string) => /^ios$/i.test(text) ? "iOS" : text.charAt(0).toUpperCase() + text.slice(1).replaceAll("_", " ");
/** Breakdowns asked for together, such as age and gender, arrive joined; this takes them apart. */
export function sliceParts(breakdown: string, value: string): Record<string, string> {
  const keys = breakdown.split(/\s*[,|+]\s*/), values = value.split(/\s*[,|]\s*/);
  return keys.length > 1 && keys.length === values.length ? Object.fromEntries(keys.map((k, i) => [k, values[i] ?? ""])) : { [breakdown]: value };
}
/** "Women 25 to 34", "Germany", "Reels". */
export function sliceLabel(breakdown: string, value: string, locale = "en"): string {
  const parts = sliceParts(breakdown, value);
  const g = parts.gender?.toLowerCase();
  const who = g === "female" || g === "women" || g === "f" ? "Women" : g === "male" || g === "men" || g === "m" ? "Men" : null;
  const age = parts.age?.replace(/^age_/i, "").replace(/(\d)\s*[-_–]\s*(\d)/, "$1 to $2").replace(/^(\d+)\+$/, "$1 and over");
  const out: string[] = [];
  if (age || parts.gender !== undefined) out.push([who ?? (age ? "People" : title(parts.gender ?? "")), age].filter(Boolean).join(" "));
  for (const [key, v] of Object.entries(parts)) {
    if (key === "age" || key === "gender") continue;
    if (key === "country" && /^[A-Za-z]{2}$/.test(v)) { try { out.push(new Intl.DisplayNames([locale], { type: "region" }).of(v.toUpperCase()) ?? v); continue; } catch { /* fall through to the raw value */ } }
    out.push(dayNames.includes(v.toLowerCase()) ? `${title(v.toLowerCase())}s` : title(v));
  }
  return out.join(", ");
}

export interface StandoutSlice { breakdown: string; value: string; label: string; direction: "cheaper" | "dearer"; cost: number; restCost: number; ratio: number; results: number; spend: number; restSpend: number; pValue: number }
/**
 * Slices whose cost per result clearly differs from everyone else in the same breakdown: enough results, a big enough gap, and a gap that
 * luck alone would rarely produce, counting how many slices were looked at.
 */
export function standoutSlices(slices: readonly InsightSlice[], p: InsightParams["surprise_audience"], goal: Goal, locale?: string): StandoutSlice[] {
  const out: StandoutSlice[] = [];
  for (const breakdown of new Set(slices.map((s) => s.breakdown))) {
    const merged = new Map<string, InsightSlice[]>();
    for (const s of slices) if (s.breakdown === breakdown) merged.set(s.value, [...(merged.get(s.value) ?? []), s]);
    const rows = [...merged].map(([value, list]) => { const v = aggregate(list.map((s) => s.values)); return { value, label: list[0]?.label || sliceLabel(breakdown, value, locale), spend: pos(v.spend), results: judgedResults(goal, v) }; });
    if (rows.length < 2) continue;
    const spend = rows.reduce((s, r) => s + r.spend, 0), results = rows.reduce((s, r) => s + r.results, 0);
    for (const r of rows) {
      if (/^(unknown|undetermined|other|)$/i.test(r.value)) continue;
      const restSpend = spend - r.spend, restResults = results - r.results;
      if (r.spend <= 0 || restSpend <= 0 || Math.min(r.results + restResults, Math.max(r.results, restResults)) < p.sliceMinResults) continue;
      const cost = costSoFar(r.spend, r.results), restCost = costSoFar(restSpend, restResults), ratio = cost / restCost;
      const cheaper = ratio <= p.sliceCostRatio && r.results >= p.sliceMinResults, dearer = ratio >= 1 / p.sliceCostRatio && restResults >= p.sliceMinResults;
      if (!cheaper && !dearer) continue;
      const pValue = Math.min(1, rateRatioPValue(r.results, r.spend, restResults, restSpend) * rows.length);
      if (p.sliceMaxPValue !== undefined && pValue > p.sliceMaxPValue) continue;
      out.push({ breakdown, value: r.value, label: r.label, direction: cheaper ? "cheaper" : "dearer", cost, restCost, ratio, results: r.results, spend: r.spend, restSpend, pValue });
    }
  }
  return out.sort((a, b) => waste(b.spend, Math.min(b.cost, b.restCost), Math.max(b.cost, b.restCost)) - waste(a.spend, Math.min(a.cost, a.restCost), Math.max(a.cost, a.restCost)));
}

/* ---------- Detecting ---------- */

const SEVERITY_ORDER = { urgent: 0, warn: 1, good: 2, info: 3 } as const;
export const rankInsights = (list: readonly InsightDraft[]): InsightDraft[] => [...list].sort((a, b) => (b.moneyAtStake ?? -1) - (a.moneyAtStake ?? -1) || SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);

type Rules = readonly InsightRuleRow[] | ParsedInsightRules;
const paramsOf = (rules: Rules): Partial<InsightParams> => ("params" in rules ? rules.params : parseInsightRules(rules).params);
const asArm = (goal: Goal, x: { id: string; platform?: Platform; totals: AdditiveValues }): Arm => ({ id: x.id, name: x.id, platform: x.platform ?? "meta", spend: pos(x.totals.spend), results: judgedResults(goal, x.totals) });
function chanceCheaper(goal: Goal, a: AdditiveValues, b: AdditiveValues, reference: number): number {
  const [x, y] = beliefs([asArm(goal, { id: "a", totals: a }), asArm(goal, { id: "b", totals: b })], reference);
  return x && y ? chanceHigher(x, y) : 0.5;
}

interface AdStanding { ad: InsightAd; rest: AdditiveValues | null; spend: number; results: number; cost: number; restSpend: number; restCost: number; ready: boolean; dailySpend: number }
function standing(i: InsightInput, ad: InsightAd, reference: number | null, multiple: number): AdStanding {
  // A running ad is compared with the ads running next to it, so a paused star never makes every remaining ad look weak
  const goal = i.campaign.goal, siblings = i.ads.filter((a) => a.groupId === ad.groupId && a.id !== ad.id && pos(a.totals.spend) > 0 && (!LIVE.has(ad.status) || LIVE.has(a.status)));
  const rest = siblings.length ? aggregate(siblings.map((a) => a.totals)) : null;
  const spend = pos(ad.totals.spend), results = judgedResults(goal, ad.totals), restSpend = pos(rest?.spend);
  const dates = [...new Set(ad.daily.map((d) => d.date))].sort().slice(-HORIZON_DAYS);
  const recent = ad.daily.filter((d) => dates.includes(d.date)).reduce((s, d) => s + pos(d.values.spend), 0);
  const age = Math.max(1, daysBetween(i.campaign.startsOn, dateInZone(i.now, i.timeZone)));
  return { ad, rest, spend, results, cost: costSoFar(spend, results), restSpend, restCost: rest ? costSoFar(restSpend, judgedResults(goal, rest)) : 0, ready: readiness(spend, reference, multiple, i.campaign.currency).enough, dailySpend: dates.length ? recent / dates.length : spend / age };
}
function isWinner(i: InsightInput, s: AdStanding, p: InsightParams["winner_found"], reference: number): boolean {
  return s.rest !== null && s.results > 0 && s.restSpend >= reference * p.minSpendMultipleOfTarget && s.results >= (p.minResults ?? 0) && s.cost <= s.restCost * p.winnerMaxCostRatio
    && (p.minConfidence === undefined || chanceCheaper(i.campaign.goal, s.ad.totals, s.rest, reference) >= p.minConfidence);
}
/** An ad that meets the target is never weak, however well the ads next to it do. */
function isWeak(i: InsightInput, s: AdStanding, p: InsightParams["weak_ad"], reference: number): boolean {
  return s.rest !== null && s.cost > reference && s.restSpend >= reference * p.minSpendMultipleOfTarget && judgedResults(i.campaign.goal, s.rest) > 0 && s.cost >= s.restCost * p.weakMinCostRatio
    && (p.minConfidence === undefined || chanceCheaper(i.campaign.goal, s.rest, s.ad.totals, reference) >= p.minConfidence);
}

export function marketChangeInsights(changes: readonly MarketChange[], rules: Rules, now: Date, href: string): InsightDraft[] {
  const p = paramsOf(rules).market_change;
  if (!p) return [];
  return changes.filter((c) => { const age = now.getTime() - new Date(c.detectedAt).getTime(); return age >= 0 && age <= p.maxAgeDays * DAY_MS; }).map((c) => ({
    kind: "market_change", severity: "info", what: `${c.competitor}: ${c.what}`, why: c.why || "Buyers comparing you side by side will see this, so it may be worth answering in your next ads.", moneyAtStake: null,
    actionLabel: "See what changed", action: { type: "open", href: c.url || href, label: "See what changed" }, evidence: [{ label: "Competitor", value: c.competitor }, { label: "Noticed", value: c.detectedAt.slice(0, 10) }], dedupeKey: `market_change:${c.id}`,
  }));
}

/**
 * Everything worth telling the user about one campaign, the most money at stake first. A kind with no usable insight_rules row stays quiet.
 * Nothing is judged before it has enough spend.
 */
export function detectInsights(input: InsightInput, rules: Rules): InsightDraft[] {
  const p = paramsOf(rules), { campaign: c } = input, goal = c.goal, t = talk(c, input.locale), out: InsightDraft[] = [];
  type Draft = Omit<InsightDraft, "kind" | "dedupeKey" | "campaignId" | "moneyAtStake"> & { money: number | null };
  const draft = (kind: InsightKind, key: string, { money, ...rest }: Draft): InsightDraft => ({ ...rest, kind, dedupeKey: `${kind}:${c.id}${key ? `:${key}` : ""}`, campaignId: c.id, moneyAtStake: money === null || !Number.isFinite(money) ? null : cents(money) });
  const add = (kind: InsightKind, key: string, d: Draft) => { out.push(draft(kind, key, d)); };
  /** One ad gets one complaint, the costliest, so the user is never asked to pause and refresh the same ad. */
  const complaints = new Map<string, InsightDraft>();
  const complain = (adId: string, d: InsightDraft) => { const seen = complaints.get(adId); if (!seen || (d.moneyAtStake ?? 0) > (seen.moneyAtStake ?? 0)) complaints.set(adId, d); };
  if (p.market_change) out.push(...marketChangeInsights(input.marketChanges ?? [], rules, input.now, input.links.market ?? input.links.campaign));

  const today = dateInZone(input.now, input.timeZone), daysLeft = daysInclusive(today, c.endsOn);
  if (daysLeft <= 0) return rankInsights(out);
  const horizon = Math.min(HORIZON_DAYS, daysLeft), overHorizon = horizon === 1 ? "today" : `over the next ${horizon} days`;
  const reference = referenceCost(input);
  const platformName = (key: Platform) => input.platforms.find((x) => x.platform === key)?.name ?? key;
  const whole = aggregate(input.platforms.map((x) => x.totals));
  const pixelSilent = new Set((input.problems ?? []).filter((x) => x.kind === "pixel_silent").map((x) => x.platform));

  if (p.something_broke) for (const problem of input.problems ?? []) {
    const on = input.platforms.find((x) => x.platform === problem.platform), name = platformName(problem.platform), daily = pos(on?.dailyBudget), atRisk = daily * horizon;
    const waiting = atRisk > 0 ? `${t.money(atRisk)} of budget ${overHorizon} cannot be used until this is fixed.` : "Nothing runs there until this is fixed.";
    const key = `${problem.kind}:${problem.platform}`, base = { severity: "urgent" as const, platform: problem.platform };
    if (problem.kind === "ad_rejected") {
      const liveHere = Math.max(1, input.ads.filter((a) => LIVE.has(a.status)).length), share = pos(problem.dailyBudget ?? daily / liveHere) * horizon;
      const swap = problem.replacementAdId;
      add("something_broke", `${key}:${problem.adId}`, { ...base, adId: problem.adId, money: share, what: `${name} rejected "${problem.adName}"${problem.reason ? `: ${problem.reason.replace(/\.$/, "")}` : ""}.`, why: share > 0 ? `About ${t.money(share)} of budget ${overHorizon} has one ad fewer to work with.` : "That audience has one ad fewer to work with.",
        actionLabel: swap ? "Use the runner-up instead" : "Make a version that follows the rule", action: swap ? { type: "swap_ad", rejectedAdId: problem.adId, replacementAdId: swap, platform: problem.platform } : { type: "refresh_creative", adId: problem.adId, instruction: `${name} rejected this ad${problem.reason ? ` because: ${problem.reason}` : ""}. Keep the idea and remove what broke the rule.` },
        evidence: [{ label: "Platform", value: name }, { label: "Reason given", value: problem.reason ?? "None given" }] });
    } else if (problem.kind === "payment_failed") {
      add("something_broke", key, { ...base, money: atRisk, what: `${name} could not charge your payment method.`, why: waiting, actionLabel: "Fix the payment method", action: { type: "open", href: input.links.connections, label: "Fix the payment method" }, evidence: [{ label: "Platform", value: name }, ...(problem.detail ? [{ label: "What it said", value: problem.detail }] : [])] });
    } else if (problem.kind === "connection_lost") {
      add("something_broke", key, { ...base, money: atRisk, what: `${name} is no longer connected.`, why: "Results have stopped coming in and changes cannot be sent until you reconnect.", actionLabel: `Reconnect ${name}`, action: { type: "reconnect", platform: problem.platform }, evidence: [{ label: "Platform", value: name }, ...(problem.detail ? [{ label: "What it said", value: problem.detail }] : [])] });
    } else if (problem.kind === "connection_expiring") {
      const days = (new Date(problem.expiresAt).getTime() - input.now.getTime()) / DAY_MS;
      if (days > p.something_broke.expiryWarningDays) continue;
      const gone = days <= 0, lost = daily * Math.max(0, horizon - Math.max(0, days));
      add("something_broke", key, { ...base, severity: days <= 1 ? "urgent" : "warn", money: lost, what: gone ? `Your ${name} connection has expired.` : `Your ${name} connection ends in ${Math.ceil(days)} ${Math.ceil(days) === 1 ? "day" : "days"}.`, why: gone ? "Results have stopped coming in and changes cannot be sent until you reconnect." : "After that, results stop coming in and changes cannot be sent.", actionLabel: `Reconnect ${name}`, action: { type: "reconnect", platform: problem.platform }, evidence: [{ label: "Ends", value: problem.expiresAt.slice(0, 10) }] });
    } else if (problem.silentHours >= p.something_broke.pixelSilentHours && goal !== "awareness" && goal !== "traffic") {
      add("something_broke", key, { ...base, money: atRisk, what: `Your site has not told ${name} about ${t.things} for ${formatNumber(problem.silentHours, { digits: 0 })} hours.`, why: `People still click, so the pixel, the small code on your site that counts ${t.things}, may be broken. ${atRisk > 0 ? `${t.money(atRisk)} ${overHorizon} would be spent` : "Money is being spent"} without ${name} knowing which ads bring ${t.things}.`, actionLabel: "Check the pixel", action: { type: "open", href: input.links.connections, label: "Check the pixel" }, evidence: [{ label: "Silent for", value: `${formatNumber(problem.silentHours, { digits: 0 })} hours` }] });
    }
  }

  if (reference !== null) for (const group of new Set(input.ads.map((a) => a.groupId))) {
    const live = input.ads.filter((a) => a.groupId === group && LIVE.has(a.status));
    const groupName = input.groups.find((g) => g.id === group)?.name ?? "this audience";
    if (p.winner_found) {
      const rule = p.winner_found;
      const best = live.map((a) => standing(input, a, reference, rule.minSpendMultipleOfTarget)).filter((s) => s.ready && isWinner(input, s, rule, reference)).sort((a, b) => a.cost - b.cost)[0];
      if (best) {
        const restDaily = live.filter((a) => a.id !== best.ad.id).reduce((s, a) => s + standing(input, a, reference, 1).dailySpend, 0), money = waste(restDaily, best.cost, best.restCost) * horizon;
        add("winner_found", best.ad.id, { severity: "good", money, adId: best.ad.id, groupId: group, what: `"${best.ad.name}" is your winner in ${groupName}: ${t.per(best.cost)}, against ${t.money(best.restCost)} for the other ads.`,
          why: money >= 1 ? `If the other ads here cost as little, you would save about ${t.money(money)} ${overHorizon}.` : `It ${t.brings} for ${lessThan(best.cost / best.restCost, "the ads next to it")}.`,
          actionLabel: "Make 3 new versions", action: { type: "make_variants", adId: best.ad.id, count: 3, instruction: "Keep what makes this ad work: the same idea, offer and promise. Change the opening and the picture in each version." },
          evidence: [{ label: "This ad", value: `${t.count(best.results)} for ${t.money(best.spend)}` }, { label: "The other ads", value: `${t.per(best.restCost)}, ${t.money(best.restSpend)} spent` }] });
      }
    }
    if (p.weak_ad && live.length > 1) {
      const rule = p.weak_ad;
      for (const s of live.map((a) => standing(input, a, reference, rule.minSpendMultipleOfTarget))) {
        if (!s.ready || !isWeak(input, s, rule, reference)) continue;
        const money = waste(s.dailySpend, s.restCost, s.cost) * horizon;
        complain(s.ad.id, draft("weak_ad", s.ad.id, { severity: "warn", money, adId: s.ad.id, groupId: group,
          what: s.results > 0 ? `"${s.ad.name}" costs ${t.per(s.cost)}, against ${t.money(s.restCost)} for the other ads in ${groupName}.` : `"${s.ad.name}" has spent ${t.money(s.spend)} ${t.nothing}.`,
          why: `Pausing it frees about ${t.money(s.dailySpend * horizon)} ${overHorizon} for ads that work better.`, actionLabel: "Pause this ad", action: { type: "pause_ad", adId: s.ad.id },
          evidence: [{ label: "This ad", value: `${t.count(s.results)} for ${t.money(s.spend)}` }, { label: "The other ads", value: t.per(s.restCost) }] }));
      }
    }
  }

  for (const ad of input.ads.filter((a) => LIVE.has(a.status))) {
    if (p.ad_tiring) {
      const f = detectFatigue(ad, p.ad_tiring);
      if (f) {
        const money = f.spendPerDay * f.drop * horizon, name = platformName(f.platform);
        complain(ad.id, draft("ad_tiring", `${ad.id}:${f.platform}`, { severity: "warn", money, adId: ad.id, groupId: ad.groupId, platform: f.platform, what: `People are tiring of "${ad.name}" on ${name}. Clicks per view fell ${Math.round(f.drop * 100)}% in ${p.ad_tiring?.fatigueDays} days.`,
          why: `Each click now costs more. At this rate about ${t.money(money)} ${overHorizon} buys nothing extra.`, actionLabel: "Swap in a fresh version", action: { type: "refresh_creative", adId: ad.id, instruction: "Keep the idea and the offer. Use a new opening line and a clearly different picture, because the same people have seen this one several times." },
          evidence: [{ label: "Click-through rate", value: `${t.percent(f.ctrBefore)} to ${t.percent(f.ctrNow)}` }, ...(f.frequencyNow !== null && f.frequencyBefore !== null ? [{ label: "Times each person sees it", value: `${formatNumber(f.frequencyBefore, { digits: 1 })} to ${formatNumber(f.frequencyNow, { digits: 1 })}` }] : [])] }));
      }
    }
    if (p.weak_opening && ad.format === "video") {
      const hook = ratios(ad.totals).hook_rate, floor = p.weak_opening.hookRateFloor, seen = pos(ad.totals.impressions);
      if (hook !== null && hook < floor && seen >= (p.weak_opening.hookMinImpressions ?? 1)) {
        const s = standing(input, ad, reference, 1), money = s.dailySpend * (1 - hook / floor) * horizon;
        complain(ad.id, draft("weak_opening", ad.id, { severity: "warn", money, adId: ad.id, groupId: ad.groupId, what: `${t.percent(hook) === t.percent(floor) ? "Fewer than" : "Only"} ${t.percent(hook)} of people keep watching "${ad.name}" past the opening.`, why: `A video that holds people usually keeps at least ${t.percent(floor)}. Most of what this one spends is gone before your offer appears.`,
          actionLabel: "Make a stronger opening", action: { type: "regenerate_hook", adId: ad.id }, evidence: [{ label: "Keep watching", value: t.percent(hook) }, { label: "Times shown", value: formatNumber(seen) }] }));
      }
    }
  }

  out.push(...complaints.values());

  if (p.better_platform && reference !== null) {
    const rule = p.better_platform;
    const ready = input.platforms.filter((x) => LIVE.has(x.status) && readiness(pos(x.totals.spend), reference, rule.minSpendMultipleOfTarget, c.currency).enough)
      .map((x) => { const results = judgedResults(goal, x.totals); return { x, results, cost: costSoFar(pos(x.totals.spend), results) }; }).sort((a, b) => a.cost - b.cost);
    const best = ready.find((r) => r.results > 0), worst = ready.at(-1);
    if (best && worst && best !== worst && best.cost <= worst.cost * rule.platformGapRatio && (rule.minConfidence === undefined || chanceCheaper(goal, best.x.totals, worst.x.totals, reference) >= rule.minConfidence)) {
      const spare = Math.min(pos(worst.x.dailyBudget) - pos(worst.x.minDailyBudget), pos(worst.x.dailyBudget) * (rule.maxMoveShare ?? 1)), amount = roundAmount(spare, c.currency);
      const gain = amount * (1 / best.cost - (worst.results > 0 ? 1 / worst.cost : 0)), money = waste(amount > 0 ? amount : pos(worst.x.dailyBudget), best.cost, worst.cost) * horizon;
      add("better_platform", `${worst.x.platform}:${best.x.platform}`, { severity: "info", money, platform: best.x.platform,
        what: worst.results > 0 ? `${best.x.name} ${t.brings} for ${lessThan(best.cost / worst.cost, worst.x.name)}.` : `${worst.x.name} has spent ${t.money(pos(worst.x.totals.spend))} ${t.nothing}, while ${best.x.name} gets them for ${t.money(best.cost)}${goal === "awareness" ? " per 1,000" : " each"}.`,
        why: amount > 0 && goal !== "awareness" && gain * horizon < 0.5 ? `${t.money(amount)} a day is a small step. It may not bring an extra ${c.words.singular} ${overHorizon}, but so far the same money goes further on ${best.x.name}.` : amount > 0 ? `Moving ${t.money(amount)} a day would ${t.more(gain * horizon)} ${overHorizon} for the same money.` : `${worst.x.name} is already at its minimum budget, so the choice is to keep it or stop it there.`,
        actionLabel: amount > 0 ? `Move ${t.money(amount)} a day from ${worst.x.name} to ${best.x.name}` : `Look at ${worst.x.name}`,
        action: amount > 0 ? { type: "move_budget", from: { platform: worst.x.platform, groupId: null }, to: { platform: best.x.platform, groupId: null }, amountPerDay: amount } : { type: "open", href: `${input.links.campaign}${input.links.campaign.includes("?") ? "&" : "?"}platform=${worst.x.platform}`, label: `Look at ${worst.x.name}` },
        evidence: [best, worst].map((r) => ({ label: r.x.name, value: `${t.count(r.results)} for ${t.money(pos(r.x.totals.spend))}` })) });
    }
  }

  const normal = input.normal?.conversionRate ?? null;
  // Results that are missing altogether point at the pixel, not at the page
  if (p.landing_leak && goal !== "awareness" && goal !== "traffic" && normal && normal > 0 && whole.results !== null) {
    const counted = aggregate(input.platforms.filter((x) => !pixelSilent.has(x.platform)).map((x) => x.totals)), clicks = pos(counted.link_clicks), rate = divide(pos(counted.results), counted.link_clicks);
    if (clicks > 0 && clicks >= p.landing_leak.leakMinClicks && rate !== null && rate <= normal * p.landing_leak.leakConversionRatio) {
      const daily = input.ads.filter((a) => LIVE.has(a.status)).reduce((s, a) => s + standing(input, a, reference, 1).dailySpend, 0), money = daily * (1 - rate / normal) * horizon;
      add("landing_leak", "", { severity: "warn", money, what: `${formatNumber(clicks)} clicks brought ${pos(counted.results) < 1 ? `no ${t.things}` : `only ${t.count(pos(counted.results))}`}.`, why: `That is ${t.percent(rate)} of clicks, where about ${t.percent(normal)} is usual. The ads are doing their part, so the page is where people give up.`,
        actionLabel: "Try a different page", action: { type: "change_destination", campaignId: c.id, currentUrl: c.landingUrl ?? null }, evidence: [{ label: "Clicks", value: formatNumber(clicks) }, { label: title(t.things), value: formatNumber(pos(counted.results)) }, { label: "Usual rate", value: t.percent(normal) }] });
    }
  }

  if (p.surprise_audience && input.slices?.length) {
    const found = standoutSlices(input.slices, p.surprise_audience, goal, input.locale).find((s) => s.direction === "cheaper");
    const home = [...input.groups].filter((g) => !g.isTest).sort((a, b) => pos(b.lastWeek.spend) - pos(a.lastWeek.spend))[0] ?? input.groups[0];
    if (found && home) {
      const days = Math.max(1, Math.min(HORIZON_DAYS, daysBetween(c.startsOn, today))), money = (waste(Math.min(found.spend, found.restSpend), found.cost, found.restCost) / days) * horizon;
      const parts = sliceParts(found.breakdown, found.value);
      add("surprise_audience", `${found.breakdown}:${found.value}`, { severity: "good", money, groupId: home.id, what: goal === "awareness" ? `You reach ${found.label} for ${lessThan(found.ratio, "everyone else")}.` : `${found.label} ${"age" in parts || "gender" in parts || found.label.endsWith("s") ? "bring" : "brings"} ${t.things} for ${lessThan(found.ratio, "everyone else")}.`, why: `${t.money(found.cost)} against ${t.money(found.restCost)}. An audience of their own gets them more of the budget.`,
        actionLabel: "Make it its own audience", action: { type: "split_audience", groupId: home.id, slice: parts, name: found.label }, evidence: [{ label: found.label, value: `${t.count(found.results)} for ${t.money(found.spend)}` }, { label: "Everyone else", value: t.per(found.restCost) }] });
    }
  }

  if (p.stuck_learning && goal !== "awareness") {
    const rule = p.stuck_learning, need = rule.learningResultsPerWeek, stuck = input.groups.filter((g) => !g.isTest && g.daysLive >= (rule.learningMinDays ?? 0) && pos(g.lastWeek.spend) > 0 && pos(g.lastWeek.results) < need * rule.learningStuckShare);
    if (stuck.length) {
      const results = stuck.reduce((s, g) => s + pos(g.lastWeek.results), 0), spend = stuck.reduce((s, g) => s + pos(g.lastWeek.spend), 0), merge = stuck.length > 1;
      add("stuck_learning", stuck.map((g) => g.id).sort().join("+"), { severity: "info", groupId: merge ? null : (stuck[0]?.id ?? null), money: reference !== null ? (Math.max(0, spend - results * reference) * horizon) / HORIZON_DAYS : null,
        what: merge ? `${stuck.length} audiences brought ${t.count(results)} between them last week, too few for the platform to learn from.` : `"${stuck[0]?.name}" brought ${t.count(results)} last week, too few for the platform to learn from.`, why: `Platforms get better at finding the right people from about ${need} a week for each audience.${merge ? " Together they would get there sooner." : " At this budget, a campaign that asks for visits gets there sooner."}`,
        actionLabel: merge ? "Merge these audiences" : "Copy it with an easier goal", action: merge ? { type: "merge_groups", groupIds: stuck.map((g) => g.id) } : { type: "open", href: input.links.copy ?? input.links.campaign, label: "Copy it with an easier goal" },
        evidence: stuck.map((g) => ({ label: g.name, value: `${t.count(pos(g.lastWeek.results))} last week` })) });
    }
  }

  if (p.pacing && c.totalBudget && c.totalBudget > 0) {
    const going = pace({ startsOn: c.startsOn, endsOn: c.endsOn, totalBudget: c.totalBudget, spent: num(whole.spend), now: input.now, timeZone: input.timeZone, tolerance: p.pacing.paceTolerance, minDays: p.pacing.paceMinDays, from: c.countFrom });
    if ((going.state === "fast" || going.state === "slow") && going.remainingDays > 0) {
      const fast = going.state === "fast", live = input.platforms.filter((x) => LIVE.has(x.status) && pos(x.dailyBudget) > 0), current = live.reduce((s, x) => s + pos(x.dailyBudget), 0), gap = Math.abs(going.spent - going.expected);
      const byCost = [...live].sort((a, b) => costSoFar(pos(a.totals.spend), judgedResults(goal, a.totals)) - costSoFar(pos(b.totals.spend), judgedResults(goal, b.totals)));
      const pick = fast ? byCost.at(-1) : byCost[0], change = going.neededPerDay - (fast ? Math.max(current, going.perDay) : current);
      const raw = pick ? (fast ? Math.max(pos(pick.minDailyBudget), pick.dailyBudget + Math.min(0, change)) : pick.dailyBudget + Math.max(change, gap / Math.max(1, going.remainingDays))) : 0;
      const next = pick && raw > 0 ? Math.max(pos(pick.minDailyBudget), roundAmount(raw, c.currency)) : 0, moves = pick && next > 0 && Math.abs(next - pick.dailyBudget) >= 1;
      const runsOut = going.perDay > 0 ? Math.max(0, Math.round((going.budget - going.spent) / going.perDay)) : 0;
      add("pacing", "", { severity: "warn", money: gap, platform: moves ? (pick?.platform ?? null) : null, what: `Spending is running ${fast ? "ahead of" : "behind"} plan: ${t.money(going.spent)} of ${t.money(going.budget)} with ${Math.max(1, Math.round(going.remainingDays))} ${Math.round(going.remainingDays) <= 1 ? "day" : "days"} to go.`,
        why: fast ? (runsOut < going.remainingDays ? `At this speed the budget runs out in about ${runsOut} ${runsOut === 1 ? "day" : "days"}, before the campaign ends.` : `That is ${t.money(gap)} more than planned by now.`) : `At this speed part of the budget is never used. You are ${t.money(gap)} short of plan.`,
        actionLabel: moves && pick ? `Set ${pick.name} to ${t.money(next)} a day` : "Review the budget", action: moves && pick ? { type: "set_budget", platform: pick.platform, groupId: null, dailyBudget: next, previous: pick.dailyBudget } : { type: "open", href: input.links.budget ?? input.links.campaign, label: "Review the budget" },
        evidence: [{ label: "Spent", value: t.money(going.spent) }, { label: "Planned by now", value: t.money(going.expected) }, { label: "Needed a day from here", value: t.money(going.neededPerDay) }] });
    }
  }
  return rankInsights(out);
}

/* ---------- Status words ---------- */

export type AdLabel = "Winner" | "Learning" | "Tiring" | "Weak" | "Rejected";
export type PlatformLabel = "Best" | "Fine" | "Weak" | "Learning";
export interface Labelled<L> { label: L; why: string }

/** Null means the ad has enough data and is simply about average, so it needs no label. */
export function labelAds(input: InsightInput, rules: Rules): Map<string, Labelled<AdLabel> | null> {
  const p = paramsOf(rules), reference = referenceCost(input), t = talk(input.campaign, input.locale), out = new Map<string, Labelled<AdLabel> | null>();
  const multiple = p.winner_found?.minSpendMultipleOfTarget ?? p.weak_ad?.minSpendMultipleOfTarget;
  for (const ad of input.ads) {
    if (ad.status === "rejected") { out.set(ad.id, { label: "Rejected", why: "The platform did not accept this ad." }); continue; }
    const ready = multiple === undefined ? null : readiness(pos(ad.totals.spend), reference, multiple, input.campaign.currency, input.locale);
    if (!ready || !ready.enough || reference === null || multiple === undefined) { out.set(ad.id, { label: "Learning", why: ready?.message ?? "Too early to tell." }); continue; }
    const s = standing(input, ad, reference, multiple), tired = p.ad_tiring ? detectFatigue(ad, p.ad_tiring) : null;
    if (tired) out.set(ad.id, { label: "Tiring", why: `Clicks per view fell ${Math.round(tired.drop * 100)}% lately.` });
    else if (p.weak_ad && isWeak(input, s, p.weak_ad, reference)) out.set(ad.id, { label: "Weak", why: s.results > 0 ? `${t.per(s.cost)}, against ${t.money(s.restCost)} for the other ads.` : `${t.money(s.spend)} spent and no ${t.things} yet.` });
    else if (p.winner_found && isWinner(input, s, p.winner_found, reference)) out.set(ad.id, { label: "Winner", why: `${t.per(s.cost)}, against ${t.money(s.restCost)} for the other ads.` });
    else out.set(ad.id, null);
  }
  // One winner per audience: the cheapest
  for (const group of new Set(input.ads.map((a) => a.groupId))) {
    const winners = input.ads.filter((a) => a.groupId === group && out.get(a.id)?.label === "Winner").sort((a, b) => costSoFar(pos(a.totals.spend), judgedResults(input.campaign.goal, a.totals)) - costSoFar(pos(b.totals.spend), judgedResults(input.campaign.goal, b.totals)));
    for (const a of winners.slice(1)) out.set(a.id, null);
  }
  return out;
}

export function labelPlatforms(input: InsightInput, rules: Rules): Map<Platform, Labelled<PlatformLabel>> {
  const rule = paramsOf(rules).better_platform, reference = referenceCost(input), t = talk(input.campaign, input.locale), out = new Map<Platform, Labelled<PlatformLabel>>();
  const judged: { platform: Platform; name: string; cost: number; results: number; spend: number }[] = [];
  for (const x of input.platforms) {
    const ready = rule ? readiness(pos(x.totals.spend), reference, rule.minSpendMultipleOfTarget, input.campaign.currency, input.locale) : null;
    if (!ready?.enough) { out.set(x.platform, { label: "Learning", why: ready?.message ?? "Too early to tell." }); continue; }
    const results = judgedResults(input.campaign.goal, x.totals), spend = pos(x.totals.spend);
    judged.push({ platform: x.platform, name: x.name, results, spend, cost: costSoFar(spend, results) });
  }
  judged.sort((a, b) => a.cost - b.cost || b.results - a.results);
  const best = judged[0], gap = rule?.platformGapRatio ?? 1;
  for (const j of judged) {
    const against = judged.length > 1 && best && best.results > 0 ? best.cost : (input.campaign.targetCost ?? null);
    const weak = j.results === 0 || (against !== null && against > 0 && against / j.cost <= gap && j !== (judged.length > 1 ? best : null));
    const why = j.results > 0 ? `${t.count(j.results)} at ${t.per(j.cost)}.` : `${t.money(j.spend)} spent and no ${t.things} yet.`;
    out.set(j.platform, { label: weak ? "Weak" : judged.length > 1 && j === best ? "Best" : "Fine", why });
  }
  return out;
}

/* ---------- Verdict ---------- */

export interface Verdict {
  state: "good" | "close" | "off" | "early";
  /** "You got 42 sign-ups at $6.10 each, under your $8 target. On track." */
  sentence: string;
  /** The one big number next to it. */
  number: { value: number | null; text: string; label: string };
  spend: { spent: number; budget: number | null; text: string };
}
export interface VerdictOptions {
  currency: string; words: ResultWords; locale?: string;
  /** How far past the target still counts as close. */ closeWithin?: number;
  /** Spend needed before judging, as a multiple of the target. Same number as the insight rules. */ minSpendMultiple?: number;
  /** The last words, by how the cost compares with the target, for a caller who knows more than the numbers: that no change is safe yet, or that everything is over. */
  closing?: Partial<Record<"good" | "close" | "off", string>>;
}
export function verdict(summary: Pick<Summary, "totals" | "reach">, target: Pick<SuccessTarget, "metric" | "value"> | null, pacing: Pace | null, o: VerdictOptions): Verdict {
  const money = (v: number) => formatMoney(v, o.currency, { locale: o.locale }), spent = pos(summary.totals.spend), reported = summary.totals.results, metric = target?.metric ?? "cost_per_result";
  const results = metric === "cpm_reach" ? pos(summary.reach ?? reported) : pos(reported), noun = (n: number) => (Math.round(n) === 1 ? o.words.singular : o.words.plural), count = formatNumber(results, { locale: o.locale, digits: 0 });
  const each = divide(spent, results), value = metric === "roas" ? divide(summary.totals.conversion_value, spent) : metric === "cpm_reach" ? (each === null ? null : each * 1000) : each;
  const label = metric === "roas" ? "Return on spend" : metric === "cpm_reach" ? "Cost per 1,000 people" : `Cost per ${o.words.singular}`;
  const number = { value, text: value === null ? "No data yet" : metric === "roas" ? `${formatNumber(value, { digits: 1 })}x` : money(value), label };
  const spend = { spent, budget: pacing ? pacing.budget : null, text: pacing && pacing.budget > 0 ? `${money(spent)} of ${money(pacing.budget)} spent` : `${money(spent)} spent` };
  const say = (state: Verdict["state"], sentence: string): Verdict => ({ state, sentence, number, spend });

  if (spent <= 0) return say("early", pacing?.state === "not_started" ? "Nothing spent yet. Your campaign has not started." : "Nothing spent yet. Numbers show up here once your ads start running.");
  const got = metric === "cpm_reach" ? `You reached ${count} ${Math.round(results) === 1 ? "person" : "people"}` : `You got ${count} ${noun(results)}`;
  const ended = pacing?.state === "ended";
  // Return on spend has no cost to wait for, so it waits for a handful of results instead
  const early = metric === "roas" ? pos(reported) < 5 : target ? spent < target.value * (o.minSpendMultiple ?? 2) : results === 0;
  if (early && !ended) return say("early", results > 0 ? `${got} for ${money(spent)} so far. Too early to tell.` : `${money(spent)} spent so far. Too early to tell.`);
  if (metric !== "cpm_reach" && reported === null) return say("off", `You spent ${money(spent)}, but no ${o.words.plural} have been reported. Check that the pixel on your site is working.`);
  if (metric === "roas" ? value === null : results <= 0) return say("off", `You spent ${money(spent)} and got no ${metric === "roas" ? "sales value" : o.words.plural}${target && metric === "cost_per_result" ? `. Your target is ${money(target.value)} each` : " yet"}.`);
  const v = value ?? 0;
  const at = metric === "roas" ? `${got} and made back ${formatNumber(v, { digits: 1 })} times what you spent` : metric === "cpm_reach" ? `${got} at ${money(v)} per 1,000` : results === 1 ? `${got} for ${money(v)}` : `${got} at ${money(v)} each`;
  if (!target) return say("close", `${at}. Set a target to see whether that is good.`);
  const miss = metric === "roas" ? (target.value - v) / target.value : (v - target.value) / target.value, aim = metric === "roas" ? `target of ${formatNumber(target.value, { digits: 1 })} times` : `${money(target.value)} target`;
  const compared = Math.abs(miss) < 0.005 ? `right on your ${aim}` : miss <= 0 ? `${metric === "roas" ? "above" : "under"} your ${aim}` : miss <= (o.closeWithin ?? 0.2) ? `just ${metric === "roas" ? "under" : "over"} your ${aim}` : `${metric === "roas" ? "under" : "over"} your ${aim}`;
  const cost = miss < 0.005 ? "good" : miss <= (o.closeWithin ?? 0.2) ? "close" : "off";
  const speed = pacing?.state === "fast" ? "Spending is ahead of plan." : pacing?.state === "slow" ? "Spending is behind plan." : ended ? "The campaign has ended." : (o.closing?.[cost] ?? (cost === "good" ? "On track." : cost === "close" ? "Nearly there." : "Needs a change."));
  return say(cost === "good" && (pacing?.state === "fast" || pacing?.state === "slow") ? "close" : cost, `${at}, ${compared}. ${speed}`);
}

/* ---------- Funnel ---------- */

export interface FunnelStep { key: "reached" | "clicks" | "visits" | "results"; label: string; count: number; /** Share that came through from the step before. */ rate: number | null; normalRate: number | null }
export interface Funnel { steps: FunnelStep[]; /** The step furthest below normal. Null when nothing is below normal, or nothing is known to compare with. */ weakest: { key: FunnelStep["key"]; sentence: string } | null }
export interface FunnelInput {
  /** Awareness has no results step, and for traffic the site visit is the result. */ goal?: Goal;
  totals: AdditiveValues; reach?: RangeReach | null; words: ResultWords; locale?: string;
  /** Pages that actually loaded, from the platform or the app's own link tags. */ siteVisits?: number | null;
  /** Usual rates for this goal from benchmarks or history: clicks per view, visits per click, results per click. */
  normal?: { ctr?: number | null; visitRate?: number | null; conversionRate?: number | null };
}
/** A 1% click rate and a 1% sign-up rate mean very different things, so steps are compared with what is normal for them, not with each other. */
export function funnel(i: FunnelInput): Funnel {
  const v = i.totals, clicks = pos(v.link_clicks), percent = (x: number) => formatPercent(x, { locale: i.locale }), n = i.normal ?? {};
  const steps: FunnelStep[] = [
    i.reach ? { key: "reached", label: "People reached", count: i.reach.reach, rate: null, normalRate: null } : { key: "reached", label: "Times shown", count: pos(v.impressions), rate: null, normalRate: null },
    { key: "clicks", label: "Clicks", count: clicks, rate: divide(v.link_clicks, v.impressions), normalRate: n.ctr ?? null },
  ];
  const visits = i.goal !== "traffic" && typeof i.siteVisits === "number" && i.siteVisits >= 0 ? i.siteVisits : null;
  if (visits !== null) steps.push({ key: "visits", label: "Site visits", count: visits, rate: divide(visits, clicks), normalRate: n.visitRate ?? null });
  if (i.goal !== "awareness" && v.results !== null && v.results !== undefined) {
    const perVisit = visits !== null && visits > 0;
    const usual = n.conversionRate && perVisit && n.visitRate ? n.conversionRate / n.visitRate : (n.conversionRate ?? null);
    steps.push({ key: "results", label: title(i.words.plural), count: pos(v.results), rate: divide(pos(v.results), perVisit ? visits : clicks), normalRate: usual });
  }
  const behind = steps.filter((s) => s.rate !== null && s.normalRate !== null && s.normalRate > 0 && s.rate < s.normalRate).sort((a, b) => num(a.rate) / num(a.normalRate) - num(b.rate) / num(b.normalRate))[0];
  if (!behind) return { steps, weakest: null };
  const usual = `About ${percent(num(behind.normalRate))} is usual.`;
  const sentence = behind.key === "clicks" ? `Most people are lost at the ad itself: ${percent(num(behind.rate))} of views lead to a click. ${usual}`
    : behind.key === "visits" ? `Most people are lost while the page loads: ${percent(num(behind.rate))} of clicks reach your site. ${usual}` : `Most people are lost on your page: ${percent(num(behind.rate))} of ${visits ? "visits" : "clicks"} lead to ${i.words.plural}. ${usual}`;
  return { steps, weakest: { key: behind.key, sentence } };
}
