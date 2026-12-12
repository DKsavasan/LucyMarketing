import type { Platform } from "@marketone/core";
import type { LatestPull } from "./rpc.ts";
import type { Freshness } from "./types.ts";

const ACTS: Record<string, string> = { click: "a click", swipe: "a swipe", view: "a view", engaged_view: "a long view", engagedview: "a long view" };
const NUMBERS = new Set(["daily", "hourly", "backfill"]);

/** "7d_click_1d_view" as "within 7 days of a click or 1 day of a view". Null when the platform writes it some other way. */
export function attributionText(setting: string | null): string | null {
  if (!setting) return null;
  const parts = [...setting.toLowerCase().matchAll(/(\d+)\s*(d|h|day|days|hour|hours)?[_\s-]*(engaged_?view|click|swipe|view)/g)].map((m) => {
    const n = Number(m[1]), unit = m[2]?.startsWith("h") ? "hour" : "day";
    return n > 0 ? `${n} ${unit}${n === 1 ? "" : "s"} of ${ACTS[m[3]!]}` : null;
  }).filter((p) => p !== null);
  return parts.length ? `within ${parts.join(" or ")}` : null;
}
export function ago(minutes: number): string {
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} ${minutes === 1 ? "minute" : "minutes"} ago`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} ${hours === 1 ? "hour" : "hours"} ago` : `${Math.round(hours / 24)} days ago`;
}

/** One line per platform: when its numbers last came in, whether they can still move, and how it counts. Measured on the real clock, because that is when the call was made. */
export function freshnessView(i: { platforms: { key: Platform; name: string; attribution: string }[]; pulls: LatestPull[]; open: Set<Platform>; realNow: Date }): Freshness[] {
  return i.platforms.map(({ key, name, attribution }) => {
    const own = i.pulls.filter((p) => p.platform === key && NUMBERS.has(p.kind)), at = (status: string) => own.filter((p) => p.status === status).map((p) => p.finished_at).sort().at(-1) ?? null;
    const updatedAt = at("done"), failedAt = at("failed"), minutesAgo = updatedAt ? Math.max(0, Math.floor((i.realNow.getTime() - Date.parse(updatedAt)) / 60_000)) : null;
    const problem = failedAt && (!updatedAt || failedAt > updatedAt) ? "The last update did not go through. We try again every hour." : null;
    const canStillChange = i.open.has(key), counted = attributionText(own.find((p) => p.attribution)?.attribution ?? attribution);
    const text = [minutesAgo === null ? `${name} has not sent any numbers yet.` : `${name} updated ${ago(minutesAgo)}${canStillChange ? "; recent days can still change." : "."}`, counted ? `Counts results ${counted}.` : null].filter(Boolean).join(" ");
    return { platform: key, name, updatedAt, minutesAgo, canStillChange, attribution: counted, problem, text };
  });
}
