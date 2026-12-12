import { addDays, type Platform } from "@marketone/core";
import { monthsIn } from "./dates.ts";

/** What can be read from a sentence without a model: used to size the plan before the model answers, and when it does not answer at all. */
export interface Typed { budget: { amount: number; per: "total" | "per_day" | "per_week" | "per_month" } | null; dates: { startsOn: string; endsOn: string } | null; /** How long it should run, when only a length is given: "for two weeks". */ days: number | null }

const SIGN = String.raw`[$€£¥₺₹₩]|\b(?:usd|eur|gbp|try|tl|aud|cad|jpy|inr|chf|sek|nok|dkk|pln|mxn|brl|dollars?|euros?|pounds?|lira)\b`;
const AMOUNT = new RegExp(String.raw`(?:(${SIGN})\s*(\d[\d.,]*)\s*(k\b)?|\b(\d[\d.,]*)\s*(k\b)?\s*(${SIGN}))(?=([^.;]{0,24}))`, "gi");
const PER: [RegExp, NonNullable<Typed["budget"]>["per"]][] = [[/^\W*(?:a|per|each|every)?\W*(?:day|daily)\b/i, "per_day"], [/^\W*(?:a|per|each|every)?\W*week(?:ly)?\b/i, "per_week"], [/^\W*(?:a|per|each|every)?\W*month(?:ly)?\b/i, "per_month"]];

/** "1,500.50", "1.500,50" and "1.500" the way a person means them. */
function toNumber(written: string): number {
  const s = written.replace(/[.,]+$/, ""), last = Math.max(s.lastIndexOf("."), s.lastIndexOf(","));
  const decimals = last < 0 ? 0 : s.length - last - 1;
  const whole = last >= 0 && decimals !== 3 ? `${s.slice(0, last).replace(/[.,]/g, "")}.${s.slice(last + 1)}` : s.replace(/[.,]/g, "");
  return Number(whole);
}

function budgetIn(sentence: string): Typed["budget"] {
  for (const m of sentence.matchAll(AMOUNT)) {
    const before = sentence.slice(Math.max(0, m.index - 24), m.index), after = m[7] ?? "";
    // A price or a target is not a budget: "under $8 each", "for the $24 bottle"
    const isBudget = /^\s*(?:budget|to spend|in total|total)\b/i.test(after);
    // "Rye loaf box (£16) with £300": a figure alone in brackets is a price, and the budget may still follow
    if (/\(\s*$/.test(before) && /^\s*\)/.test(after)) continue;
    if (!isBudget && (/\b(?:under|below|from|at|cost|costs|for the|our|the|a)\s*$/i.test(before) || /^\s*(?:each|per\s+(?!day|week|month)|an?\s+(?!day|week|month)|off\b|[a-z]+ (?:discount|voucher|gift))/i.test(after))) continue;
    const amount = toNumber(m[2] ?? m[4] ?? "") * (m[3] || m[5] ? 1000 : 1);
    if (amount > 0) return { amount, per: PER.find(([re]) => re.test(after))?.[1] ?? "total" };
  }
  return null;
}

const lastOfMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
const firstOfMonth = (year: number, month: number) => `${year}-${String(month).padStart(2, "0")}-01`;
function datesIn(sentence: string, today: string): Typed["dates"] {
  const year = Number(today.slice(0, 4)), month = Number(today.slice(5, 7)), words = sentence.toLowerCase();
  const whole = (y: number, m: number) => ({ startsOn: firstOfMonth(y, m) > today ? firstOfMonth(y, m) : today, endsOn: lastOfMonth(y, m) });
  if (/\bnext month\b/.test(words)) return month === 12 ? whole(year + 1, 1) : whole(year, month + 1);
  if (/\bthis month\b/.test(words)) return whole(year, month);
  if (/\bnext week\b/.test(words)) { const day = new Date(`${today}T00:00:00Z`).getUTCDay(), monday = addDays(today, ((8 - day) % 7) || 7); return { startsOn: monday, endsOn: addDays(monday, 6) }; }
  if (/\b(?:today|tomorrow|this week(?:end)?)\b/.test(words)) return { startsOn: today, endsOn: addDays(today, 6) };
  // Only whole month names: "may" and "march" are ordinary words too
  const named = words.match(/\b(?:in|for|during|until|before|by|through|all)\s+(january|february|march|april|may|june|july|august|september|october|november|december)\b/);
  if (!named) return null;
  const m = monthsIn(named[1] as string)[0];
  return m ? whole(m >= month ? year : year + 1, m) : null;
}

const COUNTS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const UNITS = { day: 1, week: 7, month: 30 };
function daysIn(sentence: string): number | null {
  const m = sentence.toLowerCase().match(/\b(?:for|over|during|next|run|runs|lasts?)\s+(?:the\s+)?(?:next\s+|coming\s+)?(an?|\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten)[\s-]+(day|week|month)s?\b/);
  if (!m) return null;
  const word = m[1] as string, count = /^an?$/.test(word) ? 1 : COUNTS.includes(word) ? COUNTS.indexOf(word) : Number(word), days = count * UNITS[m[2] as keyof typeof UNITS];
  return days >= 1 && days <= 365 ? days : null;
}

export const readSentence = (sentence: string, today: string): Typed => ({ budget: budgetIn(sentence), dates: datesIn(sentence, today), days: daysIn(sentence) });

/** Total for a whole campaign from an amount per day, week or month. */
export const totalFor = (amount: number, per: NonNullable<Typed["budget"]>["per"], days: number): number =>
  Math.round(amount * (per === "total" ? 1 : per === "per_day" ? days : per === "per_week" ? days / 7 : days / 30) * 100) / 100;

/** Places one platform always buys together, with the words people use for each. */
const PARTS: Partial<Record<Platform, Record<string, string[]>>> = { meta: { Facebook: ["facebook", "fb"], Instagram: ["instagram", "insta", "ig"] } };
/** Names people use for a platform besides its own. */
const ALSO: Partial<Record<Platform, string[]>> = { meta: Object.values(PARTS.meta ?? {}).flat(), tiktok: ["tik tok"], snapchat: ["snap"], x: ["twitter"] };
export function platformsNamed(sentence: string, platforms: readonly { platform: Platform; name: string }[]): Platform[] {
  return platforms.filter((p) => {
    // A one-letter name is only a name when it is written as one: "on X", not "2 x 3"
    if (p.name.length === 1 && new RegExp(`\\b(?:on|to|and|or|,)\\s*${p.name}\\b`).test(sentence)) return true;
    return [...(p.name.length > 1 ? [p.name.toLowerCase()] : []), ...(ALSO[p.platform] ?? [])].some((n) => new RegExp(`\\b${n}\\b`, "i").test(sentence));
  }).map((p) => p.platform);
}

const says = (text: string, words: readonly string[]) => words.some((w) => new RegExp(`\\b${w}\\b`, "i").test(text));
/** True when a text names one of the places a platform buys together. */
export const namesPart = (text: string, platform: Platform): boolean => Object.values(PARTS[platform] ?? {}).some((words) => says(text, words));
/** Platforms where only some of the places were asked for, though the ads run on all of them. */
export function partlyNamed(sentence: string): { platform: Platform; asked: string[]; also: string[] }[] {
  return (Object.entries(PARTS) as [Platform, Record<string, string[]>][]).flatMap(([platform, parts]) => {
    const asked = Object.keys(parts).filter((name) => says(sentence, parts[name] ?? [])), also = Object.keys(parts).filter((name) => !asked.includes(name));
    return asked.length && also.length ? [{ platform, asked, also }] : [];
  });
}
