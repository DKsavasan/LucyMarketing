import type { Goal, Platform } from "@marketone/core";
import { PLATFORMS } from "@marketone/core";

export type BenchmarkMetric = "cpm" | "ctr" | "cpc" | "conversion_rate" | "cost_per_result" | "hook_rate" | "completion_rate" | "frequency" | "aov";
/** A row of the benchmarks table. Rates are fractions (0.012 is 1.2%), money is in `currency`. */
export interface BenchmarkRow {
  platform: string; industry: string; goal: string | null; country: string; metric: string;
  low: number | string | null; mid: number | string; high: number | string | null; unit: string; currency: string | null; derived?: boolean; source?: string;
}
export interface BenchmarkQuery { platform: Platform; industry?: string | null; goal?: Goal | null; metric: BenchmarkMetric; country?: string | null }
export interface Benchmark {
  metric: BenchmarkMetric; low: number; mid: number; high: number; currency: string | null;
  /** Arithmetic was used instead of, or inside, a published row. */
  derived: boolean;
  /** How it was worked out, or which row it is. */
  basis: string;
  matched: { industry: boolean; goal: boolean; country: boolean };
  /** 0 to 7: how closely the row fits the question. */
  fit: number;
}

const ALL = "all";
const MONEY: ReadonlySet<string> = new Set(["cpm", "cpc", "cost_per_result", "aov"]);
const num = (v: number | string | null | undefined): number | null => { const n = v === null || v === undefined ? NaN : Number(v); return Number.isFinite(n) ? n : null; };
const same = (a: string | null | undefined, b: string | null | undefined): boolean => !!a && !!b && a.toLowerCase() === b.toLowerCase();

/** What each match is worth. Where people live moves the price of attention most; what the ad asks for moves everything after it. */
function fitOf(r: BenchmarkRow, q: BenchmarkQuery): number | null {
  const industry = same(r.industry, q.industry), goal = same(r.goal, q.goal), country = same(r.country, q.country);
  if (!industry && r.industry !== ALL) return null;
  if (!goal && r.goal !== null) return null;
  if (!country && r.country !== ALL) return null;
  const [g, i, c] = q.metric === "cpm" || q.metric === "cpc" ? [2, 1, 4] : [4, 2, 1];
  return (goal ? g! : 0) + (industry ? i! : 0) + (country ? c! : 0);
}

function direct(rows: readonly BenchmarkRow[], q: BenchmarkQuery): Benchmark | null {
  let best: BenchmarkRow | null = null, fit = -1;
  for (const r of rows) {
    if (r.platform !== q.platform || r.metric !== q.metric || !(Number(r.mid) > 0)) continue;
    const f = fitOf(r, q);
    if (f !== null && (f > fit || (f === fit && best?.derived && !r.derived))) { best = r; fit = f; }
  }
  if (!best) return null;
  const mid = Number(best.mid);
  return {
    metric: q.metric, mid, low: num(best.low) ?? mid, high: num(best.high) ?? mid, currency: MONEY.has(q.metric) ? best.currency ?? "USD" : null, derived: best.derived ?? false,
    basis: best.source ?? `${best.platform} ${best.metric}`, matched: { industry: same(best.industry, q.industry), goal: same(best.goal, q.goal), country: same(best.country, q.country) }, fit,
  };
}

type Formula = { from: [BenchmarkMetric, BenchmarkMetric]; run: (a: number, b: number) => number; text: string; /** Whether the second input pushes the answer down. */ inverse: boolean };
const FORMULAS: Partial<Record<BenchmarkMetric, Formula[]>> = {
  cpc: [{ from: ["cpm", "ctr"], run: (a, b) => a / (1000 * b), text: "cpm / (1000 x ctr)", inverse: true }, { from: ["cost_per_result", "conversion_rate"], run: (a, b) => a * b, text: "cost per result x conversion rate", inverse: false }],
  ctr: [{ from: ["cpm", "cpc"], run: (a, b) => a / (1000 * b), text: "cpm / (1000 x cpc)", inverse: true }],
  cpm: [{ from: ["cpc", "ctr"], run: (a, b) => a * b * 1000, text: "cpc x ctr x 1000", inverse: false }],
  conversion_rate: [{ from: ["cpc", "cost_per_result"], run: (a, b) => a / b, text: "cpc / cost per result", inverse: true }],
  cost_per_result: [{ from: ["cpc", "conversion_rate"], run: (a, b) => a / b, text: "cpc / conversion rate", inverse: true }],
};

