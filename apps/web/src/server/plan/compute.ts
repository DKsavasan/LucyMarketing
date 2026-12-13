import { choosePlatforms, daysInclusive, forecast, formatMoney, ownCost, splitBudget, targetMetricFor } from "@marketone/core";
import type { AdFormat, CampaignPlan, Goal, Platform, PlanWarning } from "@marketone/core";
import { applyLimits, categoryBlock, limitNotes } from "./categories.ts";
import { niceAmount } from "./fx.ts";
import { pastOf } from "./past.ts";
import type { LeftOut, PlanDraft, PlanInputs, PlanState, PlatformGoal, PlatformInputs } from "./types.ts";

/*
 * Every number on the plan card. No database and no clock, so the same code runs in the background job, in the actions
 * and in the browser while a slider moves.
 */

const ADS_PER_GROUP: Record<CampaignPlan["size"], number> = { quick_boost: 3, standard: 3, launch: 4, always_on: 4 };
const TEST_SHARE = 0.18;
/** A platform nobody asked for stays out while its minimum alone would take more of the day's budget than this. */
export const MINIMUM_SHARE = 0.5;
/** The platform that clearly did worst gets at most this much of what the largest other one gets. */
const WORST_AGAINST_LARGEST = 0.9;
/** Notes that describe how the plan came about. Everything else is worked out again on each change. */
const KEPT_NOTES = new Set(["rule_based", "assumption", "suggested_budget", "other_currency", "dates_changed", "whole_platform", "too_early"]);

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const share4 = (n: number) => Math.round(n * 10_000) / 10_000;
const unique = <T>(items: readonly T[]) => [...new Set(items)];

type Offer = PlatformInputs & { goal: PlatformGoal };
export const offersFor = (inputs: PlanInputs, goal: Goal): Offer[] => inputs.platforms.flatMap((p) => { const g = p.goals[goal]; return g ? [{ ...p, goal: g }] : []; });

/** What this brand itself paid. Example campaigns are made up: they may shift the split, which then says so, but never set a cost, a forecast or a target. */
const paidOn = (inputs: PlanInputs, goal: Goal) => (inputs.historyFrom === "examples" ? undefined : inputs.history[goal]) ?? {};
/** What one result tends to cost on a platform: the published figure, moved towards the brand's own as its results come in. */
export const costOn = (inputs: PlanInputs, goal: Goal, platform: Platform): number | null => ownCost(paidOn(inputs, goal)[platform], inputs.costs[goal]?.[platform]?.mid ?? null).cost;
/** Cost per result over several platforms, weighted by what is spent on each. */
export function blendedCost(inputs: PlanInputs, goal: Goal, spend: readonly { platform: Platform; amount: number }[]): number | null {
  const known = spend.flatMap((s) => { const cost = costOn(inputs, goal, s.platform); return cost && s.amount > 0 ? [{ amount: s.amount, cost }] : []; });
  const results = sum(known.map((k) => k.amount / k.cost));
  return results > 0 ? sum(known.map((k) => k.amount)) / results : null;
}

export function sizeOf(i: { platforms: number; groups: number; days: number }): CampaignPlan["size"] {
  if (i.days > 92) return "always_on";
  if (i.platforms >= 4 || i.groups >= 3) return "launch";
  return i.platforms === 1 && i.groups === 1 && i.days <= 14 ? "quick_boost" : "standard";
}

/** Least a day this platform needs to run that many audiences. */
export const minimumOn = (o: Pick<Offer, "goal">, groups: number): number => Math.max((o.goal.minPerGroup ?? 0) * Math.max(1, groups), o.goal.minPerCampaign ?? 0);

/* ---------- What a budget can support ---------- */

export interface BudgetGuide { maxGroups: number; maxPlatforms: number }
/**
 * Weekly budget divided by what a week of learning costs gives the number of audiences. Platforms are counted while the
 * money covers each one's minimum, or one result a week where there is no minimum. The one that clearly did best before comes first,
 * and there are never more audiences than its minimum allows.
 */
