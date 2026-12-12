import "server-only";
import {
  addDays, AudienceTargeting, BuyerBrief, CampaignPlanDraft, daysInclusive, formatMoney, Goal, toPlanGroups, unknownNumbers,
  type CampaignPlan, type Platform, type PlanWarning, type SavedPersona,
} from "@marketone/core";
import type { Row } from "@marketone/core/db";
import type { LlmClient } from "@marketone/integrations";
import type { BrandContext } from "@/server/brand/context.ts";
import { answersOf } from "@/server/brand/context.ts";
import { budgetGuide, costOn, daysFor, offersFor, suggestTotal } from "./compute.ts";
import { isDate } from "./dates.ts";
import { niceAmount } from "./fx.ts";
import { groupIdFor } from "./save.ts";
import { namesPart, partlyNamed, platformsNamed, readSentence, totalFor, type Typed } from "./sentence.ts";
import { nothingChosen, type PlanDraft, type PlanGroup, type PlanInputs } from "./types.ts";

/** What the planner works from. Everything is read before this, so it can be tested with plain objects. */
export interface DraftInput {
  campaign: Pick<Row<"campaigns">, "id" | "goal" | "request_text" | "total_budget" | "product_id" | "workspace_id">;
  asked: { goal: boolean; budget: boolean };
  brand: Pick<BrandContext, "text" | "brand" | "card" | "products">;
  personas: SavedPersona[]; inputs: PlanInputs;
  recall: { text: string };
}

const USUAL_DAYS = 30;
/** "No end date" still needs a day to stop, so nobody pays for a campaign they forgot. */
const ALWAYS_ON_DAYS = 93;
/** A model that takes longer than this is treated as down, so nobody waits in front of an empty card. */
const MODEL_WAIT_MS = 45_000;

const asText = (v: string | null | undefined, max: number) => (v ?? "").replace(/\s*—\s*/g, ", ").replace(/\s+/g, " ").trim().slice(0, max);
const none = (s: string) => s.trim() || "None.";
const note = (code: string, message: string): PlanWarning => ({ code, message });

export const toSavedPersona = (p: Row<"personas">): SavedPersona | null => {
  const brief = BuyerBrief.safeParse(p.brief).data, targeting = AudienceTargeting.safeParse(p.targeting).data;
  return brief && targeting ? { id: p.id, name: p.name, description: p.description, brief, targeting } : null;
};

/* ---------- What the model reads ---------- */

