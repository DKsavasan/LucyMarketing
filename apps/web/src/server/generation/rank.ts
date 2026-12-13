import { namesAnAd } from "./labels.ts";
import type { AdFormat, BroxItemResult, Platform, RecallResponse } from "@marketone/core";

/**
 * Who wins and why. Three things count: what the audience test said, how much that test has earned our trust so far,
 * and how ads like this one did before. Everything here is plain arithmetic so it can be explained and tested.
 */
export interface Evidence { judge: BroxItemResult | null; past: { index: number; ads: number } | null }
export interface Candidate extends Evidence { id: string; angle: string; framework: string; format: AdFormat; explores: boolean; hook: string; /** Nearly the same as another idea, and only there to fill a place. */ close?: boolean }
export interface Scored<C extends Candidate = Candidate> { candidate: C; total: number; misread: boolean }
export interface GradeRow { sector: string; platform: string; round: number; comparisons: number; weight: number; created_at: string }

const clamp = (n: number, min = 0, max = 1) => Math.min(max, Math.max(min, n));

/**
 * How much the audience test counts. Until it has a track record, its known accuracy for this sector sets the weight:
 * 50 percent right is a coin flip and earns almost nothing. Graded campaigns then take over as comparisons add up.
 */
export function judgeWeight(i: { sectorPrior: number | null; grades: GradeRow[]; platforms: Platform[]; round: 1 | 2 }): number {
  const prior = clamp(((i.sectorPrior ?? 0.5) - 0.5) * 2, 0.1, 0.8);
  const latest = new Map<string, GradeRow>();
  for (const g of [...i.grades].sort((a, b) => b.created_at.localeCompare(a.created_at))) {
    const key = `${g.platform}:${g.round}`;
    if (g.round === i.round && (g.platform === "all" || i.platforms.includes(g.platform as Platform)) && !latest.has(key)) latest.set(key, g);
  }
  const rows = [...latest.values()].filter((g) => g.comparisons > 0);
  const n = rows.reduce((s, g) => s + g.comparisons, 0);
  if (n === 0) return prior;
  const earned = rows.reduce((s, g) => s + g.weight * g.comparisons, 0) / n;
  return clamp((prior * 10 + earned * n) / (10 + n), 0.05, 0.95);
}

/** What this brand's own history says about an idea, from the traits it shares with ads that already ran. */
export function pastResult(traits: Record<string, string | boolean>, recall: RecallResponse | null): Evidence["past"] {
  if (!recall) return null;
  let ads = 0, sum = 0;
  for (const t of [...recall.winning, ...recall.losing]) {
    const mine = traits[t.trait];
    if (mine === undefined || String(mine).toLowerCase() !== t.value.toLowerCase()) continue;
    ads += t.ads; sum += t.index * t.ads;
  }
  return ads ? { index: sum / ads, ads } : null;
}

export function blend(e: Evidence, weight: number): number {
  const judged = e.judge ? clamp((e.judge.score - 1) / 4) : null;
  const past = e.past ? e.past.index / (1 + e.past.index) : null;
  const pastWeight = e.past ? (1 - weight) * (e.past.ads / (e.past.ads + 4)) : 0;
  if (judged === null) return past ?? 0.5;
  return past === null ? judged : (weight * judged + pastWeight * past) / (weight + pastWeight);
}

export function score<C extends Candidate>(candidates: C[], i: { weight: number; understoodFloor: number }): Scored<C>[] {
  return candidates
    .map((candidate) => ({ candidate, total: blend(candidate, i.weight), misread: candidate.judge !== null && candidate.judge.understoodCorrectly < i.understoodFloor }))
    .sort((a, b) => Number(a.misread) - Number(b.misread) || b.total - a.total || a.candidate.id.localeCompare(b.candidate.id));
}

export interface PickOptions { count: number; exploreShare: number; /** At least one pick must fit each of these, so every platform has something it can run. */ mustCover: AdFormat[][] }

/** Best first, but never three versions of one idea, always something new to learn from, and something for every platform. */
export function pick<C extends Candidate>(scored: Scored<C>[], o: PickOptions): Scored<C>[] {
  const open = scored.filter((s) => !s.misread);
  const chosen: Scored<C>[] = [];
  const nearness = (s: Scored<C>) => chosen.reduce((sum, c) => sum + (c.candidate.framework === s.candidate.framework ? 0.06 : 0) + (c.candidate.angle === s.candidate.angle ? 0.06 : 0), s.candidate.close ? 0.2 : 0);
  // An idea that came back although it is close to another one waits until the others have had their place
  const best = (from: Scored<C>[]) => from.filter((s) => !chosen.includes(s)).sort((a, b) => b.total - nearness(b) - (a.total - nearness(a)))[0];
  while (chosen.length < o.count) {
    const next = best(open);
    if (!next) break;
    chosen.push(next);
  }
  const swapIn = (fits: (s: Scored<C>) => boolean, keep: (s: Scored<C>) => boolean) => {
    if (chosen.some(fits)) return;
    const add = best(open.filter(fits));
    if (!add) return;
    if (chosen.length < o.count) { chosen.push(add); return; }
    const out = [...chosen].reverse().find((s) => !keep(s));
    if (out) chosen.splice(chosen.indexOf(out), 1, add);
  };
  const needed = (s: Scored<C>) => o.mustCover.some((formats) => formats.includes(s.candidate.format) && chosen.filter((c) => formats.includes(c.candidate.format)).length === 1);
  for (const formats of o.mustCover) swapIn((s) => formats.includes(s.candidate.format), needed);
  if (o.exploreShare > 0 && o.count >= 3) swapIn((s) => s.candidate.explores, needed);
  return chosen.sort((a, b) => b.total - a.total);
}

const oneDecimal = (n: number) => n.toFixed(1);
const quoteOf = (j: BroxItemResult | null, list: "topReasons" | "objections") => j?.[list].find((r) => r.trim().length > 0 && !namesAnAd(r))?.trim().replace(/[.\s]+$/, "") ?? null;

/** One plain line on why an idea was kept back, shown next to it as a runner-up. */
export function keptBackReason(s: Scored, lowestPick: Scored | undefined): string {
  const j = s.candidate.judge;
  if (s.misread && j) return `Only ${Math.round(j.understoodCorrectly * 100)}% of the test audience understood what it offers.`;
  const objection = quoteOf(j, "objections");
  if (j && lowestPick?.candidate.judge && j.score < lowestPick.candidate.judge.score) return `Scored ${oneDecimal(j.score)} out of 5 with the test audience; the last one picked scored ${oneDecimal(lowestPick.candidate.judge.score)}.${objection ? ` What held it back: ${objection}.` : ""}`;
  if (s.candidate.past && s.candidate.past.index < 1) return `Ads like this one did worse than your average across ${s.candidate.past.ads} earlier ads.`;
  return "Close to one already picked, so it is kept in reserve.";
}

/** Average relevance across everything shown to a group. Low for every idea means the group is wrong, not the ads. */
export function groupRelevance(items: BroxItemResult[]): number | null {
  return items.length ? items.reduce((s, i) => s + i.questions.relevance, 0) / items.length : null;
}