export function budgetGuide(inputs: PlanInputs, goal: Goal, dailyBudget: number): BudgetGuide {
  const offers = offersFor(inputs, goal), { best, index } = pastOf(inputs, goal), fit = (o: Offer) => o.goal.weight * (index[o.platform] ?? 1);
  const connected = offers.filter((o) => o.connection);
  const usable = (connected.length ? connected : offers).sort((a, b) => Number(b.platform === best) - Number(a.platform === best) || fit(b) - fit(a));
  const byReach = targetMetricFor(goal) === "cpm_reach";
  const cost = blendedCost(inputs, goal, usable.map((o) => ({ platform: o.platform, amount: o.goal.weight })));
  const least = sum(usable.slice(0, 2).map((o) => o.goal.minPerGroup ?? 0));
  const top = usable.find((o) => o.platform === best && minimumOn(o, 1) <= dailyBudget + 1e-9)?.goal.minPerGroup;
  const maxGroups = Math.min(top ? Math.max(1, Math.floor(dailyBudget / top)) : 3, byReach || !cost
    ? clamp(Math.floor(dailyBudget / Math.max(1, least * 2)), 1, 3)
    : clamp(Math.ceil((dailyBudget * 7) / (inputs.learningResultsPerWeek * cost)), 1, 3));
  let left = dailyBudget, count = 0;
  for (const o of usable) {
    const least = minimumOn(o, maxGroups), need = Math.max(least, byReach ? 0 : (costOn(inputs, goal, o.platform) ?? cost ?? 0) / 7);
    if (need > left + 1e-9 || (count > 0 && least > dailyBudget * MINIMUM_SHARE)) continue;
    left -= need; count++;
  }
  return { maxGroups, maxPlatforms: clamp(maxGroups > 1 ? count : Math.min(count, 3), 1, 5) };
}

/** A budget to start from when the person has not named one: their monthly figure, or enough for a few results a week. */
export function suggestTotal(inputs: PlanInputs, goal: Goal, days: number): number {
  const month = inputs.monthlyBudget;
  if (month) return niceAmount(((month.max ? (month.min + month.max) / 2 : month.min) / 30) * days);
  const offers = offersFor(inputs, goal).sort((a, b) => Number(!!b.connection) - Number(!!a.connection) || b.goal.weight - a.goal.weight).slice(0, 2);
  const minimums = sum(offers.map((o) => Math.max(o.goal.minPerGroup ?? 0, o.goal.minPerCampaign ?? 0)));
  const cost = targetMetricFor(goal) === "cpm_reach" ? 0 : blendedCost(inputs, goal, offers.map((o) => ({ platform: o.platform, amount: 1 }))) ?? 0;
  return niceAmount(Math.max(minimums * 1.5, (cost * 5) / 7, 1) * days);
}

/** How long a small budget can run without falling below the cheapest platform's minimum. Never shorter than three days. */
export function daysFor(inputs: PlanInputs, goal: Goal, total: number, usual = 30): number {
  const minimums = offersFor(inputs, goal).filter((o) => o.connection || !inputs.platforms.some((p) => p.connection)).map((o) => Math.max(o.goal.minPerGroup ?? 0, o.goal.minPerCampaign ?? 0));
  const cheapest = minimums.length ? Math.min(...minimums) : 0;
  return cheapest > 0 ? clamp(Math.floor(total / cheapest), 3, usual) : usual;
}

/* ---------- Choosing platforms ---------- */