function resolve(rows: readonly BenchmarkRow[], q: BenchmarkQuery, trail: BenchmarkMetric[]): Benchmark | null {
  const found = direct(rows, q);
  if (found) return found;
  for (const f of FORMULAS[q.metric] ?? []) {
    if (f.from.some((m) => trail.includes(m))) continue;
    const [a, b] = f.from.map((metric) => resolve(rows, { ...q, metric }, [...trail, q.metric]));
    if (!a || !b || (a.currency && b.currency && a.currency !== b.currency)) continue;
    const ends = [f.run(a.low, f.inverse ? b.high : b.low), f.run(a.high, f.inverse ? b.low : b.high)].sort((x, y) => x - y);
    return {
      metric: q.metric, mid: f.run(a.mid, b.mid), low: ends[0]!, high: ends[1]!, currency: MONEY.has(q.metric) ? a.currency ?? b.currency : null, derived: true,
      basis: f.text, matched: { industry: a.matched.industry && b.matched.industry, goal: a.matched.goal && b.matched.goal, country: a.matched.country && b.matched.country }, fit: Math.min(a.fit, b.fit),
    };
  }
  return null;
}

/** The closest published figure, from most specific to most general, or one worked out from two others. Null when nothing supports it. */
export function benchmarkFor(rows: readonly BenchmarkRow[], q: BenchmarkQuery): Benchmark | null { return resolve(rows, q, []); }

/** The average for other platforms, only for figures a platform does not publish at all. Always marked as derived. */
export function benchmarkElsewhere(rows: readonly BenchmarkRow[], q: BenchmarkQuery): Benchmark | null {
  const others = PLATFORMS.filter((p) => p !== q.platform).map((platform) => direct(rows, { ...q, platform })).filter((b) => b !== null);
  if (others.length === 0) return null;
  const mean = (pick: (b: Benchmark) => number): number => Math.exp(others.reduce((sum, b) => sum + Math.log(Math.max(pick(b), 1e-9)), 0) / others.length);
  return { ...others[0]!, mid: mean((b) => b.mid), low: mean((b) => b.low), high: mean((b) => b.high), derived: true, basis: "average of the other platforms", fit: 0 };
}

export interface References {
  /** Account currency. */
  cpm: number; ctr: number; cpc: number;
  /** Results per link click. On traffic a result is a site visit; on awareness it is a person reached, so there is no rate. */
  conversionRate: number; costPerResult: number; aov: number;
  hookRate: number; completionRate: number; frequency: number;
  /** Which figures had no published source, so the app can say so. */
  assumed: string[];
}

const THOUSAND = Math.log(1000);
/** How far each published figure is trusted when they do not multiply out to each other. */
const TRUST = { cpm: 1, ctr: 1, cpc: 1, conversion_rate: 1, cost_per_result: 3 };

/** Solves a small symmetric system by elimination. */
function solve3(a: number[][], b: number[]): [number, number, number] {
  const m = a.map((row, i) => [...row, b[i]!]);
  for (let i = 0; i < 3; i++) {
    let p = i;
    for (let r = i + 1; r < 3; r++) if (Math.abs(m[r]![i]!) > Math.abs(m[p]![i]!)) p = r;
    [m[i], m[p]] = [m[p]!, m[i]!];
    for (let r = 0; r < 3; r++) if (r !== i) { const k = m[r]![i]! / m[i]![i]!; for (let c = i; c < 4; c++) m[r]![c] = m[r]![c]! - k * m[i]![c]!; }
  }
  return [m[0]![3]! / m[0]![0]!, m[1]![3]! / m[1]![1]!, m[2]![3]! / m[2]![2]!];
}

