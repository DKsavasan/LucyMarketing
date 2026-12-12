import { createHash } from "node:crypto";
import { createRandom, type BroxAudience, type Random, type TwinProfileLlm } from "@marketone/core";
import { BACKGROUND, INTEREST_SHARE, LIFE_EVENTS, MONEY, PRICE_SENSITIVITY, SCEPTICISM, STANCES } from "./bank.ts";
import type { ReadyTwin, Twin, TwinPlan } from "./types.ts";

export const shortHash = (text: string, length = 10) => createHash("sha256").update(text).digest("hex").slice(0, length);

/** The same seed always gives the same order. The input is not changed. */
export function seededShuffle<T>(list: readonly T[], seed: string | Random): T[] {
  const random = typeof seed === "string" ? createRandom(seed) : seed;
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** Deals from a shuffled deck that is reshuffled each time it runs out, so every stretch keeps the deck's shares. */
const deal = <T>(deck: readonly T[], seed: string, position: number): T => seededShuffle(deck, `${seed}:${Math.floor(position / deck.length)}`)[position % deck.length]!;

function planTwin(audience: BroxAudience, position: number): TwinPlan {
  const { key } = audience;
  const random = createRandom(`${key}:${position}`);
  const low = Math.min(audience.ageMin, audience.ageMax);
  const high = Math.max(audience.ageMin, audience.ageMax);
  const stance = deal(STANCES, `${key}:stance`, position);
  const interests = audience.interests.filter(() => random() < INTEREST_SHARE[stance]);
  const bands = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  return {
    position, stance, interests,
    age: Math.min(high, Math.floor(low + ((deal(bands, `${key}:age`, position) + random()) / bands.length) * (high - low + 1))),
    country: audience.countries.length ? deal(audience.countries, `${key}:country`, position) : "",
    scepticism: deal(SCEPTICISM, `${key}:scepticism`, position), priceSensitivity: deal(PRICE_SENSITIVITY, `${key}:price`, position),
    money: deal(MONEY, `${key}:money`, position), lifeEvent: deal(LIFE_EVENTS, `${key}:life`, position),
  };
}

/** The people at these positions on the panel, not yet written. Their refs are fixed by the audience key. */
export const planTwins = (audience: BroxAudience, positions: number[]): Twin[] => positions.map((position) => ({
  ref: `tw_${shortHash(`${audience.key}:${position}`)}`, audienceKey: audience.key, panelName: audience.name, sector: audience.sector, plan: planTwin(audience, position), profile: null,
}));

const WEIGHTS = { age: 0.35, country: 0.25, interests: 0.4 };
/** 0 to 1: how well a person fits the audience as it is described today, which may have changed since the panel was made. */
export function matchScore(plan: TwinPlan, audience: BroxAudience): number {
  const yearsOut = Math.max(0, Math.min(audience.ageMin, audience.ageMax) - plan.age, plan.age - Math.max(audience.ageMin, audience.ageMax));
  const has = (list: string[], value: string) => list.some((v) => v.toLowerCase() === value.toLowerCase());
  const country = audience.countries.length === 0 || has(audience.countries, plan.country) ? 1 : 0;
  const shared = plan.interests.filter((i) => has(audience.interests, i)).length;
  const interests = audience.interests.length ? Math.min(1, shared / Math.min(3, audience.interests.length)) : 1;
  return Math.round((WEIGHTS.age * Math.max(0, 1 - yearsOut / 10) + WEIGHTS.country * country + WEIGHTS.interests * interests) * 100) / 100;
}

/** Picks by age and country only. Sorting by interest as well would leave the uninterested people out and flatter every ad. */
export function pickTwins(panel: Twin[], audience: BroxAudience, size: number): { twin: Twin; score: number }[] {
  const outside = (t: Twin) => (matchScore({ ...t.plan, interests: audience.interests }, audience) < 1 ? 1 : 0);
  return [...panel].sort((a, b) => outside(a) - outside(b) || a.plan.position - b.plan.position).slice(0, size).map((twin) => ({ twin, score: matchScore(twin.plan, audience) }));
}

const STANCE_WORDS: Record<TwinPlan["stance"], string> = {
  looking_now: "is looking for something like this right now", open: "has not thought about it lately, could be interested", happy_with_current: "already has something and is happy with it",
  not_interested: "not interested in this kind of thing", put_off: "tried this kind of thing once and was put off",
};
export const audienceSheet = (a: BroxAudience): string => [
  `Name: ${a.name}`, `Who they are: ${a.description}`, `Ages: ${Math.min(a.ageMin, a.ageMax)} to ${Math.max(a.ageMin, a.ageMax)}`, a.countries.length ? `Countries: ${a.countries.join(", ")}` : "",
  a.situation ? `Their situation: ${a.situation}` : "", a.interests.length ? `Interests many of them share: ${a.interests.join(", ")}` : "",
].filter(Boolean).join("\n");

export const mixSheet = (plans: TwinPlan[]): string => [
  "Make exactly these people, in this order. Ages, countries, stance and the two scores are fixed. The event and the money line are starting points: swap one for something close when it does not fit the person's age or the audience.",
  ...plans.map((p, i) => `${i + 1}. Age ${p.age}${p.country ? `, lives in ${p.country}` : ""}. Stance: ${p.stance} (${STANCE_WORDS[p.stance]}). Scepticism ${p.scepticism}, price sensitivity ${p.priceSensitivity}. Money: ${p.money}. Lately: ${p.lifeEvent}. ${p.interests.length ? `Cares about: ${p.interests.join(", ")}` : "Shares none of the group's usual interests"}.`),
].join("\n");
export const planLine = (p: TwinPlan): string => `${p.age}${p.country ? `, ${p.country}` : ""}, ${p.stance}, money: ${p.money}, lately: ${p.lifeEvent}`;

const bullet = (label: string, value: string) => (value.trim() ? `${label}: ${value.trim()}` : "");
/** A person as they are described to the model that answers as them. */
export function twinSheet({ plan, profile: p }: ReadyTwin): string {
  return [
    `You are ${p.age}. ${bullet("Gender", p.gender)}`, bullet("Where you live", p.place), bullet("Home", p.household), bullet("Work", p.work), bullet("Your life", p.life), bullet("Money", p.money), bullet("This week", p.rightNow),
    bullet("How you use your phone", p.mediaHabits), bullet("You and ads", p.adAttitude), `How easily you trust an ad, from 1 (easily) to 5 (never): ${p.scepticism}`, `How much price decides, from 1 (hardly) to 5 (always): ${p.priceSensitivity}`,
    `This kind of product: ${STANCE_WORDS[p.stance]}. ${p.history}`, plan.interests.length ? `Things you care about: ${plan.interests.join(", ")}` : "", bullet("Taste", p.taste), bullet("How you talk", p.speech),
    "Things you have said before:", ...p.background.map((b) => `- ${BACKGROUND.find((q) => q.key === b.question)?.question ?? b.question} "${b.answer}"`),
  ].filter(Boolean).join("\n");
}

export const withPlan = (profile: TwinProfileLlm, plan: TwinPlan): TwinProfileLlm => ({ ...profile, age: plan.age, stance: plan.stance, scepticism: plan.scepticism, priceSensitivity: plan.priceSensitivity });
