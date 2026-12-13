import { addDays, daysInclusive } from "@marketone/core";
import { isDate, monthsIn } from "./dates.ts";

/*
 * Start dates the way people write them: "from January 5 to January 20", "5-20 January", "between the 5th and 20th of January", "starting Monday".
 * All text here is already in small letters.
 */

export const MONTH = "(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)";
const WHOLE = "(january|february|march|april|may|june|july|august|september|october|november|december)";
/** Monday is 1 and Sunday is 7, so a week starts on Monday. */
export const DAYS = ["", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const WEEKDAY = `(${DAYS.slice(1).join("|")})`;

const NTH = String.raw`(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?`, YEAR = String.raw`(?:,?\s+(20\d\d))?`;
/** One full day, in either order or as 2027-01-05. Six groups: written out, day, month, month, day, year. */
const DAY = String.raw`(?:(20\d\d-\d\d-\d\d)|(?:${NTH}\s+(?:of\s+)?${MONTH}\b\.?|${MONTH}\b\.?\s+${NTH})${YEAR})`;
const TO = String.raw`(?:\s*[-–—]\s*|\s+(?:to|until|till|through|thru|up\s+to)\s+)`, AND = String.raw`\s+and\s+`;
/** "20%", "20:00" and "8pm" are not days. */
const NOT = String.raw`(?!\d|\s*(?:%|:\d|am\b|pm\b))`;
const FREE = String.raw`(?<![\d£$€₺.,:%])\b`;
const either = (first: string, last: string) => [new RegExp(`${FREE}${first}${TO}${last}${NOT}`), new RegExp(String.raw`\bbetween\s+${first}${AND}${last}${NOT}`)];
const TWO_DAYS = either(DAY, DAY), SHARED_AFTER = either(NTH, String.raw`${NTH}\s+(?:of\s+)?${MONTH}\b\.?${YEAR}`), SHARED_BEFORE = either(String.raw`${MONTH}\b\.?\s+${NTH}`, `${NTH}${YEAR}`);
/** "the course starting 5 January" says when the course starts. Only a word about the ads, the money or the time, or a new part of the sentence, makes it the start of the ads. */
const LEAD = String.raw`(?:\bfrom|(?:^|[,;.:(\d]|\dk|\b(?:days?|weeks?|months?|total|all|budget|ads?|campaign|run|running|it|them|dollars?|pounds?|euros?|lira|usd|gbp|eur|${MONTH.slice(1, -1)}))\s*(?:and\s+|to\s+)?\b(?:starting|starts?|beginning|begins?|launch(?:ing)?|go(?:ing)?\s+live))\s+(?:on\s+|from\s+|in\s+)?`;
const START = new RegExp(`${LEAD}${DAY}${NOT}`), START_WEEKDAY = new RegExp(String.raw`${LEAD}(next\s+|this\s+)?${WEEKDAY}\b(?!${TO}${WEEKDAY})`), START_MONTH = new RegExp(String.raw`${LEAD}${WHOLE}\b(?!\s+\d)(?:${TO}${WHOLE}\b(?!\s+\d))?`);
const START_SOON = new RegExp(String.raw`${LEAD}(today|now|tomorrow|next week|next month)\b`);

interface Said { month: number; day: number; year: number | null }
const said = (day: string | undefined, month: string | undefined, year?: string): Said | null => { const m = month && monthsIn(month)[0]; return m && day ? { month: m, day: Number(day), year: year ? Number(year) : null } : null; };
/** The six groups of one full day, from `at`. */
function fullDay(m: RegExpMatchArray, at: number): Said | null {
  const iso = m[at];
  return iso ? { year: Number(iso.slice(0, 4)), month: Number(iso.slice(5, 7)), day: Number(iso.slice(8, 10)) } : said(m[at + 1] ?? m[at + 4], m[at + 2] ?? m[at + 3], m[at + 5]);
}
const write = (year: number, s: Said): string | null => { const d = `${year}-${String(s.month).padStart(2, "0")}-${String(s.day).padStart(2, "0")}`; return isDate(d) ? d : null; };
const yearOf = (date: string) => Number(date.slice(0, 4));
/** The first time this day comes round from `from` on, and the last time it did up to `to`. */
const nextTime = (s: Said, from: string): string | null => (s.year ? write(s.year, s) : [0, 1].map((n) => write(yearOf(from) + n, s)).find((d) => d !== null && d >= from) ?? null);
const lastTime = (s: Said, to: string): string | null => (s.year ? [write(s.year, s)] : [0, -1].map((n) => write(yearOf(to) + n, s))).find((d) => d !== null && d <= to) ?? null;
const firstOf = (year: number, month: number) => `${year}-${String(month).padStart(2, "0")}-01`, endOf = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);

