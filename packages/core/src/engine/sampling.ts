import type { AdTraits } from "../domain/campaign.ts";
import type { ActionPayload } from "../domain/insights.ts";
import type { RecallResponse } from "../domain/memory.ts";
import type { Platform } from "../domain/platforms.ts";
import { currencyDigits, formatMoney, formatPercent } from "./metrics.ts";
import type { Random } from "./random.ts";
import { createRandom, sampleGamma } from "./random.ts";
import type { GammaBelief } from "./stats.ts";
import { chanceHigher } from "./stats.ts";

/**
 * Results arrive as a Poisson count on money spent, so the belief about results per unit of money is a Gamma.
 * A prior of strength 2 at $8 counts as having already seen 2 results for $16.
 */
export interface Prior { costPerResult: number; /** In pretend results. Higher means slower to change its mind. */ strength: number }
export interface Arm {
  id: string; name: string; platform: Platform; groupId?: string | null; adId?: string | null;
  spend: number; results: number; prior?: Prior | null;
}
export interface ArmBelief extends GammaBelief { id: string; /** Expected cost per result. */ cost: number }

const DEFAULT_STRENGTH = 2;
const positive = (v: number | null | undefined) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

/** `index` is how much better than average to expect, where 1 is average and 2 halves the cost. */
export function benchmarkPrior(costPerResult: number, o: { strength?: number; index?: number } = {}): Prior | null {
  if (!(costPerResult > 0)) return null;
  const index = Math.min(2, Math.max(0.5, o.index && Number.isFinite(o.index) ? o.index : 1));
  return { costPerResult: costPerResult / index, strength: o.strength ?? DEFAULT_STRENGTH };
}

/**
 * What past ads with the same traits suggest for a new one, 1 being average. Each trait counts by how many ads prove it,
 * and the whole thing is pulled toward 1, because traits overlap and a few ads prove little.
 */
export function traitIndex(traits: AdTraits, recall: Pick<RecallResponse, "winning" | "losing">, platform?: Platform): { index: number; because: { trait: string; value: string; index: number; ads: number }[] } {
  const values = new Map(Object.entries(traits).map(([k, v]) => [k, String(v)]));
  const because = [...recall.winning, ...recall.losing]
    .filter((t) => values.get(t.trait) === t.value && t.index > 0 && t.ads > 0 && (!platform || t.platforms.length === 0 || t.platforms.includes(platform)))
    .map(({ trait, value, index, ads }) => ({ trait, value, index, ads }));
  const weight = because.reduce((sum, t) => sum + t.ads, 0);
  if (weight === 0) return { index: 1, because };
  const log = because.reduce((sum, t) => sum + t.ads * Math.log(t.index), 0) / weight;
  return { index: Math.min(2, Math.max(0.5, Math.exp(log * (weight / (weight + 6))))), because };
}

/** Beliefs for a set of arms. Arms without a prior share one made from all the arms together, so a lucky first result does not win the day. */
export function beliefs(arms: readonly Arm[], fallbackCost?: number | null): ArmBelief[] {
  const spend = arms.reduce((s, a) => s + positive(a.spend), 0), results = arms.reduce((s, a) => s + positive(a.results), 0);
  const shared = positive(fallbackCost) || (results > 0 && spend > 0 ? spend / results : spend > 0 ? spend : 1);
  return arms.map((a) => {
    const prior = a.prior && a.prior.costPerResult > 0 && a.prior.strength > 0 ? a.prior : { costPerResult: shared, strength: 1 };
    const shape = prior.strength + positive(a.results), rate = prior.strength * prior.costPerResult + positive(a.spend);
    return { id: a.id, shape, rate, cost: rate / shape };
  });
}

export interface ArmOdds {
  id: string; /** Chance this arm is the cheapest of all. They add up to 1. */ chanceBest: number;
  cost: number; /** 8 times in 10 the true cost per result is inside this range. */ costLow: number; costHigh: number;
}
export interface SampleOptions { seed?: number | string; random?: Random; draws?: number; fallbackCost?: number | null }