function pickPlatforms(draft: PlanDraft, inputs: PlanInputs, without: Platform | null) {
  const all = offersFor(inputs, draft.goal), asked = draft.chosen.formats, past = pastOf(inputs, draft.goal);
  const countries = unique(draft.groups.flatMap((g) => g.targeting.countries));
  const barred = all.flatMap((o): Omit<LeftOut, "waiting">[] => {
    const category = categoryBlock(inputs.specialCategories, o.platform, o.name, countries);
    if (category) return [{ platform: o.platform, name: o.name, code: "not_allowed", reason: category }];
    if (asked?.length && o.accepts && !asked.some((f) => o.accepts?.formats.includes(f))) return [{ platform: o.platform, name: o.name, code: "wrong_format", reason: o.accepts.message }];
    if (o.platform === without) return [{ platform: o.platform, name: o.name, code: "budget", reason: `${o.name} cost the most for each ${inputs.goals[draft.goal].singular} ${inputs.historyFrom === "examples" ? "in the example campaigns" : "so far"}, and its minimum would give it the largest share of this budget.` }];
    return [];
  });
  const daily = draft.totalBudget / Math.max(1, daysInclusive(draft.startsOn, draft.endsOn)), groups = draft.groups.filter((g) => !g.isTest).length;
  const own = new Map(draft.platforms.map((p) => [p.platform, p]));
  const able = all.filter((o) => !barred.some((b) => b.platform === o.platform));
  // The platform that clearly did best is worth its minimum whenever the day's budget covers it
  const proven = (o: Offer) => o.platform === past.best && minimumOn(o, groups) <= daily + 1e-9;
  const dear = (o: Offer) => { const p = own.get(o.platform); return minimumOn(o, groups) > daily * MINIMUM_SHARE && !proven(o) && (!p?.keep || p.waiting === true); };
  const fits = able.filter((o) => !dear(o)), linked = able.some((o) => o.connection);
  // Something always runs, so the last platform standing is never too dear. One that cannot run on this money at all gives way to one that can, unless the person chose it
  const stuck = own.size > 0 && ![...own.values()].some((p) => p.keep) && !able.some((o) => own.has(o.platform) && minimumOn(o, groups) <= daily + 1e-9);
  const offers = fits.some((o) => own.size === 0 || own.has(o.platform) || (stuck && (o.connection || !linked))) ? fits : able;
  for (const o of able) if (!offers.includes(o)) barred.push({ platform: o.platform, name: o.name, code: "budget", reason: `${o.name} needs at least ${formatMoney(minimumOn(o, groups), inputs.currency)} a day, which would take more than half of your ${formatMoney(daily, inputs.currency)} a day.` });
  const wanted = draft.platforms.map((p) => p.platform).filter((p) => offers.some((o) => o.platform === p));
  const kept = new Set(draft.platforms.filter((p) => p.keep).map((p) => p.platform));
  const candidate = (o: Offer, open: boolean) => ({
    platform: o.platform, name: o.name, baseWeight: o.goal.weight, bestFormats: o.goal.formats, reason: o.goal.reason, historyIndex: past.index[o.platform] ?? null,
    needsPixel: o.goal.needsPixel && !open, needsApp: o.goal.needsApp && !open,
    connection: open ? { status: "connected", pixelId: null } : o.connection && { ...o.connection, pixelStatus: o.goal.pixelMayBeSilent && o.connection.pixelStatus === "silent" ? "active" : o.connection.pixelStatus },
  });
  const base = { audiences: draft.groups.map((g) => g.targeting), formats: draft.chosen.formats ?? [], hasApp: inputs.hasApp, historyFrom: inputs.historyFrom ?? undefined };
  // As things stand today, with nothing asked for: says what is blocked and what is a weak fit
  const asIs = choosePlatforms({ ...base, candidates: offers.map((o) => candidate(o, false)) });
  const requested = wanted.length ? wanted : undefined;
  let chosen = choosePlatforms({ ...base, requested, candidates: offers.map((o) => candidate(o, kept.has(o.platform))) }).filter((c) => c.chosen);
  // Nothing can run yet. Plan as if it could, so the person has something to look at, and say what is missing
  if (chosen.length === 0 && requested) chosen = choosePlatforms({ ...base, max: 2, candidates: offers.map((o) => candidate(o, false)) }).filter((c) => c.chosen);
  if (chosen.length === 0) chosen = choosePlatforms({ ...base, requested, max: requested ? undefined : 2, candidates: offers.map((o) => candidate(o, true)) }).filter((c) => c.chosen);
  return { offers, chosen, asIs, barred, countries, past, proven };
}

/** Whatever its usual weight, the platform that clearly did worst never gets the largest share by itself. */
function heldBack(weights: Map<Platform, number>, worst: Platform | null): Map<Platform, number> {
  const others = Math.max(0, ...[...weights].filter(([p]) => p !== worst).map(([, w]) => w));
  return worst && others > 0 && (weights.get(worst) ?? 0) > others * WORST_AGAINST_LARGEST ? new Map(weights).set(worst, others * WORST_AGAINST_LARGEST) : weights;
}

