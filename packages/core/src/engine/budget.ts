import type { CampaignPlan } from "../domain/campaign.ts";
import type { AdFormat, Platform } from "../domain/platforms.ts";
import { DRIFT, ENOUGH_RESULTS, ownCost } from "./evidence.ts";
import { currencyDigits, formatMoney, formatNumber } from "./metrics.ts";
import { daysInclusive } from "./time.ts";

export interface SplitGroup { id: string; name: string; share: number; isTest?: boolean }
export interface SplitPlatform {
  platform: Platform; name: string; weight: number;
  /** Least each audience group must spend a day on this platform, in the campaign's currency. From platform_rules. */
  minPerGroup?: number | null;
  /** Least the whole campaign must spend a day on this platform, when it has such a rule. */
  minPerCampaign?: number | null;
  /** Stays whenever the budget covers its minimum, even when others have to make room. */
  keep?: boolean;
}
export interface SplitInput {
  total: number; currency: string;
  /** YYYY-MM-DD, both included. */
  start: string; end: string;
  groups: readonly SplitGroup[]; platforms: readonly SplitPlatform[];
  /** Share of the budget kept for the test group. */
  testShare?: { min: number; max: number };
  /** With both, the split warns when audiences are too small to learn from. resultsPerWeek is the learningResultsPerWeek insight rule. */
  learning?: { costPerResult: number; resultsPerWeek: number } | null;
  locale?: string;
}
export interface Allocation {
  groupId: string; platform: Platform;
  /** What goes on the platform. dailyBudget times days is never more than total, and is short of it by less than one cent a day. */
  dailyBudget: number;
  /** Over the whole campaign. These add up to the campaign total to the cent. */
  total: number;
}
export interface Dropped { kind: "platform" | "group"; id: string; name: string; reason: string }
export type PlanWarning = CampaignPlan["warnings"][number];
export interface BudgetSplit {
  days: number; dailyTotal: number; allocations: Allocation[];
  byPlatform: { platform: Platform; dailyBudget: number; total: number; share: number }[];
  byGroup: { groupId: string; dailyBudget: number; total: number; share: number }[];
  dropped: Dropped[]; warnings: PlanWarning[];
  /** Smallest total that would run every chosen platform and audience for these dates. */
  totalForEverything: number;
}

const positive = (v: number | null | undefined) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
function shares(values: readonly number[]): number[] {
  const clean = values.map(positive), sum = clean.reduce((a, b) => a + b, 0);
  return sum > 0 ? clean.map((v) => v / sum) : clean.map(() => 1 / Math.max(1, clean.length));
}

/** Splits whole cents by weight, giving every item at least its floor. Needs sum of floors <= total. */
export function splitWithFloors(total: number, items: readonly { weight: number; floor: number }[]): number[] {
  if (items.length === 0) return [];
  const weights = shares(items.map((i) => i.weight));
  const fixed = new Set<number>();
  const want = items.map(() => 0);
  for (;;) {
    let room = total, weight = 0;
    items.forEach((item, i) => { if (fixed.has(i)) room -= item.floor; else weight += weights[i] ?? 0; });
    let lifted = false;
    items.forEach((item, i) => {
      if (fixed.has(i)) { want[i] = item.floor; return; }
      const open = items.length - fixed.size;
      want[i] = weight > 0 ? (room * (weights[i] ?? 0)) / weight : room / open;
    });
    items.forEach((item, i) => { if (!fixed.has(i) && (want[i] ?? 0) < item.floor) { fixed.add(i); lifted = true; } });
    if (!lifted || fixed.size === items.length) break;
  }
  const out = want.map((w, i) => Math.max(items[i]?.floor ?? 0, Math.floor(w + 1e-9)));
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = want.map((w, i) => ({ i, rest: w - Math.floor(w + 1e-9) })).sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (let k = 0; left > 0; k = (k + 1) % order.length) { const i = order[k]?.i ?? 0; out[i] = (out[i] ?? 0) + 1; left--; }
  return out;
}

function subsets<T>(items: readonly T[]): T[][] {
  const out: T[][] = [];
  for (let mask = 1; mask < 1 << items.length; mask++) out.push(items.filter((_, i) => mask & (1 << i)));
  return out;
}
const list = (names: readonly string[]) => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

