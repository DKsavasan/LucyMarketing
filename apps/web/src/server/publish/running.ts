import "server-only";
import { addDays, dateInZone, daysInclusive, startOfDay, type Platform } from "@marketone/core";
import type { Json } from "@marketone/core/db";
import { audit } from "@/server/audit.ts";
import { sourceFor, workspaceNow } from "@/server/clock.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { UserError } from "@/server/errors.ts";
import { reportError } from "@/server/report.ts";
import { queryMetrics } from "@/server/results/data.ts";
import { rateOn } from "@/server/results/reference.ts";
import { asObject } from "@/server/results/util.ts";
import { money, roundMoney } from "./budgets.ts";
import { setDailyBudget, shares, type UndoStep } from "./entities.ts";
import type { CostWithout } from "./types.ts";

const DAY_MS = 86_400_000;

/** A campaign that can spend money, and what it may still spend. Money is in the campaign's own currency. */
export interface RunningCampaign { id: string; name: string; status: "live" | "paused"; currency: string; total: number; spent: number; perDay: number; daysLeft: number; endsOn: string }

async function look(workspaceId: string, campaignId: string) {
  const db = serviceDb();
  const [campaign, workspace, now, source, rows] = await Promise.all([
    db.from("campaigns").select("id, name, status, currency, total_budget, starts_on, ends_on, launched_at, advanced").eq("id", campaignId).eq("workspace_id", workspaceId).maybeSingle().then(ok),
    db.from("workspaces").select("currency, timezone").eq("id", workspaceId).single().then(must), workspaceNow(workspaceId), sourceFor(workspaceId),
    db.from("budget_allocations").select("platform, daily_budget, audience_groups!inner (status)").eq("campaign_id", campaignId).eq("workspace_id", workspaceId).eq("audience_groups.status", "active").gt("daily_budget", 0).then(must),
  ]);
  if (!campaign?.launched_at || !campaign.ends_on || campaign.total_budget === null || (campaign.status !== "live" && campaign.status !== "paused") || !rows.length) return null;
  const today = dateInZone(now, workspace.timezone);
  const [sum, rate] = await Promise.all([queryMetrics(db, { workspaceId, source, platforms: null, campaigns: [campaignId], group: null, ad: null, goal: null, format: null }, { since: "2000-01-01", until: today }, []), rateOn(workspace.currency, campaign.currency, today)]);
  if (rate === null) return null;
  const byPlatform = new Map<Platform, number>();
  for (const r of rows) byPlatform.set(r.platform as Platform, (byPlatform.get(r.platform as Platform) ?? 0) + Number(r.daily_budget));
  const running: RunningCampaign = {
    id: campaign.id, name: campaign.name, status: campaign.status, currency: campaign.currency, total: Number(campaign.total_budget), spent: roundMoney((sum[0]?.values.spend ?? 0) * rate, campaign.currency),
    perDay: roundMoney([...byPlatform.values()].reduce((a, b) => a + b, 0), campaign.currency), endsOn: campaign.ends_on,
    // A platform spends whole days, so on the last day there is still one to pay for. Before the first day nothing is spent
    daysLeft: Math.max(1, (startOfDay(addDays(campaign.ends_on, 1), workspace.timezone).getTime() - Math.max(now.getTime(), campaign.starts_on ? startOfDay(campaign.starts_on, workspace.timezone).getTime() : 0)) / DAY_MS),
  };
  return { running, byPlatform, now, advanced: asObject(campaign.advanced) };
}

export const runningCampaign = async (workspaceId: string, campaignId: string): Promise<RunningCampaign | null> => (await look(workspaceId, campaignId))?.running ?? null;

/** What a campaign costs a day and in all when a platform on which nothing runs is taken out, next to what it costs now. Money that is spent already stays counted. */
export async function costWithout(workspaceId: string, campaignId: string, platform: Platform): Promise<CostWithout & { /** Null until the first ad is live. */ running: { spent: number; at: string } | null }> {
  const db = serviceDb();
  const [c, zone, now, rows, found] = await Promise.all([
    db.from("campaigns").select("currency, total_budget, starts_on, ends_on").eq("id", campaignId).eq("workspace_id", workspaceId).single().then(must),
    db.from("workspaces").select("timezone").eq("id", workspaceId).single().then(must), workspaceNow(workspaceId),
    db.from("budget_allocations").select("platform, daily_budget, audience_groups!inner (status)").eq("campaign_id", campaignId).eq("workspace_id", workspaceId).eq("audience_groups.status", "active").gt("daily_budget", 0).then(must), look(workspaceId, campaignId),
  ]);
  const daily = (list: typeof rows) => roundMoney(list.reduce((n, r) => n + Number(r.daily_budget), 0), c.currency), perDay = daily(rows.filter((r) => r.platform !== platform));
  const totalNow = c.total_budget === null ? null : Number(c.total_budget), spent = found?.running.spent ?? 0, today = dateInZone(now, zone.timezone), first = c.starts_on && c.starts_on > today ? c.starts_on : today;
  // While nothing is spent today still counts as a whole day, the way the plan counted it
  const days = c.ends_on === null ? null : spent > 0 && found ? found.running.daysLeft : Math.max(1, daysInclusive(first, c.ends_on));
  const total = totalNow === null || days === null || perDay <= 0 ? totalNow : Math.min(totalNow, roundMoney(spent + perDay * days, c.currency));
  return { perDay, total, perDayNow: daily(rows), totalNow, running: found && { spent, at: now.toISOString() } };
}

/** Sets what a running campaign may spend in all. What is left is spread evenly over the days to go, in the same proportions between platforms as now. */
export async function setTotalBudget(i: { workspaceId: string; campaignId: string; total: number; actorId: string | null }): Promise<RunningCampaign> {
  const found = await look(i.workspaceId, i.campaignId);
  if (!found) throw new UserError("Only a running campaign's budget can be changed here.");
  const { running: c, byPlatform, now, advanced } = found, total = roundMoney(i.total, c.currency);
  if (total <= c.spent) throw new UserError(`${money(c.spent, c.currency)} is spent already. Enter more than that, or end the campaign.`, "total");
  const perDay = roundMoney((total - c.spent) / c.daysLeft, c.currency), platforms = [...byPlatform.keys()];
  const daily = shares([...byPlatform.values()], c.perDay, perDay, c.currency), undo: UndoStep[] = [];
  try {
    for (const [n, platform] of platforms.entries()) undo.push(...(await setDailyBudget({ workspaceId: i.workspaceId, campaignId: c.id, platform, groupId: null, dailyBudget: daily[n]!, actor: "user", actorId: i.actorId })).undo);
  } catch (e) {
    // All platforms change or none do
    for (const u of undo.reverse()) if (u.do === "budget") await setDailyBudget({ workspaceId: i.workspaceId, campaignId: c.id, platform: u.platform, groupId: u.groupId, dailyBudget: u.dailyBudget, actor: "system" }).catch((x: unknown) => reportError(x, "publish total budget", { campaignId: c.id }));
    throw e;
  }
  ok(await serviceDb().from("campaigns").update({ total_budget: total, advanced: { ...advanced, budgetFrom: { at: now.toISOString(), spent: c.spent } } as NonNullable<Json> }).eq("id", c.id).eq("workspace_id", i.workspaceId));
  await audit({ workspaceId: i.workspaceId, actor: "user", actorId: i.actorId, action: "budget.total_changed", targetType: "campaign", targetId: c.id, detail: { currency: c.currency, from: c.total, to: total, perDay } });
  return { ...c, total, perDay };
}
