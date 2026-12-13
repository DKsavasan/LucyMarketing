import "server-only";
import { ActionPayload, AutopilotSettings, formatMoney, type Platform } from "@marketone/core";
import type { Row } from "@marketone/core/db";
import { send } from "@/inngest/client.ts";
import { plainMessage } from "@/inngest/defaults.ts";
import { routes } from "@/lib/routes.ts";
import { audit } from "@/server/audit.ts";
import { workspaceNow } from "@/server/clock.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { UserError } from "@/server/errors.ts";
import { notify } from "@/server/notify.ts";
import { reportError } from "@/server/report.ts";
import { setAdPaused, setDailyBudget } from "@/server/publish/entities.ts";
import { autopilotRefusal, usedToday } from "./autopilot.ts";
import { allocationsOf, type ActionPlan, type Ctx } from "./action-plan.ts";
import { changeBudget } from "./budget-math.ts";
import { accountMinimum } from "./minimums.ts";
import { rateOn, workspaceRow } from "./reference.ts";
import { planMerge, planSplit, startSplit } from "./regroup.ts";
import { asJson, sum } from "./util.ts";
import { dropSpendingPlan, startSpendingPlan } from "./spending-plan.ts";
import { readUndo, type UndoStep } from "./undo.ts";
import { z } from "zod";

export type Actor = "user" | "autopilot" | "system";
type ActionRow = Row<"suggested_actions">;

/**
 * What an action will do, worked out once and saved before anything is sent: final budgets and on/off states, not differences.
 * A retry repeats the same final values, so nothing is ever moved twice.
 */
const Plan = z.object({ forward: z.array(z.unknown()), steps: z.array(z.unknown()), note: z.string().optional() });

/** Platforms where this ad is switched on now, or switched off now. */
async function platformsOf(ctx: Ctx, adId: string, wanted: Platform[] | null | undefined, paused: boolean): Promise<Platform[]> {
  const rows = must(await serviceDb().from("platform_entities").select("platform, plain_status").eq("workspace_id", ctx.workspaceId).eq("ad_id", adId).eq("level", "ad"));
  return [...new Set(rows.filter((r) => (paused ? r.plain_status === "paused" : !["paused", "rejected", "ended", "error"].includes(r.plain_status)) && (!wanted?.length || wanted.includes(r.platform as Platform))).map((r) => r.platform as Platform))];
}

async function toCampaignCurrency(ctx: Ctx, amount: number, date: string): Promise<number> {
  const rate = await rateOn(ctx.currency, ctx.campaignCurrency, date);
  if (rate === null) throw new UserError(`There is no exchange rate from ${ctx.currency} to ${ctx.campaignCurrency}, so the budget was left as it is.`);
  return amount * rate;
}

export async function planAction(ctx: Ctx, payload: ActionPayload): Promise<ActionPlan> {
  const none: ActionPlan = { forward: [], steps: [] };
  switch (payload.type) {
    case "move_budget": {
      const rows = await allocationsOf(ctx.campaignId), today = (await workspaceNow(ctx.workspaceId)).toISOString().slice(0, 10);
      const amount = await toCampaignCurrency(ctx, payload.amountPerDay, today);
      const change = async (side: { platform: Platform; groupId?: string | null }, delta: number) => changeBudget(rows, { ...side, delta, currency: ctx.campaignCurrency, minPerGroup: delta < 0 ? await accountMinimum(ctx.workspaceId, side.platform, ctx.campaignCurrency, today) : 0 });
      const down = await change(payload.from, -amount), up = await change(payload.to, amount);
      if (!down || !up) throw new UserError(`The budgets have changed since this was suggested, so ${formatMoney(payload.amountPerDay, ctx.currency)} a day can no longer be moved.`);
      return both(ctx, [...down, ...up]);
    }
    case "set_budget": {
      const rows = await allocationsOf(ctx.campaignId), today = (await workspaceNow(ctx.workspaceId)).toISOString().slice(0, 10);
      const target = await toCampaignCurrency(ctx, payload.dailyBudget, today);
      const now = sum(rows.filter((r) => r.platform === payload.platform && (!payload.groupId || r.groupId === payload.groupId)).map((r) => r.daily));
      const changes = changeBudget(rows, { platform: payload.platform, groupId: payload.groupId, delta: target - now, currency: ctx.campaignCurrency, minPerGroup: await accountMinimum(ctx.workspaceId, payload.platform, ctx.campaignCurrency, today) });
      if (!changes) throw new UserError(`That budget is below what ${payload.platform} accepts for each audience.`);
      return both(ctx, changes);
    }
    case "pause_ad":
    case "resume_ad": {
      const pausing = payload.type === "pause_ad";
      const platforms = await platformsOf(ctx, payload.adId, payload.platforms, !pausing);
      if (platforms.length === 0) throw new UserError(pausing ? "This ad is already off." : "This ad is already on, or a platform has not approved it.");
      return { forward: [{ do: "pause", adId: payload.adId, platforms, paused: pausing }], steps: [{ do: "pause", adId: payload.adId, platforms, paused: !pausing }] };
    }
    case "merge_groups": return planMerge(ctx, payload.groupIds);
    case "split_audience": return planSplit(ctx, payload);
    default: return none;
  }
}