/** Fills in shares that were not set by hand with what is left, in the usual proportions. */
function sharesFor<K extends string>(ids: readonly K[], usual: (id: K) => number, given: Partial<Record<K, number>>): Map<K, number> {
  const fixed = ids.filter((id) => given[id] !== undefined), open = ids.filter((id) => given[id] === undefined);
  if (fixed.length === 0) return new Map(ids.map((id) => [id, usual(id)]));
  const taken = sum(fixed.map((id) => clamp(given[id] ?? 0, 0, 1)));
  const room = Math.max(1 - taken, open.length * 0.05), rest = sum(open.map(usual)) || 1;
  return new Map(ids.map((id) => [id, given[id] !== undefined ? Math.max(0.001, clamp(given[id] ?? 0, 0, 1)) : (room * usual(id)) / rest]));
}

function formatsOn({ goal, accepts }: Offer, asked: AdFormat[] | null, own: AdFormat[] | null): AdFormat[] {
  if (asked?.length) { const best = goal.formats.filter((f) => asked.includes(f)); return best.length ? best : asked.filter((f) => !accepts || accepts.formats.includes(f)); }
  const both = (own ?? []).filter((f) => goal.formats.includes(f));
  return both.length ? both : goal.formats.slice(0, 2);
}

/* ---------- What to expect ---------- */

/** What this money is likely to bring and what counts as going well. `typical` is what one result usually costs on these platforms, and `price` what the thing on sale costs. */
export function outlook(inputs: PlanInputs, i: { goal: Goal; spend: { platform: Platform; name: string; amount: number }[]; totalBudget: number; productId: string | null; /** Set by hand. */ targetCost: number | null }) {
  const goal = inputs.goals[i.goal], byReach = targetMetricFor(i.goal) === "cpm_reach", money = (n: number) => formatMoney(n, inputs.currency);
  // Reach is priced per 1,000 people, so results are counted in thousands here and turned back into people below
  const each = byReach ? 1000 : 1;
  const expected = forecast({
    spend: i.spend, currency: inputs.currency, words: { singular: goal.singular, plural: goal.plural }, historyFrom: inputs.historyFrom ?? undefined,
    benchmarks: Object.entries(inputs.costs[i.goal] ?? {}).map(([platform, c]) => ({ platform: platform as Platform, ...c })),
    history: Object.entries(paidOn(inputs, i.goal)).map(([platform, h]) => ({ platform: platform as Platform, ...h })),
  });
  const expect: CampaignPlan["expect"] = expected
    ? { ...expected, resultsLow: expected.resultsLow * each, resultsHigh: expected.resultsHigh * each }
    : { resultsLow: 0, resultsHigh: 0, costPerResultLow: 0, costPerResultHigh: 0, basis: "benchmarks", note: "There are no figures to base an estimate on yet. You will see real numbers here after the first campaign." };

  const typical = blendedCost(inputs, i.goal, i.spend);
  // Paying more for a sale than it brings in is not going well, however usual that cost is
  const price = i.goal === "sales" ? (inputs.prices?.[i.productId ?? ""] ?? null) : null, usual = typical ? niceAmount(typical) : Math.max(0.01, niceAmount(i.totalBudget / 10));
  const target = i.targetCost ?? (price ? Math.min(usual, price) : usual);
  const successTarget: CampaignPlan["successTarget"] = { metric: targetMetricFor(i.goal), value: target, label: byReach ? `1,000 ${goal.plural} for under ${money(target)}` : `${goal.plural} under ${money(target)} each` };
  return { expect, successTarget, typical, price };
}

/* ---------- The plan ---------- */

/**
 * Turns decisions into a full plan. With `dropUnfunded`, audiences the budget cannot cover leave the plan; otherwise they stay in it
 * with a share of zero, so raising the budget brings them back.
 */
