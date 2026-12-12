export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
export type Instant = string | number | Date;

export function toMs(t: Instant): number {
  const ms = t instanceof Date ? t.getTime() : typeof t === "number" ? t : Date.parse(t);
  if (!Number.isFinite(ms)) throw new Error(`Not a valid time: ${String(t)}`);
  return ms;
}

/** Days since 1970-01-01 for a YYYY-MM-DD date. */
export function dayNumber(date: string): number {
  const ms = Date.parse(`${date.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(ms)) throw new Error(`Not a valid date: ${date}`);
  return Math.round(ms / DAY);
}
export const dayText = (day: number): string => new Date(day * DAY).toISOString().slice(0, 10);

/**
 * Hours of one ad account's calendar. A slot is one hour starting on a local whole hour, counted from 1970 in absolute time,
 * so daylight saving days simply have 23 or 25 slots.
 */
export class LocalHours {
  private readonly format: Intl.DateTimeFormat;
  private readonly dayOffsets = new Map<number, number>();
  readonly phase: number;
  private constructor(readonly timezone: string) {
    this.format = new Intl.DateTimeFormat("en-US", { timeZone: timezone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" });
    this.phase = ((this.offsetAt(Date.UTC(2026, 0, 1)) % HOUR) + HOUR) % HOUR;
  }
  private static readonly cache = new Map<string, LocalHours>();
  static for(timezone: string): LocalHours {
    let z = this.cache.get(timezone);
    if (!z) { z = new LocalHours(timezone); this.cache.set(timezone, z); }
    return z;
  }
  private offsetAt(ms: number): number {
    const p: Record<string, number> = {};
    for (const part of this.format.formatToParts(ms)) if (part.type !== "literal") p[part.type] = Number(part.value);
    return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!) - Math.floor(ms / 1000) * 1000;
  }
  private offset(ms: number): number {
    const day = Math.floor(ms / DAY);
    const at = (d: number): number => { let o = this.dayOffsets.get(d); if (o === undefined) { o = this.offsetAt(d * DAY); this.dayOffsets.set(d, o); } return o; };
    const a = at(day), b = at(day + 1);
    return a === b ? a : this.offsetAt(ms);
  }
  slotStart(slot: number): number { return slot * HOUR - this.phase; }
  /** First slot that starts at or after this moment. */
  slotFrom(t: Instant): number { return Math.ceil((toMs(t) + this.phase) / HOUR); }
  /** Number of slots that have fully passed: the first slot not yet complete. */
  slotDone(t: Instant): number { return Math.floor((toMs(t) + this.phase) / HOUR); }
  /** Local hours since 1970: divide by 24 for the local day, remainder is the local hour. */
  localHour(slot: number): number { const ms = this.slotStart(slot); return Math.round((ms + this.offset(ms)) / HOUR); }
  /** First slot of a local day. */
  daySlot(day: number): number {
    const guess = day * DAY, ms = guess - this.offset(guess);
    let slot = this.slotFrom(ms - 2 * HOUR);
    while (Math.floor(this.localHour(slot) / 24) < day) slot++;
    while (Math.floor(this.localHour(slot - 1) / 24) >= day) slot--;
    return slot;
  }
  /** The moment a local day and hour begins. */
  at(day: number, hour = 0): Date { return new Date(this.slotStart(this.daySlot(day) + hour)); }
  dayOf(t: Instant): number { const ms = toMs(t); return Math.floor((ms + this.offset(ms)) / DAY); }
}
