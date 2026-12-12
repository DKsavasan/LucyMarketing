import "server-only";
import { ActionPayload, dateInZone, type AutopilotSettings, type Platform } from "@marketone/core";
import type { Row } from "@marketone/core/db";
import { must, serviceDb } from "@/server/db.ts";

/** Money Autopilot has already moved in or out of each platform today, in the workspace currency. */
export type UsedToday = Partial<Record<Platform, number>>;

function touched(payload: ActionPayload): { platform: Platform; amount: number }[] {
  if (payload.type === "set_budget") return [{ platform: payload.platform, amount: Math.abs(payload.dailyBudget - payload.previous) }];
  if (payload.type !== "move_budget") return [];
  const sides = [{ platform: payload.from.platform, amount: payload.amountPerDay }, { platform: payload.to.platform, amount: payload.amountPerDay }];
  // Between two audiences on one platform the same money leaves and arrives, so it counts once
  return payload.from.platform === payload.to.platform ? sides.slice(0, 1) : sides;
}

/** Null when Autopilot may do this now, otherwise the reason it may not. Anything that makes or publishes ads always waits for a person. */
export function autopilotRefusal(settings: AutopilotSettings, payload: ActionPayload, used: UsedToday): string | null {
  if (!settings.enabled) return "Autopilot is off.";
  if (payload.type === "pause_ad") return settings.canPauseAds ? null : "Autopilot may not pause ads.";
  if (payload.type !== "move_budget" && payload.type !== "set_budget") return "This needs your tap.";
  if (!settings.canMoveBudget) return "Autopilot may not move budget.";
  const over = touched(payload).find((t) => (used[t.platform] ?? 0) + t.amount > settings.maxDailyMovePerPlatform + 1e-6);
  return over ? "That is over the daily limit you set for this platform." : null;
}

export function addUse(used: UsedToday, payload: ActionPayload): UsedToday {
  const next = { ...used };
  for (const t of touched(payload)) next[t.platform] = (next[t.platform] ?? 0) + t.amount;
  return next;
}

/** Counted from what was really applied today, in the workspace's time zone and on its own clock. Undoing a change does not give the allowance back. */
export async function usedToday(workspace: Pick<Row<"workspaces">, "id" | "timezone">, now: Date): Promise<UsedToday> {
  const today = dateInZone(now, workspace.timezone);
  const rows = must(await serviceDb().from("suggested_actions").select("payload, applied_at").eq("workspace_id", workspace.id).eq("applied_by", "autopilot").in("status", ["applied", "undone"])
    .gte("applied_at", new Date(now.getTime() - 36 * 3_600_000).toISOString()).limit(500));
  return rows.filter((r) => r.applied_at && dateInZone(new Date(r.applied_at), workspace.timezone) === today)
    .reduce<UsedToday>((used, r) => { const p = ActionPayload.safeParse(r.payload); return p.success ? addUse(used, p.data) : used; }, {});
}