const both = (ctx: Ctx, changes: { groupId: string; platform: Platform; from: number; to: number }[]): ActionPlan => {
  const step = (c: (typeof changes)[number], dailyBudget: number): UndoStep => ({ do: "budget", campaignId: ctx.campaignId, platform: c.platform, groupId: c.groupId, dailyBudget });
  return { forward: changes.map((c) => step(c, c.to)), steps: changes.map((c) => step(c, c.from)) };
};

/** Cuts come first, so the total never goes over what was agreed while a move is under way. */
async function inOrder(ctx: Ctx, steps: UndoStep[]): Promise<UndoStep[]> {
  const current = new Map((await allocationsOf(ctx.campaignId)).map((a) => [`${a.groupId}|${a.platform}`, a.daily]));
  const order = (s: UndoStep) => (s.do === "budget" ? (s.dailyBudget <= (current.get(`${s.groupId}|${s.platform}`) ?? 0) ? 0 : 2) : 1);
  return [...steps].sort((a, b) => order(a) - order(b));
}
async function runStep(ctx: Ctx, s: UndoStep, actor: Actor): Promise<void> {
  if (s.do === "budget") await setDailyBudget({ workspaceId: ctx.workspaceId, campaignId: s.campaignId, platform: s.platform, groupId: s.groupId, dailyBudget: s.dailyBudget, actor });
  else if (s.do === "pause") await setAdPaused({ workspaceId: ctx.workspaceId, adId: s.adId, platforms: s.platforms, paused: s.paused, actor });
  else {
    ok(await serviceDb().from("audience_groups").update({ status: s.status }).eq("workspace_id", ctx.workspaceId).eq("id", s.groupId));
    for (const a of s.allocations ?? []) ok(await serviceDb().from("budget_allocations").update({ daily_budget: a.daily }).eq("workspace_id", ctx.workspaceId).eq("group_id", s.groupId).eq("platform", a.platform));
  }
}
async function runSteps(ctx: Ctx, steps: UndoStep[], actor: Actor): Promise<void> {
  for (const s of await inOrder(ctx, steps)) await runStep(ctx, s, actor);
}

/** Puts back everything it can, so one platform that refuses never keeps the others from being restored. True when nothing of the change is left. */
async function putBack(ctx: Ctx, steps: UndoStep[]): Promise<boolean> {
  let clean = true;
  for (const s of await inOrder(ctx, steps)) {
    try { await runStep(ctx, s, "system"); }
    catch (e) { if (await isBack(ctx, s)) continue; clean = false; reportError(e, "put back a failed action", { workspaceId: ctx.workspaceId }); }
  }
  return clean;
}
/** A platform that never took the change also refuses to take it back, and then there is nothing wrong. */
async function isBack(ctx: Ctx, s: UndoStep): Promise<boolean> {
  if (s.do === "group_status") return false;
  const db = serviceDb();
  if (s.do === "pause") return !must(await db.from("platform_entities").select("platform, plain_status").eq("workspace_id", ctx.workspaceId).eq("ad_id", s.adId).eq("level", "ad").in("platform", s.platforms)).some((r) => (r.plain_status === "paused") !== s.paused && !["rejected", "ended", "error"].includes(r.plain_status));
  const [allocations, entities] = await Promise.all([
    allocationsOf(ctx.campaignId),
    db.from("platform_entities").select("daily_budget, ad_connections!inner (currency)").eq("workspace_id", ctx.workspaceId).eq("group_id", s.groupId).eq("platform", s.platform).eq("level", "group").not("daily_budget", "is", null).then(must),
  ]);
  if (Math.abs((allocations.find((a) => a.groupId === s.groupId && a.platform === s.platform)?.daily ?? 0) - s.dailyBudget) > 0.01) return false;
  if (entities.length === 0) return true;
  const rate = await rateOn(ctx.campaignCurrency, entities[0]!.ad_connections.currency, (await workspaceNow(ctx.workspaceId)).toISOString().slice(0, 10));
  // An audience can be split into parts on a platform; together they hold its budget. Rates move a little from day to day
  return rate !== null && Math.abs(sum(entities.map((e) => Number(e.daily_budget))) - s.dailyBudget * rate) <= s.dailyBudget * rate * 0.02;
}

