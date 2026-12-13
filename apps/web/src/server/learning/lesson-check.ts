import type { LessonSet } from "@marketone/core";
import { costGap, unknownNumbers, type Paid } from "@marketone/core";
import { capital, LESSON_TRAITS, traitWords, type LessonTrait } from "./traits.ts";

/** One ad on one platform over the whole campaign. */
export interface Evidence {
  adId: string; name: string; hook: string; groupId: string; group: string; platform: string; platformName: string; traits: Partial<Record<LessonTrait, string>>;
  index: number; cost: number | null; spend: number; results: number; enough: boolean; final: boolean;
  /** False when the platform never said how many results there were, so the index rests on clicks. */
  counted?: boolean;
}
export interface Subject { trait: string | null; value: string | null; platform: string | null; audience: string | null }
export interface Side { ads: string[]; index: number; cost: number | null; wins: number; spend: number; results: number }
/** `effect` above 0 is better than comparable ads without it: 0.3 is 30 percent better. `agree` is the share of those ads that beat, or lost to, the usual ad without it. */
export interface Comparison {
  subject: Subject; with: Side; without: Side; effect: number; agree: number;
  /** How far apart the cost of a result is, in standard errors, above 0 when it is lower with it. Null when results were never counted. */
  sure: number | null;
  /** The money says the opposite over all platforms together, so what looks like the ads may be the platforms. */
  against: boolean;
  /** The one kind of ad that ran on this platform when others ran elsewhere, so the two cannot be told apart. */
  onlyFormat: string | null;
}
export interface CheckRules { minAds: number; margin: number; agreeShare: number; clearAds: number; minResults: number; clearResults: number; sure: number }
export type Draft = LessonSet["lessons"][number];
export type Refusal = "unknown_ads" | "unknown_subject" | "not_enough_ads" | "nothing_to_compare" | "no_difference" | "wrong_direction" | "ads_disagree" | "too_few_results" | "could_be_luck" | "against_the_total";
export type Checked = { ok: true; comparison: Comparison; confidence: "clear" | "early" } | { ok: false; reason: Refusal };

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const PLATFORM_ONLY = (s: Subject) => !s.trait && !s.audience;
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

const paid = (rows: readonly Evidence[]): Paid => ({ spend: rows.reduce((s, r) => s + r.spend, 0), results: rows.reduce((s, r) => s + r.results, 0) });
/** Results in the unit their cost is in, which is thousands of people when the goal is to be seen. */
const units = (r: Evidence) => (r.cost ? r.spend / r.cost : 0);

/** Per ad first, so an ad on five platforms does not count five times. */
function sideOf(rows: Evidence[], measure: (r: Evidence) => number, bar: number): Side {
  const ads = [...new Set(rows.map((r) => r.adId))], per = ads.map((id) => mean(rows.filter((r) => r.adId === id).map(measure)));
  const total = paid(rows), counted = rows.reduce((s, r) => s + units(r), 0);
  return { ads, index: ads.length ? mean(per) : 0, cost: counted > 0 ? total.spend / counted : null, wins: per.filter((v) => v > bar).length, ...total };
}

/** The gap in cost on each platform by itself, put together so that the surest platform counts most. */
function sureOf(withIt: Evidence[], without: Evidence[], apart: (r: Evidence) => string): number | null {
  let top = 0, weight = 0;
  for (const key of new Set(withIt.map(apart))) {
    const gap = costGap(paid(withIt.filter((r) => apart(r) === key)), paid(without.filter((r) => apart(r) === key)));
    if (gap) { top += gap.log / gap.variance; weight += 1 / gap.variance; }
  }
  return weight > 0 ? top / Math.sqrt(weight) : null;
}

/**
 * Ads with a trait against the ones without it, on the platforms where both ran, so a difference between platforms is never mistaken for one between ads.
 * Only ads that spent enough count. Null when the subject does not exist or there is nothing to set it against.
 */
