import "server-only";
import type { Platform } from "@marketone/core";
import { serviceDb } from "@/server/db.ts";
import { resultsRpc } from "./rpc.ts";

const HOUR = 3_600_000, DAYS = 8;
/** Results that should have come in by now before silence means anything. With 5 expected, none at all happens by chance less than once in a hundred times. */
const EXPECTED = 5;
/** Results it takes to know how often they come. One lucky early sale says nothing, and a small shop can go days without the next one. */
const KNOWN = 5;

/** Platforms that kept spending but stopped reporting results, and for how long. Counted over the whole workspace, because all its campaigns share one pixel. */
export async function pixelSilence(i: { workspaceId: string; source: "demo" | "live"; platforms: Platform[]; now: Date }): Promise<{ platform: Platform; hours: number }[]> {
  const day = (back: number) => new Date(i.now.getTime() - back * 24 * HOUR).toISOString().slice(0, 10);
  const rows = await resultsRpc(serviceDb(), "hourly_query", { p_workspace: i.workspaceId, p_source: i.source, p_since: day(DAYS), p_until: day(-1), p_platforms: i.platforms });
  return i.platforms.flatMap((platform) => { const hours = silentHours(rows.filter((r) => r.platform === platform)); return hours === null ? [] : [{ platform, hours }]; });
}

/** Counts only hours with clicks on both sides, so a pause or a quiet night never looks like a broken pixel. */
export function silentHours(rows: { date: string; hour: number; link_clicks: number | string | null; results: number | string | null }[]): number | null {
  const active = rows.filter((r) => Number(r.link_clicks) > 0).sort((a, b) => a.date.localeCompare(b.date) || a.hour - b.hour);
  const last = active.findLastIndex((r) => Number(r.results) > 0);
  if (last < 0) return null;
  const before = active.slice(0, last + 1), after = active.slice(last + 1);
  const counted = before.reduce((s, r) => s + Number(r.results), 0);
  if (counted < KNOWN) return null;
  const clicks = (list: typeof active) => list.reduce((s, r) => s + Number(r.link_clicks), 0);
  const rate = counted / clicks(before);
  return after.length > 0 && rate * clicks(after) >= EXPECTED ? after.length : null;
}