/**
 * One coherent set of figures for an account. Published numbers come from different reports, so cost per click rarely equals
 * cost per thousand divided by click rate; this finds the closest set that does multiply out.
 */
export function referencesFor(
  rows: readonly BenchmarkRow[],
  q: { platform: Platform; industry: string | null; goal: Goal; country: string | null; currency: string; aov: number | null },
  toAccount: (amount: number, currency: string) => number,
  usual: { frequency: number; hook: number; completion: number; arrives: number },
): References {
  const assumed: string[] = [];
  const get = (metric: BenchmarkMetric): Benchmark | null => benchmarkFor(rows, { ...q, metric });
  const money = (b: Benchmark | null): number | null => (b ? toAccount(b.mid, b.currency ?? "USD") : null);
  const asksForResult = q.goal === "sales" || q.goal === "leads" || q.goal === "app_installs";

  const a = [[1e-9, 0, 0], [0, 1e-9, 0], [0, 0, 1e-9]], b = [0, 0, 0];
  const add = (w: number, v: [number, number, number], y: number): void => { for (let i = 0; i < 3; i++) { b[i] = b[i]! + w * v[i]! * y; for (let j = 0; j < 3; j++) a[i]![j] = a[i]![j]! + w * v[i]! * v[j]!; } };
  const published = (metric: BenchmarkMetric): Benchmark | null => direct(rows, { ...q, metric });
  const cpm = published("cpm"), ctr = published("ctr"), cpc = published("cpc");
  if ([cpm, ctr, cpc].filter(Boolean).length < 2) throw new Error(`The benchmarks table needs two of cpm, ctr and cpc for ${q.platform}`);
  if (cpm) add(TRUST.cpm, [1, 0, 0], Math.log(money(cpm)!));
  if (ctr) add(TRUST.ctr, [0, 1, 0], Math.log(ctr.mid));
  if (cpc) add(TRUST.cpc, [1, -1, 0], Math.log(money(cpc)!) + THOUSAND);
  if (asksForResult) {
    const rate = published("conversion_rate"), cost = published("cost_per_result");
    if (!rate && !cost) throw new Error(`The benchmarks table needs a conversion_rate or cost_per_result for ${q.goal} on ${q.platform}`);
    if (rate) add(TRUST.conversion_rate, [0, 0, 1], Math.log(rate.mid));
    if (cost) add(TRUST.cost_per_result, [1, -1, -1], Math.log(money(cost)!) + THOUSAND);
  } else add(1, [0, 0, 1], 0);

  const [m, c, v] = solve3(a, b);
  const out = { cpm: Math.exp(m), ctr: Math.min(0.5, Math.exp(c)), conversionRate: Math.min(0.7, Math.exp(v)) };
  const rateOr = (metric: BenchmarkMetric, fallback: number): number => {
    const own = get(metric);
    if (own) return own.mid;
    assumed.push(metric);
    return benchmarkElsewhere(rows, { ...q, metric })?.mid ?? fallback;
  };
  const price = out.cpm / 1000 / out.ctr;
  let aov = q.aov;
  if (aov === null && q.goal === "sales") { aov = money(get("aov") ?? benchmarkElsewhere(rows, { ...q, metric: "aov" })); assumed.push("aov"); }
  const frequency = rateOr("frequency", usual.frequency);
  if (q.goal === "traffic") out.conversionRate = usual.arrives;
  return {
    ...out, conversionRate: q.goal === "awareness" ? 0 : out.conversionRate, cpc: price, costPerResult: q.goal === "awareness" ? (out.cpm / 1000) * frequency : price / out.conversionRate, aov: aov ?? 0,
    hookRate: rateOr("hook_rate", usual.hook), completionRate: rateOr("completion_rate", usual.completion), frequency, assumed,
  };
}