/** Thompson sampling: draw a believable rate for every arm many times and count how often each one wins. */
export function oddsOfBest(arms: readonly Arm[], o: SampleOptions = {}): ArmOdds[] {
  if (arms.length === 0) return [];
  const random = o.random ?? createRandom(o.seed ?? 1), draws = Math.max(100, o.draws ?? 4000), belief = beliefs(arms, o.fallbackCost);
  const wins = arms.map(() => 0), costs = arms.map(() => [] as number[]);
  for (let d = 0; d < draws; d++) {
    let best = 0, top = -1;
    belief.forEach((b, i) => { const rate = sampleGamma(b.shape, b.rate, random); if (rate > top) { top = rate; best = i; } costs[i]?.push(rate > 0 ? 1 / rate : Infinity); });
    wins[best] = (wins[best] ?? 0) + 1;
  }
  return belief.map((b, i) => {
    const sorted = (costs[i] ?? []).sort((x, y) => x - y);
    return { id: b.id, chanceBest: (wins[i] ?? 0) / draws, cost: b.cost, costLow: sorted[Math.floor(draws * 0.1)] ?? b.cost, costHigh: sorted[Math.floor(draws * 0.9)] ?? b.cost };
  });
}
/** One draw: which arm to favour next. Good arms are picked often, uncertain ones sometimes. */
export function thompsonPick(arms: readonly Arm[], o: SampleOptions = {}): string | null {
  const random = o.random ?? createRandom(o.seed ?? 1);
  let best: string | null = null, top = -1;
  for (const b of beliefs(arms, o.fallbackCost)) { const rate = sampleGamma(b.shape, b.rate, random); if (rate > top) { top = rate; best = b.id; } }
  return best;
}
/** Budget shares that follow the odds, with every arm keeping at least `floor` so the loop never stops testing. */
export function sharesFromOdds(odds: readonly Pick<ArmOdds, "id" | "chanceBest">[], floor = 0.1): Map<string, number> {
  const keep = Math.min(floor, odds.length ? 1 / odds.length : 0), free = 1 - keep * odds.length;
  return new Map(odds.map((a) => [a.id, keep + free * a.chanceBest]));
}

/** Rounds a daily amount down to something a person would type: 17, 170, 1,700. */
export function roundAmount(amount: number, currency: string): number {
  if (!(amount > 0)) return 0;
  const step = Math.max(currencyDigits(currency) === 0 ? 10 : 1, 10 ** (Math.floor(Math.log10(amount)) - 1));
  return Math.floor(amount / step + 1e-9) * step;
}

export interface BudgetArm extends Arm {
  dailyBudget: number; /** Platform minimum for this budget, in the same currency. */ minDailyBudget: number;
  /** False for anything in review, paused or rejected: it keeps its budget and receives none. */ live?: boolean;
  /** The people behind this budget, when the campaign has more than one audience. Left out, `name` says all there is to say. */ audience?: string | null;
  /** The platform, when the campaign runs on more than one. */ place?: string | null;
}
export interface MoveOptions extends SampleOptions {
  currency: string; locale?: string; words: { singular: string; plural: string };
  targetCost: number | null;
  /** Spend needed on both sides before moving anything, as a multiple of the target cost per result. */
  minSpendMultiple: number;
  /** Autopilot limit: most that may be moved in or out of one platform in a day. */
  maxMovePerPlatform: number;
  /** How sure to be that the receiving side is really cheaper. */
  minConfidence?: number;
  /** Share of the total daily budget every arm keeps. */
  explorationFloor?: number;
  maxMoves?: number; horizonDays?: number;
}
export interface BudgetMove {
  from: string; to: string; amountPerDay: number; confidence: number; costFrom: number; costTo: number;
  extraResultsPerDay: number;
  /** What the moved money is wasting where it is now, over the horizon. */
  moneyAtStake: number;
  /** What to call each side: only what sets the two apart, because what they share is said once in `reason`. */ names: { from: string; to: string };
  what: string; label: string; reason: string; action: Extract<ActionPayload, { type: "move_budget" }>;
}

const paid = (a: Arm): number | null => (positive(a.results) ? positive(a.spend) / a.results : null);
/** Two budgets in as few words as it takes: what they share, an audience or a platform, is said once. */
interface Sides { to: string; from: string; names: BudgetMove["names"]; /** Opens the sentence with the numbers. */ lead: string; /** Results come "on" a platform and "from" people. */ by: "on" | "from"; surer: string; what: string; label: string }
function sidesOf(to: BudgetArm, from: BudgetArm, things: string, amount: string): Sides {
  const a = to.audience, b = from.audience;
  if (!a || !b || to.groupId === from.groupId) {
    const [x, y] = a && b ? [to.place ?? to.name, from.place ?? from.name] : [to.name, from.name], less = `${x} brings ${things} for less than ${y}.`;
    return { to: x, from: y, names: { to: x, from: y }, lead: a && b ? `For "${a}", ` : "", by: "on", surer: x, what: a && b ? `For one audience, ${less}` : less, label: `Move ${amount} a day from ${y} to ${x}` };
  }
  const people = { by: "from" as const, surer: "the first one", label: `Move ${amount} a day to the cheaper audience` };
  if (to.platform !== from.platform) return { ...people, to: `"${a}" on ${to.place}`, from: `"${b}" on ${from.place}`, names: { to: to.name, from: from.name }, lead: "", what: `One audience on ${to.place} brings ${things} for less than another on ${from.place}.` };
  return { ...people, to: `"${a}"`, from: `"${b}"`, names: { to: a, from: b }, lead: to.place ? `On ${to.place}, ` : "", what: `One audience brings ${things} for less than another${to.place ? ` on ${to.place}` : ""}.` };
}
/** Says what was really paid, the same numbers the results show. The estimate decides the move and is only named when the count alone does not show why. */
function costWords(s: Sides, to: Arm, from: Arm, costTo: number, costFrom: number, words: MoveOptions["words"], money: (v: number) => string): string {
  const x = paid(to), y = paid(from);
  if (x !== null && y !== null && x < y) return `${s.lead}${s.to} gets ${words.plural} for ${money(x)} each and ${s.from} for ${money(y)}.`;
  if (x !== null && y === null) return `${s.lead}${s.to} gets ${words.plural} for ${money(x)} each. ${s.from} spent ${money(from.spend)} without one.`;
  return `${s.lead}${s.lead ? "we" : "We"} expect ${words.plural} for about ${money(costTo)} each ${s.by} ${s.to} and ${money(costFrom)} ${s.by} ${s.from}, going by what is usual there and what came in so far.`;
}