/**
 * Turns one total into a daily budget per audience and platform. Looks at every combination of platforms and audiences that meets the
 * minimums and keeps the one that holds on to most of the plan, so nothing is starved and everything left out comes with a reason.
 */
export function splitBudget(input: SplitInput): BudgetSplit {
  const scale = 10 ** currencyDigits(input.currency);
  const days = Math.max(1, daysInclusive(input.start, input.end));
  const total = Math.round(positive(input.total) * scale);
  const money = (cents: number) => formatMoney(cents / scale, input.currency, { locale: input.locale });
  const perDay = (cents: number) => money(Math.ceil(cents / days - 1e-9));
  const warnings: PlanWarning[] = [];
  const empty: BudgetSplit = { days, dailyTotal: 0, allocations: [], byPlatform: [], byGroup: [], dropped: [], warnings, totalForEverything: 0 };
  if (daysInclusive(input.start, input.end) < 1) warnings.push({ code: "dates_reversed", message: "The end date is before the start date, so this is worked out for one day. Check the dates." });
  if (input.groups.length === 0 || input.platforms.length === 0) { warnings.push({ code: "nothing_to_fund", message: "Pick at least one platform and one audience." }); return empty; }
  if (total === 0) { warnings.push({ code: "no_budget", message: "Set a budget above zero." }); return empty; }

  const floorOf = (amount: number | null | undefined) => Math.ceil(positive(amount) * scale - 1e-6) * days;
  const weight = shares(input.platforms.map((p) => p.weight));
  const platforms = input.platforms.map((p, i) => ({ ...p, weight: weight[i] ?? 0, floor: floorOf(p.minPerGroup), campaignFloor: floorOf(p.minPerCampaign) }));
  const hasMain = input.groups.some((g) => !g.isTest);
  const share = shares(input.groups.map((g) => g.share));
  const groups = input.groups.map((g, i) => ({ ...g, share: share[i] ?? 0 }));
  const main = groups.filter((g) => !hasMain || !g.isTest), tests = groups.filter((g) => hasMain && g.isTest);
  type P = (typeof platforms)[number]; type G = (typeof groups)[number];

  const limits = input.testShare ?? { min: 0.15, max: 0.2 };
  const asked = sum(tests.map((g) => g.share));
  const testShare = tests.length ? Math.min(limits.max, Math.max(limits.min, asked)) : 0;
  const mainShares = shares(main.map((g) => g.share));
  const mainShareOf = (g: G) => mainShares[main.indexOf(g)] ?? 0;

  const needs = (ps: readonly P[], gs: readonly G[]) => sum(ps.map((p) => Math.max(p.floor * gs.length, p.campaignFloor)));
  // A test group may run on fewer platforms than the rest, so its share goes to the ones it can afford
  const testPlan = (ps: readonly P[]): { on: P[]; amount: number } | null => {
    if (tests.length === 0) return null;
    for (const s of [testShare, limits.max]) {
      const amount = Math.round(total * s);
      const fits = subsets(ps).filter((q) => sum(q.map((p) => p.floor)) * tests.length <= amount).sort((a, b) => sum(b.map((p) => p.weight)) - sum(a.map((p) => p.weight)) || b.length - a.length);
      if (fits[0]) return { on: fits[0], amount };
    }
    return null;
  };

  type Cell = { group: G; p: P; cents: number };
  type Choice = { ps: P[]; gs: G[]; test: ReturnType<typeof testPlan>; cells: Cell[]; value: number };
  const build = (ps: readonly P[], gs: readonly G[], test: ReturnType<typeof testPlan>, floors: boolean): Cell[] => {
    const cells: Cell[] = [], testOn = new Map<P, number>(), amount = test?.amount ?? 0;
    const place = (p: P, list: readonly G[], cents: number) => splitWithFloors(cents, list.map((g) => ({ weight: g.share, floor: floors ? p.floor : 0 }))).forEach((c, k) => cells.push({ group: list[k] as G, p, cents: c }));
    if (test) splitWithFloors(amount, test.on.map((p) => ({ weight: p.weight, floor: p.floor * tests.length }))).forEach((cents, i) => { const p = test.on[i] as P; testOn.set(p, cents); place(p, tests, cents); });
    splitWithFloors(total - amount, ps.map((p) => ({ weight: p.weight, floor: floors ? Math.max(p.floor * gs.length, p.campaignFloor - (testOn.get(p) ?? 0)) : 0 }))).forEach((cents, i) => place(ps[i] as P, gs, cents));
    return cells;
  };
  const testShares = shares(tests.map((g) => g.share));
  const plannedShare = (g: G, p: P) => p.weight * (tests.includes(g) ? testShare * (testShares[tests.indexOf(g)] ?? 0) : (1 - testShare) * mainShareOf(g));

  let best: Choice | null = null;
  const consider = (ps: P[], gs: G[], test: ReturnType<typeof testPlan>) => {
    if (needs(ps, gs) > total - (test?.amount ?? 0)) return;
    const cells = build(ps, gs, test, true);
    // How much of the money still goes where the plan wanted it, so a minimum that swallows the budget counts against a platform
    const value = ps.filter((p) => p.keep).length + sum(cells.map((c) => Math.min(c.cents / total, plannedShare(c.group, c.p))));
    if (!best || value > best.value + 1e-6 || (value > best.value - 1e-6 && cells.length > best.cells.length)) best = { ps, gs, test, cells, value };
  };
  for (const ps of subsets(platforms)) { const test = testPlan(ps); for (const gs of subsets(main)) { if (test) consider(ps, gs, test); consider(ps, gs, null); } }

  const below = best === null;
  if (!best) {
    const p = [...platforms].sort((a, b) => needs([a], main.slice(0, 1)) - needs([b], main.slice(0, 1)) || b.weight - a.weight)[0] as P;
    const g = [...main].sort((a, b) => b.share - a.share)[0] as G;
    best = { ps: [p], gs: [g], test: null, cells: build([p], [g], null, false), value: 0 };
    const need = needs([p], [g]);
    const dayFloor = need / days, affordable = Math.floor(total / dayFloor);
    warnings.push({ code: "below_minimum", platform: p.platform, message: `${money(total)} over ${days} ${days === 1 ? "day" : "days"} is ${money(Math.floor(total / days))} a day, below the least ${p.name} accepts, ${money(dayFloor)} a day. Raise the budget to ${money(need)}${affordable >= 1 && days > 1 ? ` or run it for ${affordable} ${affordable === 1 ? "day" : "days"}` : ""}.` });
  }
  const chosen = best as Choice, cells = chosen.cells, testAmount = chosen.test?.amount ?? 0;
  cells.sort((a, b) => groups.indexOf(a.group) - groups.indexOf(b.group) || platforms.indexOf(a.p) - platforms.indexOf(b.p));

  const dropped: Dropped[] = [];
  const drop = (d: Dropped, code: string, platform?: Platform) => { dropped.push(d); warnings.push({ code, message: d.reason, platform: platform ?? null }); };
  const budget = `${money(Math.floor(total / days))} a day`;
  for (const p of platforms.filter((x) => !chosen.ps.includes(x))) {
    const need = needs([p], chosen.gs);
    const reason = need > 0
      ? `${p.name} is left out. It needs at least ${perDay(need)} a day for ${chosen.gs.length === 1 ? "one audience" : `${chosen.gs.length} audiences`}, and your ${budget} goes further on ${list(chosen.ps.map((x) => x.name))}.`
      : `${p.name} is left out because your ${budget} does not cover the minimums of every platform.`;
    drop({ kind: "platform", id: p.platform, name: p.name, reason }, "platform_dropped", p.platform);
  }
  for (const g of main.filter((x) => !chosen.gs.includes(x))) {
    drop({ kind: "group", id: g.id, name: g.name, reason: `The audience "${g.name}" is left out. ${budget} covers the minimums for ${chosen.gs.length === 1 ? "one audience" : `${chosen.gs.length} audiences`}, and fewer audiences learn faster on a small budget.` }, "group_dropped");
  }
  if (tests.length && !chosen.test) {
    for (const g of tests) drop({ kind: "group", id: g.id, name: g.name, reason: `The test audience "${g.name}" is left out. About ${Math.round(testShare * 100)}% of ${budget} is less than any platform's minimum for one audience.` }, "test_group_dropped");
  } else if (chosen.test && chosen.test.on.length < chosen.ps.length) {
    warnings.push({ code: "test_group_partial", message: `The test audience runs on ${list(chosen.test.on.map((p) => p.name))} only, so its ${Math.round((testAmount / total) * 100)}% of the budget meets the minimum there.` });
  }

  const dailyOf = (cents: number) => Math.floor(cents / days) / scale;
  const allocations = cells.map((c) => ({ groupId: c.group.id, platform: c.p.platform, dailyBudget: dailyOf(c.cents), total: c.cents / scale }));
  const roll = (list: typeof cells) => ({ dailyBudget: Math.round(sum(list.map((c) => Math.floor(c.cents / days)))) / scale, total: sum(list.map((c) => c.cents)) / scale, share: sum(list.map((c) => c.cents)) / total });
  const byPlatform = chosen.ps.map((p) => ({ platform: p.platform, ...roll(cells.filter((c) => c.p === p)) }));
  const byGroup = groups.filter((g) => cells.some((c) => c.group === g)).map((g) => ({ groupId: g.id, ...roll(cells.filter((c) => c.group === g)) }));

  const keptWeight = sum(chosen.ps.map((p) => p.weight));
  chosen.ps.forEach((p, i) => {
    const got = byPlatform[i]?.share ?? 0, planned = keptWeight > 0 ? p.weight / keptWeight : 0;
    if (!below && chosen.ps.length > 1 && got > planned + 0.1 && got > planned * 1.25) warnings.push({ code: "minimum_takes_share", platform: p.platform, message: `${p.name} takes ${Math.round(got * 100)}% of the budget because of its minimum of ${perDay(Math.max(p.floor * chosen.gs.length, p.campaignFloor))} a day. A larger budget or fewer audiences would even this out.` });
  });
  if (input.learning && input.learning.costPerResult > 0) {
    const need = input.learning.resultsPerWeek;
    const weekly = cells.map((c) => ((c.cents / scale / days) * 7) / (input.learning?.costPerResult ?? 1));
    const thin = weekly.filter((w) => w < need).length;
    if (thin > cells.length / 2) warnings.push({ code: "slow_learning", message: `At about ${formatMoney(input.learning.costPerResult, input.currency, { locale: input.locale })} per result, most audiences would get around ${formatNumber(Math.max(...weekly.filter((w) => w < need)), { digits: 0 })} results a week or fewer. Platforms learn best from about ${need}, so fewer audiences or platforms would help.` });
  }

  const everythingMain = needs(platforms, main), everythingTest = sum(platforms.map((p) => p.floor)) * tests.length;
  const everything = Math.max(everythingMain / (1 - (tests.length ? limits.max : 0)), tests.length ? everythingTest / limits.max : 0);
  const runsEverything = dropped.length === 0 && (!chosen.test || chosen.test.on.length === platforms.length);
  const totalForEverything = runsEverything && !below ? Math.min(total, everything) : everything;
  return { days, dailyTotal: sum(cells.map((c) => Math.floor(c.cents / days))) / scale, allocations, byPlatform, byGroup, dropped, warnings, totalForEverything: Math.ceil(totalForEverything - 1e-6) / scale };
}