export function compare(all: readonly Evidence[], subject: Subject): Comparison | null {
  const known = all.filter((r) => r.enough), { trait, value } = subject, between = !trait && !subject.audience;
  if (trait && (!(LESSON_TRAITS as readonly string[]).includes(trait) || !value)) return null;
  if (between && !subject.platform) return null;
  let pool = known, has: (r: Evidence) => boolean, measure = (r: Evidence) => r.index;
  if (trait) {
    const key = trait as LessonTrait;
    pool = known.filter((r) => (!subject.platform || r.platform === subject.platform) && (!subject.audience || same(r.group, subject.audience)) && r.traits[key] !== undefined);
    has = (r) => same(r.traits[key]!, value!);
  } else if (subject.audience) {
    pool = known.filter((r) => !subject.platform || r.platform === subject.platform);
    has = (r) => same(r.group, subject.audience!);
  } else {
    // The index compares an ad with others on its own platform, so platforms are compared by what a result cost. Money that brought nothing counts too
    pool = known.filter((r) => r.counted !== false && r.spend > 0);
    has = (r) => r.platform === subject.platform;
    measure = (r) => units(r) / r.spend;
  }
  let withIt = pool.filter(has), without = pool.filter((r) => !has(r));
  const total = [withIt, without].map((rows) => rows.filter((r) => r.counted !== false)) as [Evidence[], Evidence[]];
  if (!between) {
    const shared = new Set(withIt.map((r) => r.platform).filter((p) => without.some((r) => r.platform === p)));
    withIt = withIt.filter((r) => shared.has(r.platform)); without = without.filter((r) => shared.has(r.platform));
  }
  if (withIt.length === 0 || without.length === 0) return null;
  const others = sideOf(without, measure, 1), own = sideOf(withIt, measure, 1);
  if (others.index <= 0) return null;
  // Two platforms are compared by all the money on each, two kinds of ads by the usual ad of each kind
  const effect = between ? (own.cost && others.cost ? others.cost / own.cost : 0) - 1 : own.index / others.index - 1, better = sideOf(withIt, measure, others.index).wins;
  const counted = (rows: Evidence[]) => rows.filter((r) => r.counted !== false), gaps = [costGap(paid(total[0]), paid(total[1])), costGap(paid(counted(withIt)), paid(counted(without)))];
  const formats = (rows: Evidence[]) => new Set(rows.flatMap((r) => r.traits.format ?? [])), here = formats(withIt), there = formats(without);
  return {
    subject, with: own, without: others, effect, agree: (effect >= 0 ? better : own.ads.length - better) / own.ads.length,
    sure: sureOf(counted(withIt), counted(without), between ? () => "" : (r) => r.platform), against: gaps.some((g) => g !== null && g.log * effect < 0),
    onlyFormat: between && here.size === 1 && (there.size > 1 || !there.has([...here][0]!)) ? [...here][0]! : null,
  };
}

/** What stands in the way of believing a comparison. A handful of results proves nothing, however large the gap looks. */
function doubt(c: Comparison, rules: CheckRules): Refusal | null {
  if (Math.abs(c.effect) < rules.margin) return "no_difference";
  // What a platform cost is about all the money there, so one strong ad may carry it. The plan splits the budget by the same figures
  if (c.agree < rules.agreeShare && !(PLATFORM_ONLY(c.subject) && c.sure !== null)) return "ads_disagree";
  if (c.sure === null) return null;
  if (c.with.results + c.without.results < rules.minResults) return "too_few_results";
  if (c.against) return "against_the_total";
  return c.sure * Math.sign(c.effect) < rules.sure ? "could_be_luck" : null;
}
/** How many ads a subject needs. A platform is not something about an ad, so there the results have to be enough. */
const adsNeeded = (s: Subject, rules: CheckRules) => (PLATFORM_ONLY(s) ? 1 : rules.minAds);
/** True when the numbers still say the same thing, in the same direction. */
export const holds = (c: Comparison | null, effect: number, rules: CheckRules, ads = c ? adsNeeded(c.subject, rules) : 0): c is Comparison => !!c && c.with.ads.length >= ads && doubt(c, rules) === null && (c.effect > 0) === (effect > 0);