/** Work that other pipelines do. Each event carries an id made from the action, so a retry never asks twice. */
async function startWork(ctx: Ctx, payload: ActionPayload, plan: ActionPlan): Promise<void> {
  const base = { workspaceId: ctx.workspaceId, campaignId: ctx.campaignId }, id = `action-${ctx.actionId}`;
  switch (payload.type) {
    case "make_variants": return send("ad/variants.requested", { ...base, adId: payload.adId, count: payload.count, instruction: payload.instruction }, { id });
    case "refresh_creative": return send("ad/regenerate.requested", { ...base, adId: payload.adId, instruction: payload.instruction, asNewVersion: true }, { id });
    case "regenerate_hook": return send("ad/regenerate.requested", { ...base, adId: payload.adId, hookOnly: true, asNewVersion: true }, { id });
    case "split_audience": return startSplit(ctx, payload, plan.forward.flatMap((s) => (s.do === "group_status" ? (s.allocations ?? []) : [])));
    case "swap_ad": {
      const run = ok(await serviceDb().from("publish_runs").select("id").eq("workspace_id", ctx.workspaceId).eq("campaign_id", ctx.campaignId).contains("ad_ids", [payload.rejectedAdId]).order("started_at", { ascending: false }).limit(1).maybeSingle());
      if (!run) throw new UserError("That ad has not been published yet, so there is nothing to swap.");
      return send("publish/fix.accepted", { ...base, runId: run.id, platform: payload.platform, rejectedAdId: payload.rejectedAdId, replacementAdId: payload.replacementAdId }, { id });
    }
    default: return;
  }
}

async function contextFor(row: ActionRow): Promise<Ctx> {
  const db = serviceDb();
  const [workspace, campaign] = await Promise.all([
    workspaceRow(db, row.workspace_id),
    row.campaign_id ? db.from("campaigns").select("id, currency").eq("workspace_id", row.workspace_id).eq("id", row.campaign_id).maybeSingle().then(ok) : Promise.resolve(null),
  ]);
  return { workspaceId: row.workspace_id, currency: workspace.currency, campaignId: campaign?.id ?? "", campaignCurrency: campaign?.currency ?? workspace.currency, actionId: row.id };
}

const read = async (workspaceId: string, actionId: string): Promise<ActionRow> => must(await serviceDb().from("suggested_actions").select("*").eq("workspace_id", workspaceId).eq("id", actionId).maybeSingle());
export type ApplyResult = { status: "applied" | "skipped" | "failed"; message: string | null; campaignId: string | null };

/** Runs one suggestion. Safe to call again: a finished one is left alone and an interrupted one carries on with the same plan. */
export async function applyAction(i: { workspaceId: string; actionId: string; by: "user" | "autopilot" }): Promise<ApplyResult> {
  const db = serviceDb();
  const row = await read(i.workspaceId, i.actionId);
  const result = (status: ApplyResult["status"], message: string | null = null): ApplyResult => ({ status, message, campaignId: row.campaign_id });
  if (row.status !== "proposed" && row.status !== "applying") return result("skipped", "This has already been dealt with.");
  // Somebody tapped the button while Autopilot was waiting its turn: their request carries on, this one stops
  if (i.by === "autopilot" && row.status === "applying" && row.applied_by !== "autopilot") return result("skipped", "Somebody is already doing this.");
  const payload = ActionPayload.parse(row.payload);
  const ctx = await contextFor(row);
  if (i.by === "autopilot" && row.undo === null) {
    const workspace = await workspaceRow(db, i.workspaceId), now = await workspaceNow(i.workspaceId);
    const refusal = autopilotRefusal(AutopilotSettings.parse(workspace.autopilot), payload, await usedToday(workspace, now));
    if (refusal) {
      ok(await db.from("suggested_actions").update({ status: "proposed", applied_by: null }).eq("id", row.id).eq("status", "applying"));
      return result("skipped", refusal);
    }
  }
  const saved = Plan.safeParse(row.undo);
  const plan = saved.success && row.status === "applying" ? (saved.data as ActionPlan) : await planAction(ctx, payload);
  const claimed = must(await db.from("suggested_actions").update({ status: "applying", applied_by: i.by, undo: asJson(plan) }).eq("id", row.id).in("status", ["proposed", "applying"]).select("id"));
  if (claimed.length === 0) return result("skipped", "This has already been dealt with.");

  await runSteps(ctx, plan.forward, i.by);
  if (payload.type === "set_budget") await startSpendingPlan({ workspaceId: i.workspaceId, campaignId: ctx.campaignId, changeId: row.id });
  await startWork(ctx, payload, plan);

  const now = await workspaceNow(i.workspaceId);
  ok(await db.from("suggested_actions").update({ status: "applied", applied_at: now.toISOString(), error: null }).eq("id", row.id));
  if (row.insight_id) ok(await db.from("insights").update({ status: "acted" }).eq("id", row.insight_id).eq("status", "open"));
  await audit({ workspaceId: i.workspaceId, actor: i.by, actorId: i.by === "user" ? row.applied_user : null, action: "results.action_applied", targetType: "action", targetId: row.id, detail: asJson({ label: row.label, type: payload.type, plan }) });
  if (i.by === "autopilot") {
    await notify({
      workspaceId: i.workspaceId, kind: "autopilot", title: `Autopilot: ${row.label}`, body: [row.reason, readUndo(plan) ? "Open it to undo." : null].filter(Boolean).join(" "),
      href: `${row.campaign_id ? routes.campaignResults(row.campaign_id) : `${routes.results}?`}${row.campaign_id ? "&" : ""}change=${row.id}`, dedupeKey: `autopilot:${row.id}`,
    });
  }
  return result("applied");
}