/* ---------- What to expect ---------- */

export type Expectation = CampaignPlan["expect"];
export interface CostBenchmark { platform: Platform; /** Cost per result in the campaign's currency. */ low: number | null; mid: number; high: number | null; /** For example "2025". */ published?: string | null }
export interface CostHistory { platform: Platform; spend: number; results: number }
export interface ForecastInput {
  spend: readonly { platform: Platform; name: string; amount: number }[];
  benchmarks: readonly CostBenchmark[]; history?: readonly CostHistory[];
  /** Past results from which a platform's own history stands alone. Before that it is weighed together with the benchmark. */
  minHistoryResults?: number;
  /** Whose results `history` holds. Made-up example campaigns are never called the brand's own. */
  historyFrom?: "own" | "examples";
  currency: string; words: { singular: string; plural: string };
}
const round = (v: number) => Math.round(v * 100) / 100;

/** A range, never a promise. Null when there is neither history nor a benchmark for any chosen platform. */
export function forecast(i: ForecastInput): Expectation | null {
  let covered = 0, low = 0, high = 0, fromHistory = 0;
  const missing: string[] = [], published = new Set<string>();
  for (const s of i.spend) {
    if (!(s.amount > 0)) continue;
    const past = (i.history ?? []).filter((h) => h.platform === s.platform);
    const spend = sum(past.map((h) => positive(h.spend))), results = sum(past.map((h) => positive(h.results)));
    const b = i.benchmarks.find((x) => x.platform === s.platform && x.mid > 0);
    const { cost, own } = ownCost({ spend, results }, b?.mid ?? null, i.minHistoryResults ?? ENOUGH_RESULTS);
    if (cost === null) { missing.push(s.name); continue; }
    // 80% range for the count already seen, plus the usual drift between one campaign and the next; the published range for the rest
    const seen = Math.exp(1.28 * Math.sqrt(1 / Math.max(1, results) + DRIFT ** 2)), down = b ? b.mid / Math.min(b.low && b.low > 0 ? b.low : b.mid, b.mid) : 1, up = b ? Math.max(b.high ?? b.mid, b.mid) / b.mid : 1;
    const cheap = cost / (down ** (1 - own) * seen ** own), dear = cost * up ** (1 - own) * seen ** own;
    fromHistory += s.amount * own;
    if (b?.published && own < 1) published.add(b.published);
    covered += s.amount; low += s.amount / dear; high += s.amount / cheap;
  }
  if (covered === 0 || high <= 0) return null;
  const own = fromHistory / covered, basis = own > 0.5 ? "your_history" : "benchmarks";
  const from = [...published].sort(), made = i.historyFrom === "examples", whose = made ? "the example campaigns you added" : "your own past campaigns";
  const averages = `published averages for businesses like yours${from.length ? ` (${from.length === 1 ? from[0] : `${from[0]} to ${from.at(-1)}`})` : ""}`;
  const notes = [
    own > 0.95 ? `Based on ${whose}${made ? ", not on ads you ran" : ""}.`
      : own > 0.5 ? `Based mostly on ${whose}${made ? ", not on ads you ran" : ", with published averages where they say too little"}.`
      : own >= 0.05 ? `Based on ${averages} and a little on ${whose}, so treat it as a rough range.`
      : `Based on ${averages}, not your own results, so treat it as a rough range.`,
    "The first week usually costs more while the platforms learn.",
  ];
  if (missing.length) notes.push(`${list(missing)} ${missing.length === 1 ? "is" : "are"} not counted, because there are no figures to go on.`);
  if (low < 1) notes.push(`On this budget you may not see a single ${i.words.singular}.`);
  return { resultsLow: Math.floor(low), resultsHigh: Math.max(Math.floor(low), Math.round(high)), costPerResultLow: round(covered / high), costPerResultHigh: round(covered / low), basis, note: notes.join(" ") };
}

