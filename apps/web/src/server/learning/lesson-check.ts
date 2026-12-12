import type { LessonSet } from "@marketone/core";
import { unknownNumbers } from "@marketone/core";
import { capital, LESSON_TRAITS, traitWords, type LessonTrait } from "./traits.ts";

/** One ad on one platform over the whole campaign. */
export interface Evidence {
  adId: string; name: string; hook: string; groupId: string; group: string; platform: string; platformName: string; traits: Partial<Record<LessonTrait, string>>;
  index: number; cost: number | null; spend: number; results: number; enough: boolean; final: boolean;
}
export interface Subject { trait: string | null; value: string | null; platform: string | null; audience: string | null }
export interface Side { ads: string[]; index: number; cost: number | null; wins: number }
/** `effect` above 0 is better than comparable ads without it: 0.3 is 30 percent better. */
export interface Comparison { subject: Subject; with: Side; without: Side; effect: number; agree: number }
export interface CheckRules { minAds: number; margin: number; agreeShare: number; clearAds: number }
export type Draft = LessonSet["lessons"][number];
export type Refusal = "unknown_ads" | "unknown_subject" | "not_enough_ads" | "nothing_to_compare" | "no_difference" | "wrong_direction" | "ads_disagree";
export type Checked = { ok: true; comparison: Comparison; confidence: "clear" | "early" } | { ok: false; reason: Refusal };

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Per ad first, so an ad on five platforms does not count five times. */
function sideOf(rows: Evidence[], measure: (r: Evidence) => number, bar: number): Side {
  const ads = [...new Set(rows.map((r) => r.adId))], per = ads.map((id) => mean(rows.filter((r) => r.adId === id).map(measure)));
  const spend = rows.reduce((s, r) => s + r.spend, 0), counted = rows.reduce((s, r) => s + (r.cost ? r.spend / r.cost : 0), 0);
  return { ads, index: ads.length ? mean(per) : 0, cost: counted > 0 ? spend / counted : null, wins: per.filter((v) => v > bar).length };
}

/**
 * Ads with a trait against the ones without it, on the platforms where both ran, so a difference between platforms is never mistaken for one between ads.
 * Only ads that spent enough count. Null when the subject does not exist or there is nothing to set it against.
 */
export function compare(all: readonly Evidence[], subject: Subject): Comparison | null {
  const known = all.filter((r) => r.enough), { trait, value } = subject;
  if (trait && (!(LESSON_TRAITS as readonly string[]).includes(trait) || !value)) return null;
  if (!trait && !subject.platform && !subject.audience) return null;
  let pool = known, has: (r: Evidence) => boolean, measure = (r: Evidence) => r.index;
  if (trait) {
    const key = trait as LessonTrait;
    pool = known.filter((r) => (!subject.platform || r.platform === subject.platform) && (!subject.audience || same(r.group, subject.audience)) && r.traits[key] !== undefined);
    has = (r) => same(r.traits[key]!, value!);
  } else if (subject.audience) {
    pool = known.filter((r) => !subject.platform || r.platform === subject.platform);
    has = (r) => same(r.group, subject.audience!);
  } else {
    // The index compares an ad with others on its own platform, so platforms are compared by what a result cost
    pool = known.filter((r) => r.cost !== null && r.cost > 0);
    has = (r) => r.platform === subject.platform;
    const usual = pool.length ? mean(pool.map((r) => 1 / r.cost!)) : 1;
    measure = (r) => 1 / r.cost! / usual;
  }
  let withIt = pool.filter(has), without = pool.filter((r) => !has(r));
  if (trait || subject.audience) {
    const shared = new Set(withIt.map((r) => r.platform).filter((p) => without.some((r) => r.platform === p)));
    withIt = withIt.filter((r) => shared.has(r.platform)); without = without.filter((r) => shared.has(r.platform));
  }
  if (withIt.length === 0 || without.length === 0) return null;
  const others = sideOf(without, measure, 1), own = sideOf(withIt, measure, 1);
  if (others.index <= 0) return null;
  const effect = own.index / others.index - 1, better = sideOf(withIt, measure, others.index).wins;
  return { subject, with: own, without: others, effect, agree: (effect >= 0 ? better : own.ads.length - better) / own.ads.length };
}