const NUMBERS = String.raw`(\d{1,2})\/(\d{1,2})(?:\/(20\d\d|\d\d))?(?!\d|\/|\s*(?:%|price\b|off\b|of\b))`;
const PAIR = new RegExp(String.raw`(?<![\d/])${NUMBERS}(${TO})${NUMBERS}`, "g"), ALONE = new RegExp(String.raw`(\b(?:from|starting|starts?|beginning|begins?|until|till|through|before)\s+(?:on\s+)?)${NUMBERS}`, "g");
const MONTHS = WHOLE.slice(1, -1).split("|");
/** "20/01 to 30/01" written out, so everything else here can read it. A number above 12 is the day; when neither is, the country's habit decides. */
export function spellOut(words: string, monthFirst: boolean): string {
  const order = (pairs: [string, string][]): boolean | null => { const day1 = pairs.some(([a]) => Number(a) > 12), day2 = pairs.some(([, b]) => Number(b) > 12); return day1 && day2 ? null : day1 ? false : day2 ? true : monthFirst; };
  const spell = (a: string, b: string, year: string | undefined, first: boolean): string | null => { const day = Number(first ? b : a), month = MONTHS[Number(first ? a : b) - 1]; return month && day >= 1 && day <= 31 ? `${day} ${month}${year ? ` ${year.length === 2 ? `20${year}` : year}` : ""}` : null; };
  return words.replace(PAIR, (all: string, a: string, b: string, y: string | undefined, to: string, c: string, d: string, z: string | undefined) => {
    const first = order([[a, b], [c, d]]), from = first === null ? null : spell(a, b, y, first), until = first === null ? null : spell(c, d, z, first);
    return from && until ? `${from}${to}${until}` : all;
  }).replace(ALONE, (all: string, lead: string, a: string, b: string, y: string | undefined) => { const first = order([[a, b]]), day = first === null ? null : spell(a, b, y, first); return day ? `${lead}${day}` : all; });
}

export interface Span { startsOn: string; /** Null when only the start is named. */ endsOn: string | null }

function between(first: Said | null, last: Said | null, today: string): Span | null {
  if (!first || !last) return null;
  // A year at one end counts for the other: "5 January to 20 January 2027"
  const end = nextTime(last, first.year ? write(first.year, first) ?? today : today), start = end && lastTime(first, end);
  return start && end && end >= today && start <= end ? { startsOn: start > today ? start : today, endsOn: end } : null;
}

/** When the sentence says on which day the ads start. A start that has just gone by means today. Null when it names none. */
export function spanIn(words: string, today: string): Span | null {
  const find = (patterns: RegExp[]) => patterns.map((p) => words.match(p)).find((m) => m !== null) ?? null;
  const two = find(TWO_DAYS), after = find(SHARED_AFTER), before = find(SHARED_BEFORE);
  const both = (two && between(fullDay(two, 1), fullDay(two, 7), today))
    // "January 5 - 2 for 1" is not a stretch of days
    ?? (after && Number(after[1]) <= Number(after[2]) && between(said(after[1], after[3], after[4]), said(after[2], after[3], after[4]), today))
    ?? (before && Number(before[2]) <= Number(before[3]) && between(said(before[2], before[1], before[4]), said(before[3], before[1], before[4]), today));
  if (both && daysInclusive(both.startsOn, both.endsOn!) <= 366) return both;

  const starts = (date: string | null): Span | null => (date ? { startsOn: date > today ? date : today, endsOn: null } : null);
  const day = words.match(START), first = day && fullDay(day, 1);
  if (first) {
    const gone = lastTime(first, today);
    return gone && daysInclusive(gone, today) <= 31 ? starts(today) : starts(nextTime(first, today));
  }
  const weekday = words.match(START_WEEKDAY), now = new Date(`${today}T00:00:00Z`).getUTCDay() || 7;
  if (weekday) { const at = DAYS.indexOf(weekday[2]!); return starts(addDays(today, weekday[1]?.startsWith("next") ? 7 - now + at : (at - now + 7) % 7 || 7)); }
  const year = yearOf(today), month = Number(today.slice(5, 7)), soon = words.match(START_SOON)?.[1];
  if (soon) return starts(soon === "tomorrow" ? addDays(today, 1) : soon === "next week" ? addDays(today, 8 - now) : soon === "next month" ? firstOf(month === 12 ? year + 1 : year, (month % 12) + 1) : today);
  const months = words.match(START_MONTH), from = months && monthsIn(months[1]!)[0], to = months?.[2] && monthsIn(months[2])[0];
  if (!from) return null;
  const y = from >= month ? year : year + 1, startsOn = firstOf(y, from) > today ? firstOf(y, from) : today;
  return { startsOn, endsOn: to ? endOf(to >= from ? y : y + 1, to) : null };
}