/** A lesson is only kept when the ads it names exist, hold the trait, spent enough, and really differ from the rest in the direction it says. */
export function checkLesson(d: Pick<Draft, "adIds" | "trait" | "value" | "platform" | "audience" | "direction" | "confidence">, evidence: readonly Evidence[], rules: CheckRules): Checked {
  const known = new Set(evidence.map((e) => e.adId));
  if (d.adIds.length === 0 || d.adIds.some((id) => !known.has(id))) return { ok: false, reason: "unknown_ads" };
  const subject: Subject = { trait: d.trait || null, value: d.trait ? d.value || null : null, platform: d.platform, audience: d.audience || null };
  if (subject.trait ? !(LESSON_TRAITS as readonly string[]).includes(subject.trait) || !subject.value : !subject.platform && !subject.audience) return { ok: false, reason: "unknown_subject" };
  const c = compare(evidence, subject);
  if (!c) return { ok: false, reason: "nothing_to_compare" };
  const ads = adsNeeded(subject, rules), doubts = doubt(c, rules);
  if (c.with.ads.length < ads || d.adIds.filter((id) => c.with.ads.includes(id)).length < ads) return { ok: false, reason: "not_enough_ads" };
  if (doubts === "no_difference") return { ok: false, reason: doubts };
  if ((c.effect > 0) !== (d.direction === "does_better")) return { ok: false, reason: "wrong_direction" };
  if (doubts) return { ok: false, reason: doubts };
  const plenty = c.with.ads.length >= rules.clearAds && (c.sure === null || c.with.results + c.without.results >= rules.clearResults);
  return { ok: true, comparison: c, confidence: d.confidence === "clear" && plenty ? "clear" : "early" };
}

type Found = { draft: Draft; checked: Extract<Checked, { ok: true }> };
function fromNumbers(evidence: readonly Evidence[], s: Subject, rules: CheckRules, names: ReadonlyMap<string, string>, platformName?: string): Found[] {
  const c = compare(evidence, s);
  if (!c) return [];
  const draft: Draft = { adIds: [...new Set([...c.with.ads, ...c.without.ads])], trait: s.trait, value: s.value, platform: s.platform as Draft["platform"], audience: s.audience, direction: c.effect >= 0 ? "does_better" : "does_worse", confidence: "clear", text: "", nextTime: "" };
  const checked = checkLesson(draft, evidence, rules);
  return checked.ok ? [{ draft: { ...draft, ...plainLesson(c, names, platformName) }, checked }] : [];
}

/** Lessons about the ads that the numbers show by themselves, for when the analyst could not be asked or got everything wrong. Strongest first. */
export function lessonsFromNumbers(evidence: readonly Evidence[], rules: CheckRules, names: ReadonlyMap<string, string>, max = 3): Found[] {
  // "false" is the same fact as its opposite
  const found = LESSON_TRAITS.flatMap((trait) => [...new Set(evidence.flatMap((e) => e.traits[trait] ?? []))].filter((value) => value !== "false").flatMap((value) => fromNumbers(evidence, { trait, value, platform: null, audience: null }, rules, names)));
  const seen = new Set<string>();
  return found.sort((a, b) => Math.abs(b.checked.comparison.effect) * b.checked.comparison.agree - Math.abs(a.checked.comparison.effect) * a.checked.comparison.agree)
    // Two traits held by exactly the same ads cannot be told apart, so only one is kept
    .filter((x) => { const key = [...x.checked.comparison.with.ads].sort().join(); if (seen.has(key)) return false; seen.add(key); return true; }).slice(0, max);
}

