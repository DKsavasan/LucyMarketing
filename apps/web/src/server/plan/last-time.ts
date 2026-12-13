import { daysInclusive, formatMoney, formatNumber, type CampaignPlan, type Platform, type PlanWarning } from "@marketone/core";
import { budgetGuide, computePlan, minimumOn, MINIMUM_SHARE, offersFor } from "./compute.ts";
import { pastOf, withoutPast, type Past } from "./past.ts";
import type { PlanDraft, PlanInputs } from "./types.ts";

/*
 * What earlier campaigns change about where the money goes, and the words for it. Everything said here comes from the same numbers the plan is
 * worked out from. Pure, so it can be tested with plain objects.
 */

type Learned = CampaignPlan["learned"][number];
/** A platform whose share moves less than this did not really change. */
const NOTICED = 0.02;

const list = (parts: string[]) => (parts.length < 2 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);
const one = (word: string) => `${/^[aeiou]/i.test(word) ? "an" : "a"} ${word}`;
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** The cheapest and the dearest platform are so far apart that calling them close would sound wrong. */
const apart = (past: Past) => { const paid = past.figures.flatMap((f) => (f.cost === null ? [] : [f.cost])); return paid.length < past.figures.length || Math.max(...paid) > Math.min(...paid) * 1.15; };
const percent = (n: number) => `${Math.round(n * 100)}%`;

/** The platform that clearly did best for this goal joins the plan whenever its minimum fits the day's budget, even if another has to make room. */
export function withBest(draft: PlanDraft, inputs: PlanInputs): PlanDraft {
  const { best, worst } = pastOf(inputs, draft.goal), offer = offersFor(inputs, draft.goal).find((o) => o.platform === best);
  if (!offer || draft.platforms.length === 0 || draft.platforms.some((p) => p.platform === best)) return draft;
  const ready = offer.connection && (!offer.goal.needsPixel || offer.connection.pixelId) && (!offer.goal.needsApp || inputs.hasApp), shows = !draft.chosen.formats || !offer.accepts || draft.chosen.formats.some((f) => offer.accepts!.formats.includes(f));
  const daily = draft.totalBudget / Math.max(1, daysInclusive(draft.startsOn, draft.endsOn));
  if (!ready || !shows || minimumOn(offer, draft.groups.filter((g) => !g.isTest).length) > daily) return draft;
  const room = Math.max(1, budgetGuide(inputs, draft.goal, daily).maxPlatforms) - 1, others = [...draft.platforms].sort((x, y) => Number(x.platform === worst) - Number(y.platform === worst));
  return { ...draft, platforms: [{ platform: offer.platform, reason: null, formats: null, keep: false }, ...others.slice(0, room)] };
}

/**
 * Plans the same campaign twice, with and without the brand's own results, and says what is different about the money. When nothing is, and something
 * did run before, the note says honestly why. `before` is the plan as it was until the best platform took a place in it.
 */
export function moneyFromLastTime(draft: PlanDraft, inputs: PlanInputs, before: PlanDraft = draft): { learned: Learned | null; note: PlanWarning | null } {
  const nothing = { learned: null, note: null };
  if (!inputs.historyFrom || (Object.keys(inputs.history).length === 0 && !inputs.setAside?.length)) return nothing;
  const past = pastOf(inputs, draft.goal), now = computePlan(draft, inputs, { dropUnfunded: true }), usual = computePlan(before, withoutPast(inputs), { dropUnfunded: true });
  const share = (s: typeof now, p: Platform) => s.byPlatform.find((b) => b.platform === p)?.share ?? 0, nameOf = (p: Platform) => inputs.platforms.find((x) => x.platform === p)?.name ?? p;
  const moves = inputs.platforms.map(({ platform: p }) => ({ p, was: share(usual, p), is: share(now, p) })).sort((x, y) => (y.is - y.was) - (x.is - x.was)), up = moves[0], down = moves.at(-1);
  if (!up || !down || up.is - up.was < NOTICED) return { learned: null, note: inputs.historyFrom === "own" ? tooEarly(past, inputs, draft, now.byPlatform.map((b) => b.platform)) : null };

  const money = (n: number) => formatMoney(n, inputs.currency), perDay = now.byPlatform.find((b) => b.platform === up.p)!.dailyBudget, moved = (m: typeof up) => `(${percent(m.is)} instead of ${percent(m.was)})`;
  const less = down.was - down.is < NOTICED ? "" : down.is === 0 ? `, nothing for ${nameOf(down.p)}` : `, less for ${nameOf(down.p)} ${moved(down)}`;
  const gone = moves.filter((m) => m.was > 0 && m.is === 0).map((m) => nameOf(m.p)), change = up.is > 1 - NOTICED ? `All of the budget goes to ${nameOf(up.p)}${gone.length ? ` instead of ${list(gone)}` : ""}` : up.was === 0 ? `${nameOf(up.p)} is in, with ${money(perDay)} of your ${money(draft.totalBudget / now.days)} a day` : `More for ${nameOf(up.p)} ${moved(up)}${less}`;
  return { learned: { change, ...because(past, inputs, draft, up) }, note: null };
}

