import "server-only";
import { addDays, dateInZone } from "@marketone/core";
import { must, ok, serviceDb } from "@/server/db.ts";
import { progress } from "@/server/progress.ts";
import { reportError } from "@/server/report.ts";
import { runAutopilot } from "@/server/results/auto-apply.ts";
import { reviewBudgets } from "@/server/results/budget.ts";
import { refreshInsights } from "@/server/results/insights.ts";
import { afterPull, finaliseDays, planPull, pullMetrics, runPull, type PullKind } from "@/server/results/pull.ts";
import { closeEndedCampaigns } from "@/server/results/status.ts";
import { isLive, LIVE_REASON } from "./guard.ts";
import { scoreOutcomes } from "./learning.ts";
import { demoSettings } from "./settings.ts";
import { demoDb, demoRpc, type ClockRun } from "./tables.ts";

const DAY = 86_400_000;
/** Results are looked at twice a simulated day. */
const TICKS_A_DAY = 2;
/** People reached takes many report calls, and platforms limit those per minute, so it is refreshed once a simulated week. */
const REACH_EVERY = 7;
/** A purchase can be counted up to a week after the click. */
const LATE_DAYS = 8;

export const ticksFor = (days: number): number => Math.max(1, days * TICKS_A_DAY);
const dayOf = (run: ClockRun): number => Math.min(run.days, Math.ceil(run.tick / TICKS_A_DAY));
export const clockNote = (workspaceId: string, label: string, status: "running" | "done" | "failed" | "info" = "running", detail: { day?: number; days?: number } = {}) =>
  progress({ workspaceId, subject: { type: "demo", id: workspaceId }, step: "clock", label, status, detail });

/** A real account can be connected while days are waiting to play. Its campaigns live in real time. */
const onlySamples = async (workspaceId: string): Promise<boolean> => !(await isLive(must(await serviceDb().from("workspaces").select("*").eq("id", workspaceId).single())));

/** Claims the clock for one run. Null when another run is playing, or when the workspace has a real ad account. */
export async function startClock(i: { workspaceId: string; runId: string; days: number; realSeconds: number; campaignId: string | null }): Promise<ClockRun | null> {
  if (!(await onlySamples(i.workspaceId))) { await clockNote(i.workspaceId, LIVE_REASON, "failed", { days: i.days }); return null; }
  await demoSettings(i.workspaceId);
  return demoRpc(serviceDb(), "demo_clock_start", { p_workspace: i.workspaceId, p_run: i.runId, p_days: i.days, p_seconds: i.realSeconds, p_ticks: ticksFor(i.days), p_campaign: i.campaignId });
}
/** Leaves demo time where it is and lets it pass at its normal pace. */
export const stopClock = (workspaceId: string, status: "paused" | "done" | "failed", runId: string | null = null) => demoRpc(serviceDb(), "demo_clock_stop", { p_workspace: workspaceId, p_status: status, p_run: runId });

/** Campaigns whose numbers can still move: running ones, and finished ones until the last late sale is in. */
export async function movingCampaigns(workspaceId: string, campaignId: string | null, now: Date): Promise<{ id: string; status: string }[]> {
  let q = serviceDb().from("campaigns").select("id, status, ended_at").eq("workspace_id", workspaceId).eq("is_history", false).not("launched_at", "is", null).in("status", ["live", "paused", "publishing", "ended"]).order("launched_at").limit(20);
  if (campaignId) q = q.eq("id", campaignId);
  return must(await q).filter((c) => c.status !== "ended" || (c.ended_at !== null && now.getTime() - Date.parse(c.ended_at) < (LATE_DAYS + 1) * DAY));
}

async function pull(workspaceId: string, campaignIds: string[], kinds: PullKind[], since: string, until: string): Promise<void> {
  const tasks = (await Promise.all(campaignIds.flatMap((campaignId) => kinds.map((kind) => planPull({ workspaceId, campaignId, kind, since, until }))))).flat();
  const settled = await Promise.allSettled(tasks.map(runPull));
  const outcomes = settled.flatMap((s) => (s.status === "fulfilled" ? [s.value] : []));
  // One platform that does not answer is asked again at the next look; none answering means something is wrong
  for (const s of settled) if (s.status === "rejected") reportError(s.reason, "demo clock pull", { workspaceId });
  if (tasks.length && !outcomes.length) throw new Error("No platform answered");
  await afterPull(workspaceId, outcomes);
}

export interface Tick { now: string; day: number; nextInMs: number; last: boolean }
/**
 * Moves the clock to this tick and does everything a real half day would bring: results, findings, scores, Autopilot and campaigns that end.
 * Demo time stands still meanwhile. Null when the run was paused or replaced. Doing the same tick twice changes nothing.
 */
