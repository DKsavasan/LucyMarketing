export const DAY_MS = 86_400_000;

/** demo_settings columns. The same arithmetic as the demo_now() database function. */
export interface DemoClock { realAnchor: Date | string; simAnchor: Date | string; speed: number }

const ms = (d: Date | string | number) => {
  const value = new Date(d).getTime();
  if (Number.isNaN(value)) throw new RangeError(`Not a date: ${String(d)}`);
  return value;
};

export function simNow(clock: DemoClock, realNow: Date): Date {
  return new Date(ms(clock.simAnchor) + (realNow.getTime() - ms(clock.realAnchor)) * clock.speed);
}

/** When, in real time, the demo clock reaches a simulated moment. Null when the clock is stopped. */
export function realTimeOf(clock: DemoClock, sim: Date): Date | null {
  if (!(clock.speed > 0)) return null;
  return new Date(ms(clock.realAnchor) + (sim.getTime() - ms(clock.simAnchor)) / clock.speed);
}

/** Speed that plays `days` simulated days in `realSeconds`. */
export function speedFor(days: number, realSeconds: number): number {
  if (!(realSeconds > 0)) throw new RangeError("realSeconds must be above zero");
  return (days * 86_400) / realSeconds;
}

/** Re-anchors the clock so changing its speed never makes simulated time jump. */
export function changeSpeed(clock: DemoClock, realNow: Date, speed: number): DemoClock {
  return { realAnchor: realNow.toISOString(), simAnchor: simNow(clock, realNow).toISOString(), speed };
}

const zoneFormats = new Map<string, Intl.DateTimeFormat>();
function zoneFormat(timeZone: string): Intl.DateTimeFormat {
  let format = zoneFormats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    zoneFormats.set(timeZone, format);
  }
  return format;
}
function zoneParts(at: Date, timeZone: string) {
  const p: Record<string, string> = {};
  for (const part of zoneFormat(timeZone).formatToParts(at)) p[part.type] = part.value;
  return { date: `${(p.year ?? "").padStart(4, "0")}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute), second: Number(p.second) };
}

/** Calendar day in a time zone, YYYY-MM-DD. */
export const dateInZone = (at: Date, timeZone: string): string => zoneParts(at, timeZone).date;
export const hourInZone = (at: Date, timeZone: string): number => zoneParts(at, timeZone).hour;

const dayNumber = (date: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const value = m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : NaN;
  if (Number.isNaN(value) || new Date(value).toISOString().slice(0, 10) !== date) throw new RangeError(`Not a calendar day: ${date}`);
  return value / DAY_MS;
};
const fromDayNumber = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10);

export const addDays = (date: string, days: number): string => fromDayNumber(dayNumber(date) + days);
/** Whole calendar days from a to b; negative when b is earlier. */
export const daysBetween = (a: string, b: string): number => dayNumber(b) - dayNumber(a);
/** Calendar days between two moments, counted in a time zone, so daylight saving never adds or loses a day. */
export const daysBetweenInZone = (a: Date, b: Date, timeZone: string): number => daysBetween(dateInZone(a, timeZone), dateInZone(b, timeZone));
/** Days in a range that includes both ends. */
export const daysInclusive = (since: string, until: string): number => daysBetween(since, until) + 1;
export function eachDay(since: string, until: string): string[] {
  const out: string[] = [];
  for (let n = dayNumber(since), end = dayNumber(until); n <= end; n++) out.push(fromDayNumber(n));
  return out;
}

/** The moment a calendar day starts in a time zone. */
export function startOfDay(date: string, timeZone: string): Date {
  const wall = dayNumber(date) * DAY_MS;
  let guess = wall;
  for (let i = 0; i < 3; i++) {
    const p = zoneParts(new Date(guess), timeZone);
    const shown = dayNumber(p.date) * DAY_MS + (p.hour * 3600 + p.minute * 60 + p.second) * 1000;
    if (shown === wall) break;
    guess += wall - shown;
  }
  // Some zones skip midnight on the day clocks change; the first moment that belongs to the day is the start.
  if (dateInZone(new Date(guess), timeZone) < date) while (dateInZone(new Date(guess), timeZone) < date) guess += 15 * 60_000;
  return new Date(guess);
}

export const CHECKPOINT_DAYS = [1, 3, 7, 14] as const;
export type CheckpointDay = (typeof CHECKPOINT_DAYS)[number];

export interface Checkpoint {
  day: CheckpointDay;
  /** Days the score covers, both included, in the ad account's time zone. */
  since: string; until: string;
  dueAt: Date;
}

/** Day N covers the launch day and the N - 1 days after it, and is due when that last day is over. */
export function checkpoints(launchedAt: Date, timeZone: string): Checkpoint[] {
  const since = dateInZone(launchedAt, timeZone);
  return CHECKPOINT_DAYS.map((day) => ({ day, since, until: addDays(since, day - 1), dueAt: startOfDay(addDays(since, day), timeZone) }));
}

export function dueCheckpoints(i: { launchedAt: Date; now: Date; timeZone: string; done?: readonly number[] }): Checkpoint[] {
  return checkpoints(i.launchedAt, i.timeZone).filter((c) => c.dueAt <= i.now && !i.done?.includes(c.day));
}