export function computePlan(draft: PlanDraft, inputs: PlanInputs, o: { dropUnfunded?: boolean; /** Stays out of this plan. */ without?: Platform } = {}): PlanState {
  const goal = inputs.goals[draft.goal], currency = inputs.currency;
  const money = (n: number) => formatMoney(n, currency);
  const { offers, chosen, asIs, barred, countries, past, proven } = pickPlatforms(draft, inputs, o.without ?? null);
  const offerOf = (p: Platform) => offers.find((x) => x.platform === p) as Offer;

  const usualWeight = heldBack(new Map(chosen.map((c) => [c.platform, c.weight])), past.worst);
  const weight = sharesFor(chosen.map((c) => c.platform), (p) => usualWeight.get(p) ?? 0, draft.chosen.platformShares);
  const tests = draft.groups.filter((g) => g.isTest), main = draft.groups.filter((g) => !g.isTest);
  const testAsked = tests.some((g) => draft.chosen.groupShares[g.id] !== undefined) ? clamp(sum(tests.map((g) => draft.chosen.groupShares[g.id] ?? 0)), 0.05, 0.5) : null;
  const testShare = tests.length && main.length ? testAsked ?? TEST_SHARE : 0;
  const groupShare = sharesFor(draft.groups.map((g) => g.id), (id) => (tests.some((g) => g.id === id) ? testShare / tests.length : (1 - testShare) / Math.max(1, main.length)), draft.chosen.groupShares);

  const planned = chosen.map((c) => ({ platform: c.platform, amount: weight.get(c.platform) ?? 0 }));
  const usualCost = blendedCost(inputs, draft.goal, planned);
  const byReach = targetMetricFor(draft.goal) === "cpm_reach";
  const split = splitBudget({
    total: draft.totalBudget, currency, start: draft.startsOn, end: draft.endsOn,
    groups: draft.groups.map((g) => ({ id: g.id, name: g.name, isTest: g.isTest, share: groupShare.get(g.id) ?? 0 })),
    platforms: chosen.map((c) => ({ platform: c.platform, name: c.name, weight: weight.get(c.platform) ?? 0, minPerGroup: offerOf(c.platform).goal.minPerGroup, minPerCampaign: offerOf(c.platform).goal.minPerCampaign, keep: proven(offerOf(c.platform)) })),
    ...(testAsked !== null ? { testShare: { min: testAsked, max: testAsked } } : {}),
    learning: usualCost && !byReach ? { costPerResult: usualCost, resultsPerWeek: inputs.learningResultsPerWeek } : null,
  });

  // A minimum can still push the worst one to the top. It goes then, unless somebody accepted it or set the shares by hand
  const rank = [...split.byPlatform].sort((a, b) => b.share - a.share), mine = draft.platforms.find((p) => p.platform === past.worst);
  if (rank.length > 1 && rank[0]!.platform === past.worst && Object.keys(draft.chosen.platformShares).length === 0 && (!mine?.keep || mine.waiting)) return computePlan(draft, inputs, { ...o, without: past.worst });

  const groups = o.dropUnfunded && split.byGroup.length ? draft.groups.filter((g) => split.byGroup.some((b) => b.groupId === g.id)) : draft.groups;
  const running = split.byPlatform.map((b) => b.platform);
  const own = new Map(draft.platforms.map((p) => [p.platform, p]));
  const platforms = split.byPlatform.map((b) => {
    const offer = offerOf(b.platform), mine = own.get(b.platform);
    return { platform: b.platform, reason: mine?.reason ?? chosen.find((c) => c.platform === b.platform)?.reason ?? offer.goal.reason, dailyBudget: b.dailyBudget, objective: offer.goal.objective, formats: formatsOn(offer, draft.chosen.formats, mine?.formats ?? null) };
  });
  const formats = draft.chosen.formats?.length ? draft.chosen.formats : unique(platforms.flatMap((p) => p.formats));
  const size = sizeOf({ platforms: Math.max(1, running.length), groups: groups.length, days: split.days });

  const spend = split.byPlatform.map((b) => ({ platform: b.platform, name: offerOf(b.platform).name, amount: b.total }));
  const { expect, successTarget, typical, price } = outlook(inputs, { goal: draft.goal, spend, totalBudget: draft.totalBudget, productId: draft.promoted.productId ?? null, targetCost: draft.chosen.targetCost });

  const leftOut = [...offers.filter((x) => !running.includes(x.platform)).map((x): Omit<LeftOut, "waiting"> => {
    const dropped = split.dropped.find((d) => d.kind === "platform" && d.id === x.platform);
    const now = asIs.find((c) => c.platform === x.platform);
    if (dropped) return { platform: x.platform, name: x.name, code: "budget", reason: dropped.reason };
    if (now?.blocker) return { platform: x.platform, name: x.name, code: now.blocker.code, reason: now.blocker.message };
    if (now && !now.chosen) return { platform: x.platform, name: x.name, code: "weak_fit", reason: now.reason };
    return { platform: x.platform, name: x.name, code: "not_picked", reason: `Not picked for this campaign. ${x.goal.reason}` };
  }), ...barred].map((l): LeftOut => ({ ...l, waiting: l.code === "budget" && (own.size === 0 || own.has(l.platform)) }));

  const perMonth = (draft.totalBudget / split.days) * 30, ceiling = inputs.monthlyBudget?.max ?? null;
  // With one audience on as few platforms as this money is good for, there is nothing left to merge, so only say what to expect
  const tight = split.allocations.length === 1 || (split.byGroup.length === 1 && running.length <= budgetGuide(inputs, draft.goal, split.dailyTotal).maxPlatforms);
  const dear = price !== null && typical !== null && typical > price && draft.chosen.targetCost === null;
  const notes: PlanWarning[] = split.warnings.map((w) => w.code === "slow_learning" && usualCost && tight
    ? { ...w, message: `At about ${money(usualCost)} per ${goal.singular}, this brings around ${Math.max(1, Math.round((split.dailyTotal * 7) / usualCost))} a week. Platforms learn best from about ${inputs.learningResultsPerWeek}, so give it time before you judge it.` } : w);
  if (dear) notes.push({ code: "above_price", message: `This sells for ${money(price)}, and winning one sale often costs about ${money(typical >= 10 ? Math.round(typical) : typical)} in ads. That only pays if people come back and buy more.` });
  if (!inputs.platforms.some((p) => p.connection)) notes.push({ code: "no_connections", message: "You have no ad accounts connected yet. You can make the ads now and connect before you publish." });
  else for (const p of running) {
    const blocker = asIs.find((c) => c.platform === p)?.blocker;
    if (blocker) notes.push({ code: blocker.code, platform: p, message: blocker.code === "not_connected" ? `${offerOf(p).name} is not connected yet. Connect it before you publish.` : blocker.message });
  }
  if (inputs.platforms.some((p) => p.connection) === false && offers.some((x) => running.includes(x.platform) && x.goal.needsApp) && !inputs.hasApp) notes.push({ code: "needs_app", message: "This goal needs an app. Add your app's store link before you publish." });
  for (const x of offers) if (running.includes(x.platform) && x.minimumUnchecked) notes.push({ code: "minimum_unchecked", platform: x.platform, message: `We have no exchange rate for ${currency}, so we could not check the least ${x.name} accepts per day.` });
  for (const p of platforms) if (draft.chosen.formats?.length && !p.formats.some((f) => offerOf(p.platform).goal.formats.includes(f))) notes.push({ code: "format_fit", platform: p.platform, message: `${offerOf(p.platform).name} works best with ${words(offerOf(p.platform).goal.formats)}.` });
  const nowhere = groups.filter((g) => !g.targeting.countries.length);
  if (nowhere.length) notes.push({ code: "no_country", message: `${nowhere.length === groups.length ? "No country is set for these ads yet" : `No country is set for ${listed(nowhere.map((g) => g.name))} yet`}, and nobody sees an ad without one. Where are the people you want to reach?` });
  if (!draft.landingUrl && platforms.some((p) => !offerOf(p.platform).goal.needsApp)) notes.push({ code: "no_landing_page", message: "Add the page people should land on before you publish." });
  if (ceiling && draft.totalBudget > ceiling && perMonth > ceiling * 1.05) notes.push({ code: "above_monthly", message: `This works out at about ${money(perMonth)} a month. You told us you usually spend up to ${money(ceiling)}.` });
  notes.push(...limitNotes(inputs.specialCategories, platforms.map((p) => ({ platform: p.platform, name: offerOf(p.platform).name })), countries));
  // A small budget in one or two places learns more than the same money spread thin, so say that this was a choice
  const open = [...offers.map((x) => x.platform), ...barred.filter((b) => b.code === "budget").map((b) => b.platform)], linked = open.filter((p) => inputs.platforms.find((x) => x.platform === p)?.connection), could = linked.length ? linked.length : open.length;
  if (running.length > 0 && running.length < could && budgetGuide(inputs, draft.goal, split.dailyTotal).maxPlatforms < could) notes.push({
    code: "small_budget", message: `${money(perMonth / 30 >= 10 ? Math.round(perMonth / 30) : perMonth / 30)} a day is too little to split over ${could === 2 ? "both platforms" : `all ${NUMBERS[could] ?? could} platforms`}, so it all goes to ${listed(split.byPlatform.map((b) => offerOf(b.platform).name))}. Enough money in one place learns faster than a little in many.`,
  });
  // Someone had this platform in the plan, so say why it is gone
  for (const b of barred) if (own.has(b.platform) && !own.get(b.platform)?.waiting) notes.push({ code: "platform_dropped", platform: b.platform, message: b.reason });
  const warnings = [...draft.notes.filter((n) => KEPT_NOTES.has(n.code) && (!n.platform || running.includes(n.platform))), ...notes].filter((n, i, all) => all.findIndex((m) => m.code === n.code && m.message === n.message) === i);

  return {
    plan: {
      name: draft.name, goal: draft.goal, promoted: draft.promoted, landingUrl: draft.landingUrl,
      groups: groups.map(({ id, ...g }) => ({ ...g, targeting: applyLimits(g.targeting, inputs.specialCategories, running), budgetShare: share4(split.byGroup.find((b) => b.groupId === id)?.share ?? 0) })),
      platforms, totalBudget: draft.totalBudget, currency, startsOn: draft.startsOn, endsOn: draft.endsOn,
      adsPerGroup: draft.chosen.adsPerGroup ?? ADS_PER_GROUP[size], formats: formats.length ? formats : ["image"], size, successTarget, expect, warnings, learned: draft.learned,
    },
    groupIds: groups.map((g) => g.id), split: split.allocations, byPlatform: split.byPlatform, leftOut, chosen: draft.chosen,
    days: split.days, dailyTotal: split.dailyTotal, totalForEverything: split.totalForEverything,
  };
}

