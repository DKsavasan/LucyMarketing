/** Plain calendar days as YYYY-MM-DD, handled in UTC so no time zone can shift them. Server-safe. */
export interface DateRange { from: string; to: string }
export type RangePreset = "today" | "yesterday" | "last_7" | "last_14" | "last_30" | "last_90" | "this_month";
/** preset is null for a custom range. */
export interface DateRangeValue extends DateRange { preset: RangePreset | null }

export const RANGE_PRESETS: { key: RangePreset; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "last_7", label: "Last 7 days" },
  { key: "last_14", label: "Last 14 days" },
  { key: "last_30", label: "Last 30 days" },
  { key: "last_90", label: "Last 90 days" },
  { key: "this_month", label: "This month" },
];

const DAY = 86_400_000;
const parse = (day: string) => Date.parse(`${day}T00:00:00Z`);
export const toDay = (date: Date | number) => new Date(date).toISOString().slice(0, 10);
export const addDays = (day: string, n: number) => toDay(parse(day) + n * DAY);
export const daysBetween = (from: string, to: string) => Math.round((parse(to) - parse(from)) / DAY);

/** "Last 7 days" ends today and counts it, the way the ad platforms do. */
export function resolvePreset(preset: RangePreset, today: string): DateRangeValue {
  if (preset === "today") return { preset, from: today, to: today };
  if (preset === "yesterday") return { preset, from: addDays(today, -1), to: addDays(today, -1) };
  if (preset === "this_month") return { preset, from: `${today.slice(0, 7)}-01`, to: today };
  return { preset, from: addDays(today, 1 - Number(preset.slice(5))), to: today };
}

/** The same number of days, right before. */
export function previousRange({ from, to }: DateRange): DateRange {
  const length = daysBetween(from, to) + 1;
  return { from: addDays(from, -length), to: addDays(from, -1) };
}

export function formatDay(day: string, options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }, locale = "en-US"): string {
  const time = parse(day);
  // Charts ask for a label before their data has settled; anything that isn't a day passes through.
  return Number.isNaN(time) ? String(day) : new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(time);
}

export function formatRange({ from, to }: DateRange, locale = "en-US"): string {
  if (from === to) return formatDay(from, { day: "numeric", month: "short", year: "numeric" }, locale);
  const f = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC", ...(from.slice(0, 4) === to.slice(0, 4) ? {} : { year: "numeric" }) });
  return f.formatRange(parse(from), parse(to)).replace(/\s*–\s*/, " to ");
}
