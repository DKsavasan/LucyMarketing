import { addDays, daysInclusive, type Platform } from "@marketone/core";
import { monthsIn } from "./dates.ts";
import { PLACE_WORDS, writtenAs, type Written } from "./said-money.ts";
import { DAYS, MONTH, spanIn, spellOut } from "./spans.ts";

/** What can be read from a sentence without a model: used to size the plan before the model answers, and when it does not answer at all. */
export interface Typed { budget: { amount: number; per: "total" | "per_day" | "per_week" | "per_month" } | null; /** The currency typed with the budget. Null when none was. */ written: Written | null; dates: { startsOn: string; /** Null when only the start is named. */ endsOn: string | null } | null; /** How long it should run, when only a length is given: "for two weeks". */ days: number | null }

const SIGN = String.raw`[$€£¥₺₹₩]|\b(?:usd|eur|gbp|try|tl|aud|cad|jpy|inr|chf|sek|nok|dkk|pln|mxn|brl|dollars?|euros?|pounds?|lira)\b`;
// In "January 20, £200" and "20 January £200" the sign belongs to the amount behind it
const AMOUNT = new RegExp(String.raw`(?:(?<sign>${SIGN})\s*(?<amount>\d[\d.,]*)\s*(?<k>k\b)?|\b(?<amount2>\d(?:[\d.,]*\d)?)\s*(?<k2>k\b)?\s*(?:(?<place>${PLACE_WORDS})\s+)?(?<sign2>${SIGN})(?!\d))(?=(?<after>[^.;]{0,24}))`, "gi");
const PER: [RegExp, NonNullable<Typed["budget"]>["per"]][] = [
  [/^\W*(?:(?:a|per|each|every)?\W*(?:day|daily)\b|(?:pro|am) tag\b|t(?:ä|ae)glich|(?:por|al) d[ií]a|par jour\b|al giorno\b|per dag\b|günlük|günde)/i, "per_day"],
  [/^\W*(?:(?:a|per|each|every)?\W*week(?:ly)?\b|(?:pro|die) woche\b|(?:por|a la) semana\b|par semaine\b|(?:a|alla) settimana\b|haftal[ıi]k|haftada\b)/i, "per_week"],
  [/^\W*(?:(?:a|per|each|every)?\W*month(?:ly)?\b|(?:pro|im) monat\b|(?:por|al) mes\b|par mois\b|al mese\b|per maand\b|ayl[ıi]k|ayda\b)/i, "per_month"],
];

/** "1,500.50", "1.500,50" and "1.500" the way a person means them. */
function toNumber(written: string): number {
  const s = written.replace(/[.,]+$/, ""), last = Math.max(s.lastIndexOf("."), s.lastIndexOf(","));
  const decimals = last < 0 ? 0 : s.length - last - 1;
  const whole = last >= 0 && decimals !== 3 ? `${s.slice(0, last).replace(/[.,]/g, "")}.${s.slice(last + 1)}` : s.replace(/[.,]/g, "");
  return Number(whole);
}