/** Where a result cost clearly least, and clearly most when there were more than two platforms. The plan splits the money by these, so they are always worth saying. */
export function platformLessons(evidence: readonly Evidence[], rules: CheckRules, names: ReadonlyMap<string, string>): Found[] {
  const platforms = new Map(evidence.filter((r) => r.enough).map((r) => [r.platform, r.platformName]));
  const found = [...platforms].flatMap(([platform, name]) => fromNumbers(evidence, { trait: null, value: null, platform, audience: null }, rules, names, name)).sort((a, b) => b.checked.comparison.effect - a.checked.comparison.effect);
  const cheapest = found.find((f) => f.checked.comparison.effect > 0), dearest = platforms.size > 2 ? [...found].reverse().find((f) => f.checked.comparison.effect < 0) : undefined;
  return [cheapest, dearest].filter((f) => f !== undefined);
}

const percent = (n: number) => `${Math.round(Math.abs(n) * 100)}%`;
/** The lesson in our own words, from the checked numbers only. */
export function plainLesson(c: Comparison, names: ReadonlyMap<string, string>, platformName = c.subject.platform ?? ""): { text: string; nextTime: string } {
  const { subject: s } = c, n = c.with.ads.length, better = c.effect >= 0;
  if (PLATFORM_ONLY(s)) {
    const times = 1 / (1 + c.effect), gap = better ? `${percent(times - 1)} less` : times >= 2 ? `${Math.round(times * 10) / 10} times as much` : `${percent(times - 1)} more`;
    return {
      text: `Results cost ${gap} on ${platformName} ${!better && times >= 2 ? "as" : "than"} on the other platforms.${c.onlyFormat ? ` ${capital(`only ${traitWords("format", c.onlyFormat, names)}`)} ran there, so it may also be the kind of ad.` : ""}`,
      nextTime: better ? `Give ${platformName} more of the budget.` : `Give ${platformName} less of the budget.`,
    };
  }
  const what = s.trait ? traitWords(s.trait, s.value!, names) : `ads for ${s.audience}`, where = [s.trait && s.audience ? `for ${s.audience}` : "", s.platform ? `on ${platformName}` : ""].filter(Boolean).join(" "), agreed = Math.round(c.agree * n);
  return {
    text: `${capital(what)}${where ? ` ${where}` : ""} did ${percent(c.effect)} ${better ? "better" : "worse"} than the rest.${n === 1 ? "" : ` ${agreed === n ? (n === 2 ? "Both" : `All ${n}`) : `${agreed} of ${n}`} did ${better ? "better" : "worse"} than the usual ad ${s.trait ? "without it" : "for everyone else"}.`}`,
    nextTime: better ? `Make more ${what}${where ? ` ${where}` : ""}, and keep testing something new next to them.` : `Make fewer ${what}${where ? ` ${where}` : ""} until a new test says otherwise.`,
  };
}

const IDS = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
/** Nothing in `written` is a number the writer was not given. Digits inside an id are not numbers, and an id is nothing to show anyone. */
export const honest = (written: string, material: string): boolean => written.trim().length > 8 && written.search(IDS) < 0 && unknownNumbers(material.replace(IDS, " "), written).length === 0;
export const tidy = (s: string): string => s.replace(/\s*—\s*/g, ", ").replace(/\s+/g, " ").trim();
/** The analyst's own sentence, unless it holds a number that is nowhere in what it was given. */
export function wordingOf(d: Pick<Draft, "text" | "nextTime">, c: Comparison, material: string, names: ReadonlyMap<string, string>, platformName?: string): { text: string; nextTime: string } {
  const own = plainLesson(c, names, platformName), known = `${material}\n${own.text}\n${c.with.ads.length} ${c.without.ads.length}`;
  return { text: honest(d.text, known) && !c.onlyFormat ? tidy(d.text) : own.text, nextTime: honest(d.nextTime, known) ? tidy(d.nextTime) : own.nextTime };
}
