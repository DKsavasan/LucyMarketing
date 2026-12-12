interface Parts { year: string; month: string; day: string; hour: string; minute: string; second: string; offset: string }

function partsIn(instant: Date, timezone: string): Parts {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZoneName: "longOffset",
  }).formatToParts(instant).map((x) => [x.type, x.value])) as Record<string, string>;
  const offset = (p.timeZoneName ?? "GMT").replace("GMT", "") || "+00:00";
  return { year: p.year ?? "", month: p.month ?? "", day: p.day ?? "", hour: p.hour ?? "", minute: p.minute ?? "", second: p.second ?? "", offset };
}

const asDate = (v: string | Date): Date => (v instanceof Date ? v : new Date(v));

/** 2026-12-14T09:00:00+03:00: the same instant written in the ad account's time zone. */
export function zoned(v: string | Date, timezone: string): string {
  const p = partsIn(asDate(v), timezone);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}${p.offset}`;
}
/** The calendar day an instant falls on in a time zone. */
export const dateIn = (v: string | Date, timezone: string): string => zoned(v, timezone).slice(0, 10);

/** The instant a calendar day starts in a time zone. */
export function startOfDay(date: string, timezone: string): Date {
  const utc = new Date(`${date}T00:00:00Z`);
  const shifted = (from: Date): Date => new Date(utc.getTime() - offsetMs(from, timezone));
  const first = shifted(utc);
  return shifted(first);
}
function offsetMs(at: Date, timezone: string): number {
  const m = /([+-])(\d{2}):(\d{2})/.exec(partsIn(at, timezone).offset);
  if (!m) return 0;
  return (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) * 60_000;
}

/**
 * The local day behind a UTC instant that marks local midnight (how X reports days), without knowing the time zone.
 * Midnight east of UTC falls on the evening before, so an afternoon hour means the next day.
 */
export function dayFromUtcMidnight(iso: string): string {
  const d = new Date(iso);
  return (d.getUTCHours() > 12 ? new Date(d.getTime() + 86_400_000) : d).toISOString().slice(0, 10);
}

export const addDays = (date: string, days: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Splits a range into windows of at most `days` days, for platforms that limit how much one call may cover. */
export function windows(since: string, until: string, days: number): { since: string; until: string }[] {
  const out: { since: string; until: string }[] = [];
  for (let start = since; start <= until; start = addDays(start, days)) {
    const end = addDays(start, days - 1);
    out.push({ since: start, until: end < until ? end : until });
  }
  return out;
}

export const chunk = <T>(items: T[], size: number): T[][] => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));