interface Amount { amount: number; written: Written | null; after: string; price: boolean; /** Set off by commas, which can mean either, so nothing is ruled out. */ unsure: boolean; /** Words around it that only a budget has. */ clear: boolean }
/** Words that can come right after a budget. Any other word after "my £28" or "sell £28" names the thing that costs it. */
const AFTER_BUDGET = new Set("a an per each every daily weekly monthly over for in on to until till by before after during from this next between across through and or with total budget max maximum only altogether all split starting please so but at".split(" "));
/** "£200, 5 to 20 January": a first and a last day behind an amount say how long that money lasts. One day alone can be the day of an event. */
const RUNS = new RegExp(String.raw`^\s*,\s*(?:from\s+|between\s+)?(?=[^,;]*(?:\b${MONTH}\b|\d\/\d))[^,;]*\d[^,;]*(?:\b(?:to|until|till|through|and)\b|[-–])`, "i");
/** Every amount in the sentence, and whether it can be the budget or is the price of something. */
function amountsIn(sentence: string): Amount[] {
  const out: Amount[] = [];
  for (const m of sentence.matchAll(AMOUNT)) {
    // "with A$400": the letters belong to the sign
    const g = m.groups!, ahead = sentence.slice(Math.max(0, m.index - 24), m.index), before = g.sign === "$" ? ahead.replace(/\b(?:US|AU?|CA?|NZ|HK|SG?|MX|NT|R)$/, "") : ahead, after = (/,$/.test(g.amount ?? "") ? "," : "") + (g.after ?? ""), next = /^\s*([a-z]+)/i.exec(after)?.[1]?.toLowerCase(), per = PER.some(([re]) => re.test(after));
    // A price or a target is not a budget: "under $8 each", "for the $24 bottle"
    const isBudget = /^\s*(?:budget|to spend|in (?:all|total)|altogether|total)\b/i.test(after);
    // "Rye loaf box (£16) with £300": a figure alone in brackets is a price, and the budget may still follow
    const bracketed = /\(\s*$/.test(before) && /^\s*\)/.test(after);
    // "now they are £229", "now £45" and "was £70" are prices too; "my budget is £300" is not
    const isPrice = !per && !/\b(?:budget|spend|spending)\b/i.test(before) && /(?:\b(?:now|is|are|was|were|it's|they're|priced(?: at)?|(?:down|reduced|dropped|cut) (?:to|from))|\()\s*$/i.test(before);
    // "my £28 bottle", "sell more £28 bottles"
    const named = !per && !!next && !AFTER_BUDGET.has(next) && /\b(?:my|our|your|their|his|her|its|this|these|those|new|more|of|for|sell|selling|promote|promoting|advertise|advertising|push|pushing)\s*$/i.test(before);
    const price = bracketed || (!isBudget && (isPrice || named || /\b(?:under|below|over|above|from|at|cost|costs|for the|our|the|a)\s*$/i.test(before) || /^\s*(?:each|per\s+(?!day|week|month)|an?\s+(?!day|week|month)|(?:off|shipping|delivery|postage|deposit|discount|voucher)\b|[a-z]+ (?:discount|voucher|gift))/i.test(after)));
    // "Linden sofa, £399, before Christmas" sets a price between commas; "people who go hiking, £340 over 10 days" ends with the budget
    const unsure = !price && !isBudget && !per && /,\s*$/.test(before) && /^\s*,/.test(after) && !RUNS.test(after);
    const clear = !price && (per || isBudget || /\b(?:with|using|con|mit|avec|met|max|invest|spend|spending|budget(?:\s+(?:of|is))?:?)\s+(?:up to |about |around |only |just |at most )?$/i.test(before) || /^\s*(?:over|for|across|during)\b[^,]*\b(?:days?|weeks?|months?)\b/i.test(after));
    const amount = toNumber(g.amount ?? g.amount2 ?? "") * (g.k || g.k2 ? 1000 : 1), written = writtenAs(g.sign ?? g.sign2 ?? "", { before: ahead, after, place: g.place });
    if (amount > 0) out.push({ amount, written, after, price, unsure, clear });
  }
  return out;
}
/** "100 in all", "budget of 100" and "spend 100": no currency, but it can only be the budget. */
const BARE = /(?:\b(?:budget(?:\s+(?:is|of))?:?|spend(?:ing)?(?:\s+(?:up to|about|around|at most|only|just))?)\s+(\d[\d.,]*)\s*(k\b)?(?![\d%])(?!\s*(?:%|days?|weeks?|months?|hours?|minutes?|years?|people)\b)|\b(\d[\d.,]*)\s*(k\b)?\s+(?:in (?:all|total)|altogether|to spend|budget)\b)(?=([^.;]{0,24}))/i;
function bareBudget(sentence: string): { amount: number; after: string } | null {
  const m = BARE.exec(sentence), amount = m ? toNumber(m[1] ?? m[3] ?? "") * (m[2] || m[4] ? 1000 : 1) : 0;
  return m && amount > 0 ? { amount, after: m[5] ?? "" } : null;
}
function budgetIn(sentence: string): Pick<Typed, "budget" | "written"> {
  const open = amountsIn(sentence).filter((a) => !a.price && !a.unsure), bare = bareBudget(sentence), found = open.find((a) => a.clear) ?? (bare && { ...bare, written: null }) ?? open[0];
  return found ? { budget: { amount: found.amount, per: PER.find(([re]) => re.test(found.after))?.[1] ?? "total" }, written: found.written } : { budget: null, written: null };
}
/** The currency typed with this amount, wherever it stands in the sentence. */
export const writtenWith = (sentence: string, amount: number): Written | null => amountsIn(sentence).find((a) => a.amount === amount)?.written ?? null;
/** True when the sentence only names this amount as a price, so nobody mistakes it for the budget. */
export const isPriceIn = (sentence: string, amount: number): boolean => { const same = amountsIn(sentence).filter((a) => a.amount === amount); return same.length > 0 && same.every((a) => a.price); };

const lastOfMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
const firstOfMonth = (year: number, month: number) => `${year}-${String(month).padStart(2, "0")}-01`;
const LAST_DAY = new RegExp(String.raw`\b(until|till|by|before|through|to)\s+(?:the\s+)?(?:(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?${MONTH}|${MONTH}\s+(\d{1,2})(?:st|nd|rd|th)?)\b(?!\s*%)`);
/** Days people name instead of a date. Only the ones that fall on the same date everywhere. */
const FEASTS: [RegExp, string][] = [[/\b(?:before|by|until|till|for|up to)\s+(?:christmas|xmas)\b/, "12-24"], [/\b(?:before|by|until|till|up to)\s+(?:the\s+)?new year\b/, "12-31"], [/\b(?:before|by|until|till|for|up to)\s+valentine'?s(?:\s+day)?\b/, "02-14"]];
/** The next time this day comes round, or null when there is no such day. */
const nextOf = (day: string, today: string): string | null => [0, 1].map((later) => `${Number(today.slice(0, 4)) + later}-${day}`).find((d) => d >= today && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d) ?? null;
function lastDayIn(words: string, today: string): string | null {
  const m = words.match(LAST_DAY), month = m && monthsIn((m[3] ?? m[4])!)[0], day = m && Number(m[2] ?? m[5]);
  if (m && month && day && day <= new Date(Date.UTC(2028, month, 0)).getUTCDate()) {
    const at = nextOf(`${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`, today);
    return at && m[1] === "before" && at > today ? addDays(at, -1) : at;
  }
  const feast = FEASTS.find(([re]) => re.test(words));
  if (feast) return nextOf(feast[1], today);
  const year = Number(today.slice(0, 4)), thisMonth = Number(today.slice(5, 7));
  // "by the end of January", "until the end of the month"
  const end = words.match(new RegExp(String.raw`\b(?:until|till|by|before|through|to)\s+(?:the\s+)?end\s+of\s+(?:(?:the|this)\s+(month|year)|${MONTH}|(next month))\b`));
  if (end) {
    const named = end[1] === "month" ? thisMonth : end[1] === "year" ? 12 : end[3] ? (thisMonth % 12) + 1 : monthsIn(end[2]!)[0];
    return named ? lastOfMonth(named >= thisMonth ? year : year + 1, named) : null;
  }
  if (/\b(?:before|by|until|till|for|up to)\s+easter\b/.test(words)) return [easter(year), easter(year + 1)].find((d) => d >= today)!;
  // "by Friday" is the coming one, "until next Friday" the one in the week after this
  const weekday = words.match(/\b(?:by|before|until|till|through)\s+(next\s+|this\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/);
  if (weekday) {
    const at = DAYS.indexOf(weekday[2]!), now = new Date(`${today}T00:00:00Z`).getUTCDay() || 7;
    return addDays(today, weekday[1]?.startsWith("next") ? 7 - now + at : (at - now + 7) % 7 || 7);
  }
  return null;
}
/** Easter Sunday, with the usual calendar rule. */
function easter(y: number): string {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7, n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114;
  return `${y}-${String(Math.floor(n / 31)).padStart(2, "0")}-${String((n % 31) + 1).padStart(2, "0")}`;
}

function datesIn(sentence: string, today: string, days: number | null, currency?: string): Typed["dates"] {
  const year = Number(today.slice(0, 4)), month = Number(today.slice(5, 7)), words = spellOut(sentence.toLowerCase().replace(/’/g, "'"), currency === "USD");
  // A start that is written out comes first. Its length or last day may stand somewhere else in the sentence
  const span = spanIn(words, today);
  if (span) { const { startsOn } = span, last = span.endsOn ?? (days ? null : lastDayIn(words.replace(/(?<!the )\b(?:to|ends?(?: on)?|ending(?: on)?)\b(?! of)/g, "until"), today)); return { startsOn, endsOn: last && last >= startsOn ? last : days ? addDays(startsOn, days - 1) : null }; }
  const last = lastDayIn(words, today);
  if (last) return upTo(last);
  // "in January, for 2 weeks" is two weeks and not the whole month. A month is as long as that month is
  const fits = (r: { startsOn: string; endsOn: string }) => (!days || (days % 30 === 0 && Math.abs(days - daysInclusive(r.startsOn, r.endsOn)) <= 3) ? r : { startsOn: r.startsOn, endsOn: addDays(r.startsOn, days - 1) });
  const whole = (y: number, m: number) => fits({ startsOn: firstOfMonth(y, m) > today ? firstOfMonth(y, m) : today, endsOn: lastOfMonth(y, m) });
  function upTo(end: string) {
    if (!days || addDays(today, days - 1) >= end) return { startsOn: today, endsOn: end };
    // "for 2 weeks until 20 January" stops on that day. "by" and "before" only say it has to be done by then
    return /\b(?:until|till|through)\b/.test(words) ? { startsOn: addDays(end, 1 - days), endsOn: end } : { startsOn: today, endsOn: addDays(today, days - 1) };
  }
  if (/\bnext month\b/.test(words)) return month === 12 ? whole(year + 1, 1) : whole(year, month + 1);
  if (/\bthis month\b/.test(words)) return whole(year, month);
  if (/\bnext week\b/.test(words)) { const day = new Date(`${today}T00:00:00Z`).getUTCDay(), monday = addDays(today, ((8 - day) % 7) || 7); return fits({ startsOn: monday, endsOn: addDays(monday, 6) }); }
  if (/\b(?:today|tomorrow|this week(?:end)?)\b/.test(words)) return fits({ startsOn: today, endsOn: addDays(today, 6) });
  // Only whole month names: "may" and "march" are ordinary words too
  const named = words.match(/\b(in|for|during|until|before|by|through|all)\s+(january|february|march|april|may|june|july|august|september|october|november|december)\b/);
  if (!named) return null;
  const m = monthsIn(named[2] as string)[0];
  if (!m) return null;
  const at = whole(m >= month ? year : year + 1, m), eve = addDays(firstOfMonth(m >= month ? year : year + 1, m), -1);
  return /^(?:until|before|by)$/.test(named[1]!) && eve >= today ? upTo(eve) : at;
}

const COUNTS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const UNITS = { day: 1, week: 7, month: 30 };
function daysIn(sentence: string): number | null {
  const m = sentence.toLowerCase().match(/\b(?:for|over|during|next|run|runs|lasts?)\s+(?:the\s+)?(?:next\s+|coming\s+)?(an?|\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten)[\s-]+(day|week|month)s?\b/);
  if (!m) return null;
  const word = m[1] as string, count = /^an?$/.test(word) ? 1 : COUNTS.includes(word) ? COUNTS.indexOf(word) : Number(word), days = count * UNITS[m[2] as keyof typeof UNITS];
  return days >= 1 && days <= 365 ? days : null;
}

/** `currency` is the account's own: people who pay in US dollars write the month first. */
export const readSentence = (sentence: string, today: string, currency?: string): Typed => { const days = daysIn(sentence); return { ...budgetIn(sentence), dates: datesIn(sentence, today, days, currency), days }; };

/** Total for a whole campaign from an amount per day, week or month. */
export const totalFor = (amount: number, per: NonNullable<Typed["budget"]>["per"], days: number): number =>
  Math.round(amount * (per === "total" ? 1 : per === "per_day" ? days : per === "per_week" ? days / 7 : days / 30) * 100) / 100;

/** Places one platform always buys together, with the words people use for each. */
const PARTS: Partial<Record<Platform, Record<string, string[]>>> = { meta: { Facebook: ["facebook", "fb"], Instagram: ["instagram", "insta", "ig"] } };
/** Names people use for a platform besides its own. */
const ALSO: Partial<Record<Platform, string[]>> = { meta: Object.values(PARTS.meta ?? {}).flat(), tiktok: ["tik tok"], snapchat: ["snap"], x: ["twitter"] };
/** Words that leave room for other platforms, or name one without asking to run there: "also on TikTok", "anywhere but X", "people who follow us on Instagram". */
const LEAVES_ROOM = /\b(?:also|too|plus|including|besides|beyond|other|others|another|except|without|not|but|no|never|already|anywhere|everywhere|maybe|follow\w*|fans?|saw|seen|found)\b/i;
/** True when the sentence says where the ads run, so nothing else is added: "on Meta and Snapchat", "TikTok ads", "only Reddit". */
export function saysWhere(sentence: string, named: readonly { platform: Platform; name: string }[]): boolean {
  const names = named.flatMap((p) => [p.name, ...(ALSO[p.platform] ?? [])]).join("|");
  return !!names && !LEAVES_ROOM.test(sentence) && new RegExp(`\\b(?:on|only|just)\\s+(?:both\\s+|only\\s+|just\\s+)?(?:${names})\\b|\\b(?:${names})\\s+(?:only|ads?|campaigns?)\\b`, "i").test(sentence);
}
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