/* ---------- Choosing platforms ---------- */

export interface PlatformCandidate {
  platform: Platform; name: string;
  /** goal_platforms row for the campaign's goal. */
  baseWeight: number; bestFormats: readonly string[]; needsPixel: boolean; needsApp: boolean; reason: string;
  /** Core ages on the platform, when known from data. */
  ages?: readonly [number, number] | null;
  connection: { status: string; pixelId: string | null; pixelStatus?: string | null } | null;
  /** This brand's own quality index on the platform, 1 is average. From recall or past outcomes. */
  historyIndex?: number | null;
}
export interface ChooseInput {
  candidates: readonly PlatformCandidate[]; audiences: readonly { ageMin: number; ageMax: number }[]; formats: readonly AdFormat[]; hasApp: boolean;
  /** Platforms the user asked for. They are chosen whenever they can run. */
  requested?: readonly Platform[];
  /** Whose results each historyIndex comes from, for the words only. */
  historyFrom?: "own" | "examples";
  /** Platforms scoring below this share of the best one are not picked. */
  keepAbove?: number; max?: number;
}
export interface PlatformChoice {
  platform: Platform; name: string; chosen: boolean; score: number;
  /** Share of the budget among the chosen platforms, ready for splitBudget. Zero when not chosen. */
  weight: number; reason: string;
  blocker: { code: "not_connected" | "needs_pixel" | "needs_app"; message: string } | null;
}