const when = (i: PlanInputs) => `${i.today} (${new Date(`${i.today}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })})`;

/** Limits for a few budgets, because the sentence may name one the app has not read. */
function guideText(i: DraftInput, goal: Goal, total: number, days: number, given: boolean): string {
  const { inputs } = i, daily = total / days, money = (n: number) => formatMoney(n, inputs.currency, { compact: n >= 10_000 });
  const line = (perDay: number) => { const g = budgetGuide(inputs, goal, perDay); return `at most ${g.maxGroups} ${g.maxGroups === 1 ? "group" : "groups"} and ${g.maxPlatforms} ${g.maxPlatforms === 1 ? "platform" : "platforms"}`; };
  const steps = [0.3, 1, 3, 10].map((f) => niceAmount(daily * f)).filter((v, k, all) => v > 0 && all.indexOf(v) === k);
  return [
    `${given ? "The user's budget" : "No budget was given, so the app will suggest"}: about ${money(total)} over ${days} days, ${money(daily)} a day: ${line(daily)}.`,
    "If the sentence names another budget, go by this:", ...steps.map((s) => `- about ${money(s)} a day: ${line(s)}`),
    "Leave out a platform whose minimum would take more than half of the day's budget, unless the user names it.",
    "Sizes: quick_boost for one group on one platform for up to two weeks, standard for two or three platforms, launch for four or more platforms or three groups, always_on only when asked to keep it running.",
  ].join("\n");
}

export function planVars(i: DraftInput, provisional: Goal, total: number, days: number): Record<string, string> {
  const { inputs } = i, goals = i.asked.goal ? [provisional] : Goal.options;
  const money = (n: number) => formatMoney(n, inputs.currency);
  const any = inputs.platforms.some((p) => p.connection);
  const platforms = inputs.platforms.map((p) => {
    const c = p.connection;
    const state = !c ? (any ? "not connected, so pick it only if the user names it" : "not connected yet, like all the others, so choose freely") : c.status === "expiring" ? "connected" : c.status !== "connected" ? "connected before, needs signing in again" : c.pixelId ? "connected, with a website pixel" : "connected, without a website pixel";
    const uses = goals.flatMap((g) => { const o = p.goals[g]; return o ? [`  - ${g}: ${o.reason} Best formats: ${o.formats.join(", ")}.${c && o.needsPixel && !c.pixelId ? " Needs a pixel first." : ""}${o.needsApp ? " Needs an app." : ""}`] : []; });
    const least = Math.max(0, ...goals.map((g) => p.goals[g]?.minPerGroup ?? 0));
    return `- ${p.platform} (${p.name}): ${p.character}\n  State: ${state}.${least > 0 ? ` Needs at least ${money(least)} a day for each group.` : ""}${p.historyIndex !== null ? ` This brand's own results here are ${Math.round(Math.abs(p.historyIndex - 1) * 100)}% ${p.historyIndex >= 1 ? "better" : "worse"} than its average.` : ""}\n${uses.join("\n")}`;
  });
  const costs = goals.flatMap((g) => {
    const on = offersFor(inputs, g).flatMap((o) => { const c = inputs.costs[g]?.[o.platform], own = costOn(inputs, g, o.platform); return c ? [`${o.name} ${money(c.low)} to ${money(c.high)}${own && own !== c.mid ? ` (this brand paid ${money(own)})` : ""}`] : []; });
    return on.length ? [`- ${g}, ${inputs.goals[g].costLabel.toLowerCase()}: ${on.join("; ")}`] : [];
  });
  return {
    brandContext: i.brand.text,
    personas: none(i.personas.map((p) => `- [${p.id}] ${p.name}: ${p.description} Situation: ${p.brief.situation} Wants: ${p.brief.desiredResult}${p.targeting.interests.length ? ` Interests: ${p.targeting.interests.slice(0, 6).join(", ")}.` : ""}${p.targeting.communities.length ? ` Communities: ${p.targeting.communities.slice(0, 6).join(", ")}.` : ""}`).join("\n")),
    platforms: platforms.join("\n"), benchmarks: none(costs.join("\n")), recall: none(i.recall.text), budgetGuide: guideText(i, provisional, total, days, i.asked.budget),
    today: when(inputs), goalChip: i.asked.goal ? provisional : "none", sentence: i.campaign.request_text?.trim() || "Make a campaign for what we should advertise now.",
  };
}

/* ---------- Money and dates, always by code ---------- */

interface Frame { startsOn: string; endsOn: string; total: number; notes: PlanWarning[] }
function frame(i: DraftInput, goal: Goal, o: { startsOn?: string | null; endsOn?: string | null; days?: number | null; budget: Typed["budget"]; alwaysOn?: boolean }): Frame {
  const { inputs } = i, { today } = inputs, notes: PlanWarning[] = [];
  const valid = (d: string | null | undefined) => (d && isDate(d) ? d : null);
  const start = valid(o.startsOn), end = valid(o.endsOn);
  const startsOn = start && start > today ? start : today;
  let endsOn = end && end >= startsOn ? end : null;
  if (end && end < startsOn) notes.push(note("dates_changed", "The dates you gave are already past, so the plan starts today."));
  const given = i.asked.budget && i.campaign.total_budget ? { amount: Number(i.campaign.total_budget), per: "total" as const } : o.budget;
  if (!endsOn) {
    const usual = o.days ?? (o.alwaysOn ? ALWAYS_ON_DAYS : USUAL_DAYS);
    const days = given?.per === "total" && !o.alwaysOn && !o.days ? daysFor(inputs, goal, given.amount, usual) : usual;
    endsOn = addDays(startsOn, days - 1);
    if (o.alwaysOn && !o.days) notes.push(note("assumption", "It runs for three months. You can extend it whenever you like."));
  }
  const days = daysInclusive(startsOn, endsOn);
  const total = given ? totalFor(given.amount, given.per, days) : suggestTotal(inputs, goal, days);
  if (!given) notes.push(note("suggested_budget", inputs.monthlyBudget ? "You did not name a budget, so this follows the monthly amount you told us." : "You did not name a budget, so this is a starting point. Change it to what suits you."));
  return { startsOn, endsOn, total: Math.max(total, 0.01), notes };
}

const sameSite = (url: string, site: string) => { try { return new URL(url).hostname.replace(/^www\./, "") === new URL(site).hostname.replace(/^www\./, ""); } catch { return false; } };
function landingPage(i: DraftInput, wanted: string | null | undefined, productId: string | null): string | null {
  const product = i.brand.products.find((p) => p.id === productId), known = [i.brand.brand.url, ...i.brand.card.keyPages.map((p) => p.url), ...i.brand.products.map((p) => p.url)];
  if (wanted && (known.includes(wanted) || (i.brand.brand.url && sameSite(wanted, i.brand.brand.url) && i.brand.text.includes(wanted)))) return wanted;
  return product?.url ?? i.brand.brand.url ?? null;
}
const withIds = (i: DraftInput, groups: Omit<PlanGroup, "id">[]): PlanGroup[] => groups.map((g) => ({ ...g, id: groupIdFor(i.campaign.id, g) }));

/** Asking for Instagram buys Facebook too, so say it before anyone pays for it. */
const wholePlatform = (i: DraftInput): PlanWarning[] => partlyNamed(i.campaign.request_text ?? "").flatMap(({ platform, asked, also }) => {
  const name = i.inputs.platforms.find((p) => p.platform === platform)?.name;
  return name ? [{ code: "whole_platform", platform, message: `${name} will show these ads on ${also.join(" and ")} as well as ${asked.join(" and ")}. You cannot pick only one here yet.` }] : [];
});

/* ---------- With the model ---------- */

export function fromModel(i: DraftInput, d: CampaignPlanDraft, provisional: Goal): PlanDraft {
  const sentence = i.campaign.request_text ?? "", said = d.fromTheSentence, typed = readSentence(sentence, i.inputs.today);
  const goal = i.asked.goal ? provisional : d.goal;
  // The page already told them which amount it read, so the model only fills in what the rules could not find
  const budget = typed.budget ?? (said.budgetAmount && said.budgetAmount > 0 && said.budgetPeriod && unknownNumbers(sentence, String(said.budgetAmount)).length === 0 ? { amount: said.budgetAmount, per: said.budgetPeriod } : null);
  const f = frame(i, goal, { startsOn: said.startsOn, endsOn: said.endsOn, days: typed.days, budget, alwaysOn: d.size === "always_on" && !said.endsOn });
  const guide = budgetGuide(i.inputs, goal, f.total / daysInclusive(f.startsOn, f.endsOn));

  const productId = [i.campaign.product_id, d.promoted.productId].find((id) => id && i.brand.products.some((p) => p.id === id)) ?? null;
  const product = i.brand.products.find((p) => p.id === productId);
  const promoted: CampaignPlan["promoted"] = { kind: d.promoted.kind, productId, title: (i.campaign.product_id ? product?.name : asText(d.promoted.title, 160)) || product?.name || i.brand.card.name, detail: asText(d.promoted.detail, 240) || null };

  const groups = toPlanGroups(d, i.personas, guide.maxGroups);
  const named = platformsNamed(sentence, i.inputs.platforms);
  const picks = d.platforms.filter((p, k, all) => all.findIndex((x) => x.platform === p.platform) === k && i.inputs.platforms.some((x) => x.platform === p.platform));
  const wanted = [...picks.filter((p) => named.includes(p.platform)), ...picks.filter((p) => !named.includes(p.platform))].slice(0, Math.max(guide.maxPlatforms, named.length));
  // A lesson is only shown when its numbers really are in the past results
  const learned = i.recall.text.trim() ? d.learned.filter((l) => unknownNumbers(i.recall.text, `${l.evidence} ${l.lesson}`).length === 0).map((l) => ({ evidence: asText(l.evidence, 300), lesson: asText(l.lesson, 300), change: asText(l.change, 300) })).slice(0, 3) : [];
  const whole = wholePlatform(i);
  const targetCost = said.targetCost && said.targetCost > 0 && unknownNumbers(sentence, String(said.targetCost)).length === 0 ? said.targetCost : null;

  return {
    name: asText(d.name, 80) || fallbackName(i), goal, promoted, landingUrl: landingPage(i, d.landingUrl, productId), groups: withIds(i, groups.length ? groups : usualAudiences(i, guide.maxGroups)),
    platforms: [...wanted.map((p) => ({ platform: p.platform, reason: asText(p.reason, 240) || null, formats: p.formats.length ? p.formats : null, keep: named.includes(p.platform) })),
      ...named.filter((n) => !wanted.some((w) => w.platform === n)).map((platform) => ({ platform, reason: null, formats: null, keep: true }))],
    totalBudget: f.total, startsOn: f.startsOn, endsOn: f.endsOn, learned, chosen: { ...nothingChosen(), targetCost },
    notes: [...f.notes, ...whole, ...d.assumptions.slice(0, 3).map((a) => note("assumption", asText(a, 240))).filter((n) => n.message && !i.inputs.platforms.some((p) => namesPart(n.message, p.platform)) && (f.notes.length === 0 || !/budget/i.test(n.message)) && unknownNumbers(`${sentence} ${i.brand.text} ${i.inputs.today}`, n.message).length === 0)],
  };
}

/* ---------- Without it ---------- */

const fallbackName = (i: DraftInput) => asText(i.campaign.request_text, 60) || i.brand.card.name || "New campaign";
const wordsOf = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []);
const overlap = (a: Set<string>, b: string) => [...wordsOf(b)].filter((w) => a.has(w)).length;

/** Saved personas that share the most words with the request, or one broad audience from the brand card when there are none. */
function usualAudiences(i: DraftInput, max: number): Omit<PlanGroup, "id">[] {
  const asked = wordsOf(i.campaign.request_text ?? "");
  const best = i.personas.map((p, at) => ({ p, at, fit: overlap(asked, `${p.name} ${p.description} ${p.brief.situation} ${p.targeting.cities.join(" ")}`) })).sort((a, b) => b.fit - a.fit || a.at - b.at).slice(0, Math.min(max, 2));
  if (best.length) return best.map(({ p }) => ({ personaId: p.id, name: p.name, description: p.description, brief: p.brief, targeting: p.targeting, isTest: false }));
  const { card, brand } = i.brand, places = answersOf(brand).locations, who = card.whoItsFor[0] ?? `People who need ${card.whatTheySell || card.name}`;
  return [{
    personaId: null, name: "Everyone you serve", description: who, isTest: false,
    brief: { situation: who, jobToBeDone: card.whatTheySell, pains: [], desiredResult: card.oneLiner, objections: [], phrases: [] },
    targeting: AudienceTargeting.parse({ countries: places?.countries?.length ? places.countries : card.countries, cities: places?.cities ?? [], ageMin: 18, ageMax: 65, genders: ["all"], languages: card.languages, interests: [], broad: true }),
  }];
}

/** A plan from the same data by simple rules. Plain, but never a dead end. */
export function byRules(i: DraftInput, goal: Goal): PlanDraft {
  const sentence = i.campaign.request_text ?? "", typed = readSentence(sentence, i.inputs.today), asked = wordsOf(sentence);
  const f = frame(i, goal, { ...typed.dates, days: typed.days, budget: typed.budget });
  const guide = budgetGuide(i.inputs, goal, f.total / daysInclusive(f.startsOn, f.endsOn));
  const product = i.brand.products.find((p) => p.id === i.campaign.product_id)
    ?? i.brand.products.map((p) => ({ p, fit: overlap(asked, p.name) })).filter((x) => x.fit > 0).sort((a, b) => b.fit - a.fit)[0]?.p
    ?? (sentence.trim() ? undefined : i.brand.products.find((p) => p.best_seller));
  const named = platformsNamed(sentence, i.inputs.platforms);
  return {
    name: fallbackName(i), goal, landingUrl: landingPage(i, null, product?.id ?? null),
    promoted: product ? { kind: product.kind === "offer" ? "offer" : product.kind === "app" ? "app" : product.kind === "event" ? "event" : "product", productId: product.id, title: product.name, detail: product.price_text } : { kind: "brand", productId: null, title: asText(sentence, 120) || i.brand.card.name, detail: null },
    groups: withIds(i, usualAudiences(i, guide.maxGroups)),
    platforms: named.length ? named.map((platform) => ({ platform, reason: null, formats: null, keep: true })) : strongest(i.inputs, goal, guide.maxPlatforms).map((platform) => ({ platform, reason: null, formats: null, keep: false })),
    totalBudget: f.total, startsOn: f.startsOn, endsOn: f.endsOn, learned: [], chosen: nothingChosen(),
    notes: [note("rule_based", "Lucy's planner did not answer, so this plan was put together with simple rules from your brand and your past results. Check it over, or plan it again."), ...f.notes, ...wholePlatform(i)],
  };
}
function strongest(inputs: PlanInputs, goal: Goal, max: number): Platform[] {
  const offers = offersFor(inputs, goal), ready = offers.filter((o) => o.connection && (!o.goal.needsPixel || o.connection.pixelId) && (!o.goal.needsApp || inputs.hasApp));
  return (ready.length ? ready : offers).sort((a, b) => b.goal.weight * (b.historyIndex ?? 1) - a.goal.weight * (a.historyIndex ?? 1)).slice(0, Math.max(1, max)).map((o) => o.platform);
}

/* ---------- Both ---------- */

/** One model call, then code. `failed` is the reason the rules were used instead, for the error log. */
export async function makeDraft(i: DraftInput, llm: LlmClient, waitMs = MODEL_WAIT_MS): Promise<{ draft: PlanDraft; failed: unknown }> {
  const provisional = Goal.parse(i.campaign.goal), typed = readSentence(i.campaign.request_text ?? "", i.inputs.today);
  const guess = frame(i, provisional, { ...typed.dates, days: typed.days, budget: typed.budget });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const { brandContext, ...vars } = planVars(i, provisional, guess.total, daysInclusive(guess.startsOn, guess.endsOn));
    const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`The plan model took longer than ${waitMs} ms`)), waitMs); });
    const { object } = await Promise.race([late, llm.object({
      task: "campaign_plan", promptKey: "campaign_plan", vars: { ...vars, brandContext: brandContext as string }, schema: CampaignPlanDraft, schemaName: "CampaignPlanDraft",
      ctx: { workspaceId: i.campaign.workspace_id, campaignId: i.campaign.id }, cacheSeconds: 900,
    })]);
    return { draft: fromModel(i, object, provisional), failed: null };
  } catch (failed) {
    return { draft: byRules(i, provisional), failed };
  } finally { clearTimeout(timer); }
}