/**
 * Moves from the dearest arm to the cheapest one while the evidence holds. The surer it is, the more it moves, and it always stays
 * inside the platform minimums, the daily limit and the exploration floor.
 */
export function suggestMoves(arms: readonly BudgetArm[], o: MoveOptions): BudgetMove[] {
  const belief = new Map(beliefs(arms, o.targetCost ?? o.fallbackCost).map((b) => [b.id, b]));
  const totalSpend = arms.reduce((s, a) => s + positive(a.spend), 0), totalResults = arms.reduce((s, a) => s + positive(a.results), 0);
  const reference = positive(o.targetCost) || (totalResults > 0 ? totalSpend / totalResults : 0);
  if (!(reference > 0)) return [];
  const enough = reference * o.minSpendMultiple;
  const ready = arms.filter((a) => a.live !== false && positive(a.spend) >= enough && positive(a.dailyBudget) > 0);
  const budget = new Map(arms.map((a) => [a.id, positive(a.dailyBudget)]));
  const keep = (o.explorationFloor ?? 0.1) * [...budget.values()].reduce((a, b) => a + b, 0);
  const moved = new Map<Platform, number>();
  const gave = new Set<string>(), got = new Set<string>();
  const cost = (a: Arm) => belief.get(a.id)?.cost ?? Infinity;
  const ranked = [...ready].sort((a, b) => cost(a) - cost(b));
  const money = (v: number) => formatMoney(v, o.currency, { locale: o.locale });
  const moves: BudgetMove[] = [];
  for (const from of [...ranked].reverse()) {
    if (moves.length >= (o.maxMoves ?? 3)) break;
    if (got.has(from.id)) continue;
    for (const to of ranked) {
      if (to.id === from.id || gave.has(to.id)) continue;
      const a = belief.get(to.id), b = belief.get(from.id);
      if (!a || !b || a.cost >= b.cost) break;
      const confidence = chanceHigher(a, b);
      if (confidence < (o.minConfidence ?? 0.8)) continue;
      const samePlatform = to.platform === from.platform;
      const room = Math.min(o.maxMovePerPlatform - (moved.get(from.platform) ?? 0), samePlatform ? Infinity : o.maxMovePerPlatform - (moved.get(to.platform) ?? 0));
      const spare = (budget.get(from.id) ?? 0) - Math.max(positive(from.minDailyBudget), keep);
      const amount = roundAmount(Math.min(room, spare * Math.min(1, (confidence - 0.5) * 2)), o.currency);
      if (amount < Math.max(1, (budget.get(from.id) ?? 0) * 0.05)) continue;
      budget.set(from.id, (budget.get(from.id) ?? 0) - amount); budget.set(to.id, (budget.get(to.id) ?? 0) + amount);
      moved.set(from.platform, (moved.get(from.platform) ?? 0) + amount);
      if (!samePlatform) moved.set(to.platform, (moved.get(to.platform) ?? 0) + amount);
      gave.add(from.id); got.add(to.id);
      const s = sidesOf(to, from, o.words.plural, money(amount));
      moves.push({
        from: from.id, to: to.id, amountPerDay: amount, confidence, costFrom: b.cost, costTo: a.cost,
        extraResultsPerDay: amount * (1 / a.cost - 1 / b.cost), moneyAtStake: Math.round(amount * (1 - a.cost / b.cost) * (o.horizonDays ?? 7) * 100) / 100,
        names: s.names, what: s.what, label: s.label, reason: `${costWords(s, to, from, a.cost, b.cost, o.words, money)} The chance that ${s.surer} is really cheaper is ${formatPercent(Math.min(0.99, confidence), { digits: 0 })}.`,
        action: { type: "move_budget", from: { platform: from.platform, groupId: from.groupId ?? null }, to: { platform: to.platform, groupId: to.groupId ?? null }, amountPerDay: amount },
      });
      break;
    }
  }
  return moves;
}