const ageFit = (ages: readonly [number, number], audience: { ageMin: number; ageMax: number }) => {
  const lo = Math.max(ages[0], audience.ageMin), hi = Math.min(ages[1] >= 65 ? 99 : ages[1], audience.ageMax >= 65 ? 99 : audience.ageMax);
  const span = Math.max(1, Math.min(audience.ageMax, 65) - audience.ageMin);
  return Math.max(0, Math.min(1, (hi - lo) / span));
};
const CONNECTED = new Set(["connected", "active", "ok", "expiring"]);

/** Scores each platform for this goal and audience, best first, and says in one line why each is in or out. */
export function choosePlatforms(i: ChooseInput): PlatformChoice[] {
  const scored = i.candidates.map((c) => {
    const blocker: PlatformChoice["blocker"] = !c.connection || !CONNECTED.has(c.connection.status) ? { code: "not_connected", message: `Connect ${c.name} to use it.` }
      : c.needsPixel && (!c.connection.pixelId || c.connection.pixelStatus === "silent" || c.connection.pixelStatus === "missing") ? { code: "needs_pixel", message: `${c.name} needs its tracking code on the page people go to for this goal. If you cannot add it there, choose "Get more visits" instead.` }
      : c.needsApp && !i.hasApp ? { code: "needs_app", message: `${c.name} needs your app's store link for this goal.` } : null;
    const ages = c.ages ?? null;
    const age = ages && i.audiences.length ? 0.2 + 0.8 * (sum(i.audiences.map((a) => ageFit(ages, a))) / i.audiences.length) : 1;
    const wanted = i.formats.filter((f) => c.bestFormats.includes(f)).length;
    const format = i.formats.length === 0 || c.bestFormats.length === 0 ? 1 : wanted > 0 ? 1 : 0.5;
    const history = typeof c.historyIndex === "number" && Number.isFinite(c.historyIndex) ? Math.min(1.6, Math.max(0.6, c.historyIndex)) : 1;
    return { c, blocker, age, format, history, score: positive(c.baseWeight) * age * format * history };
  });
  const open = scored.filter((s) => !s.blocker);
  const top = Math.max(0, ...open.map((s) => s.score));
  const asked = new Set(i.requested ?? []);
  const ranked = [...scored].sort((a, b) => Number(!!a.blocker) - Number(!!b.blocker) || b.score - a.score);
  let picked = 0;
  const choices = ranked.map((s) => {
    const good = s.score > 0 && s.score >= top * (i.keepAbove ?? 0.35);
    const chosen = !s.blocker && picked < (i.max ?? Infinity) && (asked.size > 0 ? asked.has(s.c.platform) : good);
    if (chosen) picked++;
    const who = i.historyFrom === "examples" ? "The example campaigns have" : "Your own ads have";
    const extra = s.history > 1.1 ? ` ${who} done well here.` : s.history < 0.9 ? ` ${who} done less well here so far.` : "";
    const reason = s.blocker ? s.blocker.message : chosen ? s.c.reason + extra
      : s.age < 0.6 ? `Most people on ${s.c.name} are outside the ages you want to reach.` : s.format < 1 ? `${s.c.name} works best with ${list([...s.c.bestFormats])} ads, which this campaign does not have.` : `${s.c.name} is a weaker fit for this goal than the platforms picked.`;
    return { platform: s.c.platform, name: s.c.name, chosen, score: Math.round(s.score * 1000) / 1000, weight: chosen ? Math.max(s.score, 1e-6) : 0, reason, blocker: s.blocker };
  });
  const weight = sum(choices.map((c) => c.weight));
  return choices.map((c) => ({ ...c, weight: weight > 0 ? c.weight / weight : 0 }));
}