/** Everything the action changed, put back in one go. New ads it asked for stay in the campaign, waiting for review. */
export async function undoAction(i: { workspaceId: string; actionId: string; actorId?: string | null }): Promise<ApplyResult> {
  const db = serviceDb();
  const row = await read(i.workspaceId, i.actionId);
  const result = (status: ApplyResult["status"], message: string | null = null): ApplyResult => ({ status, message, campaignId: row.campaign_id });
  if (row.status === "undone") return result("skipped", "This has already been undone.");
  const undo = readUndo(row.undo);
  if (row.status !== "applied" || !undo) return result("skipped", "There is nothing to undo here.");
  const ctx = await contextFor(row);
  await runSteps(ctx, undo.steps, "user");
  await dropSpendingPlan({ workspaceId: i.workspaceId, campaignId: ctx.campaignId, changeId: row.id });
  ok(await db.from("suggested_actions").update({ status: "undone", undone_at: (await workspaceNow(i.workspaceId)).toISOString() }).eq("id", row.id).eq("status", "applied"));
  await audit({ workspaceId: i.workspaceId, actor: "user", actorId: i.actorId ?? null, action: "results.action_undone", targetType: "action", targetId: row.id, detail: asJson({ label: row.label, steps: undo.steps }) });
  return { status: "applied", message: null, campaignId: row.campaign_id };
}

/**
 * Records a failure in words a person can act on, after putting back whatever had already been changed, so nothing is left half done.
 * Autopilot failures are announced too, because nobody was watching.
 */
export async function markFailed(i: { workspaceId: string; actionId: string; by: "user" | "autopilot"; error: unknown }): Promise<string> {
  let message = i.error instanceof UserError ? i.error.message : plainMessage(i.error);
  const current = await read(i.workspaceId, i.actionId);
  if (current.status !== "applying") return message;
  const undo = readUndo(current.undo);
  const ctx = await contextFor(current), reverted = undo ? await putBack(ctx, undo.steps) : true;
  if (reverted && ctx.campaignId) await dropSpendingPlan({ workspaceId: i.workspaceId, campaignId: ctx.campaignId, changeId: i.actionId }).catch((e: unknown) => reportError(e, "put back a failed action", { workspaceId: i.workspaceId }));
  if (!reverted) message += " Part of the change is still in place. Check the budgets and ads of this campaign.";
  const rows = must(await serviceDb().from("suggested_actions").update({ status: "failed", error: message, ...(reverted ? { undo: null } : {}) }).eq("workspace_id", i.workspaceId).eq("id", i.actionId).eq("status", "applying").select("label, campaign_id"));
  const row = rows[0];
  if (row) {
    await audit({ workspaceId: i.workspaceId, actor: i.by, action: "results.action_failed", targetType: "action", targetId: i.actionId, detail: { message } });
    await notify({ workspaceId: i.workspaceId, kind: "action_failed", title: `This did not work: ${row.label}`, body: message, href: row.campaign_id ? routes.campaignResults(row.campaign_id) : routes.results, dedupeKey: `action-failed:${i.actionId}` });
  }
  return message;
}

/** The change is still in place after a failed undo, so the person is told and can try again. */
export async function undoFailed(i: { workspaceId: string; actionId: string; error: unknown }): Promise<string> {
  const row = await read(i.workspaceId, i.actionId), message = i.error instanceof UserError ? i.error.message : plainMessage(i.error);
  await audit({ workspaceId: i.workspaceId, actor: "system", action: "results.undo_failed", targetType: "action", targetId: i.actionId, detail: { message } });
  await notify({ workspaceId: i.workspaceId, kind: "action_failed", title: `This could not be undone: ${row.label}`, body: message, href: row.campaign_id ? routes.campaignResults(row.campaign_id) : routes.results });
  return message;
}