function because(past: Past, inputs: PlanInputs, draft: PlanDraft, up: { p: Platform; was: number }): Omit<Learned, "change"> {
  const offer = offersFor(inputs, draft.goal).find((o) => o.platform === up.p), daily = draft.totalBudget / Math.max(1, daysInclusive(draft.startsOn, draft.endsOn));
  const steep = !!offer && minimumOn(offer, draft.groups.filter((g) => !g.isTest).length) > daily * MINIMUM_SHARE;
  const word = inputs.goals[draft.goal].singular, made = inputs.historyFrom === "examples", name = inputs.platforms.find((p) => p.platform === up.p)!.name;
  if (!past.sameGoal) return {
    lesson: made ? "The budget follows how the example campaigns did, which had another goal." : "The budget follows how your ads did in campaigns with another goal.",
    evidence: `Compared with published prices, results on ${name} were ${percent((past.index[up.p] ?? 1) - 1)} better than ${made ? "their" : "your"} average.`,
  };
  const lesson = up.was === 0 && up.p === past.best ? `${steep ? "Its minimum would usually rule it out on this budget, but it" : "It"} brought the cheapest ${inputs.goals[draft.goal].plural}${made ? " in the example campaigns" : " last time"}.`
    : made ? `The budget follows what ${one(word)} cost in the example campaigns you added.` : `The budget follows what ${one(word)} cost you before.`;
  return { lesson, evidence: `${made ? `In the examples ${one(word)} cost` : `So far ${one(word)} cost you`} ${figuresIn(past, inputs, draft)}${past.best || past.worst ? "." : ". That is not enough to be sure, so the change is small."}` };
}

/** The note about last time once the budget or the dates are different. The old one was about another split, so it is worked out again for this one. */
export function noteAgain(draft: PlanDraft, inputs: PlanInputs): PlanDraft {
  if (!draft.notes.some((n) => n.code === "too_early")) return draft;
  const { learned, note } = moneyFromLastTime(draft, inputs);
  return { ...draft, learned: learned ? [learned, ...draft.learned] : draft.learned, notes: [...draft.notes.filter((n) => n.code !== "too_early"), ...(note ? [note] : [])] };
}

const ABOUT_MONEY = /^(?:.+ is in(?:,|$)|More for |All of the budget goes to )/;
/**
 * The line about money after somebody changed the plan. With another budget or other dates the numbers in it are old, so it keeps only what changed and
 * why. Once they pick the platforms or the shares themselves it is their own choice, and the line goes.
 */
export function afterEdit(learned: readonly Learned[], by: "amount" | "choice"): Learned[] {
  return learned.flatMap((l) => !ABOUT_MONEY.test(l.change) ? [l] : by === "choice" ? [] : [{
    ...l, change: l.change.replace(/ \(\d+% instead of \d+%\)/g, "").replace(/ is in, with .+ a day$/, " is in"), lesson: l.lesson.replace("Its minimum would usually rule it out on this budget, but it", "It"),
  }]);
}

/** "£14 on TikTok, £44.67 on Snapchat and £82 on Meta, from 17 sales" */
function figuresIn(past: Past, inputs: PlanInputs, draft: PlanDraft): string {
  const goal = inputs.goals[draft.goal], money = (n: number) => formatMoney(n, inputs.currency), paid = past.figures.filter((f) => f.cost !== null), empty = past.figures.filter((f) => f.cost === null);
  return `${list(paid.map((f) => `${money(f.cost!)} on ${f.name}`))}, from ${formatNumber(past.results)} ${past.results === 1 ? goal.singular : goal.plural}${empty.length ? `. ${list(empty.map((f) => `${money(f.spend)} on ${f.name}`))} brought none` : ""}`;
}

function tooEarly(past: Past, inputs: PlanInputs, draft: PlanDraft, running: Platform[]): PlanWarning | null {
  const goal = inputs.goals[draft.goal], say = (message: string): PlanWarning => ({ code: "too_early", message }), spent = past.figures.reduce((s, f) => s + f.spend, 0), [first] = past.figures;
  const some = `${formatNumber(past.results)} ${past.results === 1 ? goal.singular : goal.plural}`, nameOf = (p: Platform) => inputs.platforms.find((x) => x.platform === p)?.name ?? p;
  if (inputs.setAside?.length && past.figures.length < 2) return say(`You switched off what Lucy learned about ${list(inputs.setAside.map(nameOf))}, so those results do not count here and the budget is split the usual way.`);
  if (!first) return say(`Your past campaigns had another goal, so they cannot say yet what ${one(goal.singular)} costs you. This plan starts from published averages.`);
  if (past.results === 0) return say(`Your ads have spent ${formatMoney(spent, inputs.currency)} for this goal and brought no ${goal.plural} yet. That is too little to say which platform suits you, so the budget is split the usual way.`);
  if (past.figures.length === 1) return say(`Your ads have only run on ${first.name} for this goal, at ${formatMoney(spent / past.results, inputs.currency)} for ${one(goal.singular)}. There is no other platform to compare it with yet, so the budget is split the usual way.`);
  // Somebody reading this sees that another platform was cheaper, so it says why the money does not go there
  const only = running.length === 1 ? running[0]! : null;
  if (only && first.platform === only) return say(`The whole budget goes to ${first.name}, which was also the cheapest so far. ${capital(one(goal.singular))} cost you ${figuresIn(past, inputs, draft)}.`);
  if (only) return say(`So far ${one(goal.singular)} cost you ${figuresIn(past, inputs, draft)}. ${past.best === first.platform ? `${first.name} was the cheapest, but it is not in this plan.` : `${first.name} looks cheaper, but ${past.results === 1 ? `one ${goal.singular} is too little` : `${some} are too few`} to be sure, so this plan stays with ${nameOf(only)}.`}`);
  if (past.results < 10) return say(`There ${past.results === 1 ? "has" : "have"} only been ${some} so far. That is too few to say which platform suits you, so the budget is split the usual way.`);
  return say(`So far ${one(goal.singular)} cost you ${figuresIn(past, inputs, draft)}. ${past.best ? "The usual split already fits that, so nothing had to move." : apart(past) ? `${some} are too few to be sure of that difference, so the budget is split the usual way.` : "That is close enough to split the budget the usual way."}`);
}
