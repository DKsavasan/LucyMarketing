import { addDays, dateInZone, daysBetween, type Platform } from "@marketone/core";
import type { ReportLimit } from "./reference.ts";

export interface Window { since: string; until: string }
export const REACH_RANGES = ["today", "yesterday", "7d", "14d", "30d", "90d", "month", "lifetime"] as const;
export type ReachRange = (typeof REACH_RANGES)[number];

export const laterOf = (a: string, b: string) => (a > b ? a : b);
export const earlierOf = (a: string, b: string) => (a < b ? a : b);

/** The days each reach figure covers, ending today in the ad account's time zone. Lifetime starts when the ads did. */
export function reachWindow(range: ReachRange, today: string, firstDay: string): Window {
  switch (range) {
    case "today": return { since: today, until: today };
    case "yesterday": return { since: addDays(today, -1), until: addDays(today, -1) };
    case "7d": return { since: addDays(today, -6), until: today };
    case "14d": return { since: addDays(today, -13), until: today };
    case "30d": return { since: addDays(today, -29), until: today };
    case "90d": return { since: addDays(today, -89), until: today };
    case "month": return { since: `${today.slice(0, 8)}01`, until: today };
    case "lifetime": return { since: earlierOf(firstDay, today), until: today };
  }
}

/** Splits a period into pieces a platform accepts in one call, newest first so fresh numbers land soonest. */
export function windowsFor(since: string, until: string, maxDays: number | null): Window[] {
  if (since > until) return [];
  if (!maxDays) return [{ since, until }];
  const out: Window[] = [];
  for (let end = until; end >= since; end = addDays(end, -maxDays)) out.push({ since: laterOf(addDays(end, -(maxDays - 1)), since), until: end });
  return out;
}

export const limitFor = (limits: ReportLimit[], platform: Platform, granularity: ReportLimit["granularity"]) => limits.find((l) => l.platform === platform && l.granularity === granularity) ?? null;

/** A day can still change until the platform's correction window after it has passed, counted in the ad account's time zone. */
export function isFinal(date: string, now: Date, timeZone: string, correctionWindowDays: number): boolean {
  return daysBetween(date, dateInZone(now, timeZone)) > correctionWindowDays;
}
/** The first day that can still change. Everything before it is final. */
export const firstOpenDay = (now: Date, timeZone: string, correctionWindowDays: number): string => addDays(dateInZone(now, timeZone), -correctionWindowDays);