/** A lesson is only kept when the ads it names exist, hold the trait, spent enough, and really differ from the rest in the direction it says. */
export function checkLesson(d: Pick<Draft, "adIds" | "trait" | "value" | "platform" | "audience" | "direction" | "confidence">, evidence: readonly Evidence[], rules: CheckRules): Checked {
  const known = new Set(evidence.map((e) => e.adId));
  if (d.adIds.length === 0 || d.adIds.some((id) => !known.has(id))) return { ok: false, reason: "unknown_ads" };
  const subject: Subject = { trait: d.trait || null, value: d.trait ? d.value || null : null, platform: d.platform, audience: d.audience || null };
  if (subject.trait ? !(LESSON_TRAITS as readonly string[]).includes(subject.trait) || !subject.value : !subject.platform && !subject.audience) return { ok: false, reason: "unknown_subject" };
  const c = compare(evidence, subject);
  if (!c) return { ok: false, reason: "nothing_to_compare" };
  if (c.with.ads.length < rules.minAds || d.adIds.filter((id) => c.with.ads.includes(id)).length < rules.minAds) return { ok: false, reason: "not_enough_ads" };
  if (Math.abs(c.effect) < rules.margin) return { ok: false, reason: "no_difference" };
  if ((c.effect > 0) !== (d.direction === "does_better")) return { ok: false, reason: "wrong_direction" };
  if (c.agree < rules.agreeShare) return { ok: false, reason: "ads_disagree" };
  return { ok: true, comparison: c, confidence: d.confidence === "clear" && c.with.ads.length >= rules.clearAds ? "clear" : "early" };
}

/** Lessons the numbers show by themselves, for when the analyst could not be asked or got everything wrong. Strongest first. */
export function lessonsFromNumbers(evidence: readonly Evidence[], rules: CheckRules, names: ReadonlyMap<string, string>, max = 3): { draft: Draft; checked: Extract<Checked, { ok: true }> }[] {
  const found: { draft: Draft; checked: Extract<Checked, { ok: true }> }[] = [];
  for (const trait of LESSON_TRAITS) {
    for (const value of new Set(evidence.flatMap((e) => e.traits[trait] ?? []))) {
      if (value === "false") continue; // The same fact as its opposite
      const c = compare(evidence, { trait, value, platform: null, audience: null });
      if (!c) continue;
      const draft: Draft = { adIds: [...c.with.ads, ...c.without.ads], trait, value, platform: null, audience: null, direction: c.effect >= 0 ? "does_better" : "does_worse", confidence: "clear", text: "", nextTime: "" };
      const checked = checkLesson(draft, evidence, rules);
      if (checked.ok) found.push({ draft: { ...draft, ...plainLesson(c, names) }, checked });
    }
  }
  const seen = new Set<string>();
  return found.sort((a, b) => Math.abs(b.checked.comparison.effect) * b.checked.comparison.agree - Math.abs(a.checked.comparison.effect) * a.checked.comparison.agree)
    // Two traits held by exactly the same ads cannot be told apart, so only one is kept
    .filter((x) => { const key = [...x.checked.comparison.with.ads].sort().join(); if (seen.has(key)) return false; seen.add(key); return true; }).slice(0, max);
}

const percent = (n: number) => `${Math.round(Math.abs(n) * 100)}%`;
const PLATFORM_ONLY = (s: Subject) => !s.trait && !s.audience;
/** The lesson in our own words, from the checked numbers only. */
export function plainLesson(c: Comparison, names: ReadonlyMap<string, string>, platformName = c.subject.platform ?? ""): { text: string; nextTime: string } {
  const { subject: s } = c, n = c.with.ads.length, better = c.effect >= 0, what = s.trait ? traitWords(s.trait, s.value!, names) : s.audience ? `ads for ${s.audience}` : `ads on ${platformName}`;
  const where = [s.trait && s.audience ? `for ${s.audience}` : "", !PLATFORM_ONLY(s) && s.platform ? `on ${platformName}` : ""].filter(Boolean).join(" ");
  const text = PLATFORM_ONLY(s)
    ? `Results cost ${percent(1 / (1 + c.effect) - 1)} ${better ? "less" : "more"} on ${platformName} than on the other platforms, across ${n} ads.`
    : `${capital(what)}${where ? ` ${where}` : ""} did ${percent(c.effect)} ${better ? "better" : "worse"} than the rest, and ${c.with.wins} of ${n} beat this brand's average.`;
  return { text, nextTime: better ? `Make more ${what}${where ? ` ${where}` : ""}, and keep testing something new next to them.` : `Make fewer ${what}${where ? ` ${where}` : ""} until a new test says otherwise.` };
}

const IDS = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
/** Nothing in `written` is a number the writer was not given. Digits inside an id are not numbers, and an id is nothing to show anyone. */
export const honest = (written: string, material: string): boolean => written.trim().length > 8 && written.search(IDS) < 0 && unknownNumbers(material.replace(IDS, " "), written).length === 0;
export const tidy = (s: string): string => s.replace(/\s*—\s*/g, ", ").replace(/\s+/g, " ").trim();
/** The analyst's own sentence, unless it holds a number that is nowhere in what it was given. */
export function wordingOf(d: Pick<Draft, "text" | "nextTime">, c: Comparison, material: string, names: ReadonlyMap<string, string>, platformName?: string): { text: string; nextTime: string } {
  const own = plainLesson(c, names, platformName), known = `${material}\n${own.text}\n${c.with.ads.length} ${c.without.ads.length}`;
  return { text: honest(d.text, known) ? tidy(d.text) : own.text, nextTime: honest(d.nextTime, known) ? tidy(d.nextTime) : own.nextTime };
}