const FORMAT_WORDS: Record<AdFormat, string> = { image: "single images", carousel: "carousels", video: "video", text: "text posts" };
const NUMBERS = ["none", "one", "two", "three", "four", "five"];
const listed = (names: string[]) => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
const words = (formats: AdFormat[]) => { const w = formats.map((f) => FORMAT_WORDS[f]); return w.length < 2 ? (w[0] ?? "") : `${w.slice(0, -1).join(", ")} or ${w.at(-1)}`; };

/** Back from a plan to the decisions behind it, so it can be changed and worked out again. */
export function toDraft(state: PlanState): PlanDraft {
  const { plan } = state;
  const fundedBefore = state.leftOut.filter((l) => l.waiting).map((l) => ({ platform: l.platform, reason: null, formats: null, keep: true, waiting: true }));
  return {
    name: plan.name, goal: plan.goal, promoted: plan.promoted, landingUrl: plan.landingUrl ?? null,
    groups: plan.groups.map(({ budgetShare: _share, ...g }, i) => ({ ...g, id: state.groupIds[i] as string })),
    platforms: [...plan.platforms.map((p) => ({ platform: p.platform, reason: p.reason, formats: p.formats, keep: true })), ...fundedBefore],
    totalBudget: plan.totalBudget, startsOn: plan.startsOn, endsOn: plan.endsOn, learned: plan.learned, chosen: state.chosen,
    current: { platforms: Object.fromEntries(state.byPlatform.map((b) => [b.platform, b.share])), groups: Object.fromEntries(plan.groups.map((g, i) => [state.groupIds[i] as string, g.budgetShare])) },
    notes: plan.warnings.filter((w) => KEPT_NOTES.has(w.code)),
  };
}

/** Why a plan has nowhere to run, in words for the user. Null when it has at least one platform and one audience. */
export const nowhereToRun = (state: PlanState): string | null =>
  state.plan.platforms.length && state.plan.groups.length ? null : `${state.leftOut[0]?.reason ?? "None of your platforms can run this."} Change the goal, the kind of ads or the places you want to reach.`;

export const daysOf = (plan: Pick<CampaignPlan, "startsOn" | "endsOn">): number => Math.max(1, daysInclusive(plan.startsOn, plan.endsOn));