export async function playTick(i: { workspaceId: string; runId: string; tick: number }): Promise<Tick | null> {
  const { workspaceId } = i;
  if (!(await onlySamples(workspaceId))) { await stopClock(workspaceId, "failed", i.runId); await clockNote(workspaceId, LIVE_REASON, "failed"); return null; }
  const run = await demoRpc(serviceDb(), "demo_clock_tick", { p_workspace: workspaceId, p_run: i.runId, p_tick: i.tick });
  if (!run) return null;
  const now = new Date(run.now), day = dayOf(run), newDay = i.tick % TICKS_A_DAY === 0;
  await clockNote(workspaceId, `Day ${day} of ${run.days}`, "running", { day, days: run.days });

  const campaignIds = (await movingCampaigns(workspaceId, run.campaignId, now)).map((c) => c.id);
  if (campaignIds.length) {
    const { timezone } = must(await serviceDb().from("workspaces").select("timezone").eq("id", workspaceId).single());
    const today = dateInZone(now, timezone);
    // Approvals first: an ad only has results from the moment it went live
    await pull(workspaceId, campaignIds, ["status"], today, today);
    await pull(workspaceId, campaignIds, ["daily", ...(newDay && day % REACH_EVERY === 0 ? (["reach"] as const) : [])], addDays(today, -LATE_DAYS), today);
    const closed = await closeEndedCampaigns(workspaceId, campaignIds);
    // Scores, findings and decisions are about whole days. A campaign that has just ended does not wait for one
    if (!newDay && closed.length === 0) return next(run);
    const live = must(await serviceDb().from("campaigns").select("id").in("id", campaignIds).neq("status", "ended")).map((c) => c.id);
    await after(workspaceId, [...campaignIds.flatMap((campaignId) => [() => scoreOutcomes({ workspaceId, campaignId, now }), () => refreshInsights({ workspaceId, campaignId })]), () => finaliseDays(workspaceId)]);
    if (live.length) await after(workspaceId, [async () => { await reviewBudgets({ workspaceId, campaignIds: live }); await runAutopilot({ workspaceId, campaignIds: live }); }]);
  }
  return next(run);

  /** Timed from the start of the run, so a slow half day is caught up later and the run takes as long as was asked for. */
  function next(r: ClockRun & { now: string }): Tick {
    return { now: r.now, day, nextInMs: Math.max(0, Date.parse(r.startedAt) + i.tick * paceOf(r) - Date.now()), last: i.tick >= r.ticks };
  }
}

/** Findings and scores catch up at the next look, so one that fails does not stop the clock. */
async function after(workspaceId: string, jobs: (() => Promise<unknown>)[]): Promise<void> {
  for (const s of await Promise.allSettled(jobs.map((run) => run()))) if (s.status === "rejected") reportError(s.reason, "demo clock", { workspaceId });
}

/** The slower numbers once the run is over, through the normal path, so everything that listens for new results hears about it. */
export async function finishClock(workspaceId: string, campaignId: string | null): Promise<number> {
  const now = new Date(must(await serviceDb().rpc("demo_now", { p_workspace: workspaceId }))), until = now.toISOString().slice(0, 10);
  const campaigns = await movingCampaigns(workspaceId, campaignId, now);
  for (const { id } of campaigns) {
    await Promise.all((["breakdown", "hourly"] as const).map((kind) => pullMetrics({ workspaceId, campaignId: id, kind, since: addDays(until, kind === "hourly" ? -2 : -7), until })));
    await pullMetrics({ workspaceId, campaignId: id, kind: "daily", since: addDays(until, -LATE_DAYS), until });
  }
  return campaigns.length;
}

const paceOf = (run: Pick<ClockRun, "realSeconds" | "ticks">): number => (run.realSeconds * 1000) / run.ticks;

/** Changes the pace of the run that is playing. False when none is. */
export async function setClockPace(workspaceId: string, realSeconds: number): Promise<boolean> {
  for (let n = 0; n < 5; n++) {
    const { run } = await demoSettings(workspaceId);
    if (run?.status !== "playing") return false;
    // Only lands on the row as it was read, so a pause or a tick in between is never undone
    const startedAt = new Date(Date.now() - run.tick * paceOf({ ...run, realSeconds })).toISOString();
    const saved = ok(await demoDb(serviceDb()).from("demo_settings").update({ clock_run: { ...run, realSeconds, startedAt } }).eq("workspace_id", workspaceId).eq("clock_run->>id", run.id).eq("clock_run->>status", "playing").eq("clock_run->>beatAt", run.beatAt).select("workspace_id"));
    if (saved?.length) return true;
  }
  return false;
}
