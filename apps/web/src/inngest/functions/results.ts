import { cron, invoke, NonRetriableError, staticSchema, type InngestFunction } from "inngest";
import type { Platform } from "@marketone/core";
import { plainMessage } from "@/inngest/defaults.ts";
import { UserError } from "@/server/errors.ts";
import { applyAction, markFailed, undoAction, undoFailed } from "@/server/results/apply.ts";
import { runAutopilot } from "@/server/results/auto-apply.ts";
import { reviewBudgets } from "@/server/results/budget.ts";
import { refreshInsights } from "@/server/results/insights.ts";
import { afterPull, finaliseDays, planPull, runPull, type PullOutcome, type PullTask } from "@/server/results/pull.ts";
import { hourlyWork, nightlyWork, reachDue } from "@/server/results/schedule.ts";
import { closeEndedCampaigns } from "@/server/results/status.ts";
import { activeWorkspaces } from "@/server/results/targets.ts";
import { groupBy } from "@/server/results/util.ts";
import { inngest, on } from "../client.ts";

const ofWorkspace = "event.data.workspaceId";
const taskId = (t: PullTask, i: number) => `${t.kind}-${t.breakdown ?? t.goal}-${t.since}-${i}`;

type PlatformPull = { workspaceId: string; platform: Platform; tasks: PullTask[] };
/** One platform's share of a pull. Runs on its own so a slow or failing platform never holds the others up, and starts no faster than the platform allows. */
const pullPlatform = inngest.createFunction(
  {
    id: "results-pull-platform", name: "Pull results from one platform", triggers: [invoke(staticSchema<PlatformPull>())], retries: 3,
    concurrency: [{ limit: 4, key: "event.data.workspaceId + event.data.platform", scope: "fn" }, { limit: 12, key: "event.data.platform", scope: "fn" }],
    throttle: { limit: 120, period: "1m", burst: 30, key: "event.data.platform" },
  },
  async ({ event, step }): Promise<{ outcomes: PullOutcome[]; failed: string[] }> => {
    const settled = await Promise.allSettled((event.data.tasks as PullTask[]).map((t, i) => step.run(taskId(t, i), () => runPull(t))));
    return {
      outcomes: settled.flatMap((s) => (s.status === "fulfilled" ? [s.value as PullOutcome] : [])),
      failed: settled.flatMap((s) => (s.status === "rejected" ? [plainMessage(s.reason)] : [])),
    };
  },
);

/** Report calls for every platform side by side, then one rebuild of the totals and one "metrics/updated" for all of them. */
const pull = inngest.createFunction(
  { id: "results-pull", name: "Pull results", triggers: [on("metrics/pull.requested")], retries: 3, concurrency: { limit: 8, key: ofWorkspace } },
  async ({ event, step }) => {
    const input = event.data, { workspaceId } = input;
    const tasks = await step.run("plan", () => planPull(input));
    if (tasks.length === 0) return { rows: 0, platforms: [] as string[], failed: [] as string[] };
    const parts = [...groupBy(tasks as PullTask[], (t) => t.platform)];
    const settled = await Promise.allSettled(parts.map(([platform, own]) => step.invoke(`pull-${platform}`, { function: pullPlatform, data: { workspaceId, platform, tasks: own }, timeout: "30m" })));
    const outcomes = settled.flatMap((s) => (s.status === "fulfilled" ? (s.value as { outcomes: PullOutcome[] }).outcomes : []));
    const updated = await step.run("totals", () => afterPull(workspaceId, outcomes));
    if (updated) await step.sendEvent("tell", { name: "metrics/updated", data: { workspaceId, ...updated } });
    const failed = settled.flatMap((s, i) => (s.status === "rejected" || (s.value as { failed: string[] }).failed.length > 0 ? [parts[i]![0] as string] : []));
    if (outcomes.length === 0 && failed.length === parts.length) throw new NonRetriableError(`No platform answered: ${failed.join(", ")}`);
    return { rows: outcomes.reduce((n, o) => n + o.rows, 0), platforms: parts.map(([p]) => p as string), failed };
  },
);

/** Today and yesterday by day and by hour, and where every live object stands. */
const hourly = inngest.createFunction(
  { id: "results-hourly", name: "Hourly results", triggers: [cron("5 * * * *")], retries: 2 },
  async ({ step }) => {
    const workspaces = await step.run("workspaces", () => activeWorkspaces());
    const work = await Promise.all(workspaces.map((id) => step.run(`work-${id}`, () => hourlyWork(id))));
    const events = work.flat();
    if (events.length) await step.sendEvent("pulls", events.map((data) => ({ name: "metrics/pull.requested", data })));
    await Promise.all(workspaces.map((id) => step.run(`ended-${id}`, () => closeEndedCampaigns(id))));
    return { workspaces: workspaces.length, pulls: events.length };
  },
);

/** Each platform's correction window again, slices for the last week, reach, and closing the days that can no longer change. */
const nightly = inngest.createFunction(
  { id: "results-nightly", name: "Nightly results", triggers: [cron("20 3 * * *")], retries: 2 },
  async ({ step }) => {
    const workspaces = await step.run("workspaces", () => activeWorkspaces());
    const work = await Promise.all(workspaces.map((id) => step.run(`work-${id}`, () => nightlyWork(id))));
    const events = work.flat();
    if (events.length) await step.sendEvent("pulls", events.map((data) => ({ name: "metrics/pull.requested", data })));
    const closed = await Promise.all(workspaces.map((id) => step.run(`finalise-${id}`, () => finaliseDays(id))));
    return { workspaces: workspaces.length, pulls: events.length, finalised: closed.reduce((a, b) => a + b, 0) };
  },
);

/** Reach cannot be added up from days, so it is asked for again once new numbers have settled. */
const reach = inngest.createFunction(
  { id: "results-reach", name: "Refresh reach", triggers: [on("metrics/updated")], retries: 2, debounce: { key: ofWorkspace, period: "10s", timeout: "45s" }, concurrency: { limit: 1, key: ofWorkspace } },
  async ({ event, step }) => {
    const due = await step.run("due", () => reachDue(event.data.workspaceId));
    const settled = await Promise.allSettled([...groupBy(due as PullTask[], (t) => t.platform)].map(([platform, tasks]) => step.invoke(`reach-${platform}`, { function: pullPlatform, data: { workspaceId: event.data.workspaceId, platform, tasks }, timeout: "15m" })));
    return { platforms: settled.length };
  },
);

/** New numbers first become findings, then budget ideas, then whatever Autopilot may do about them. */
const insights = inngest.createFunction(
  { id: "results-insights", name: "Find what the results mean", triggers: [on("metrics/updated")], retries: 3, debounce: { key: "event.data.workspaceId + event.data.campaignIds[0]", period: "3s", timeout: "15s" }, concurrency: { limit: 4, key: ofWorkspace } },
  async ({ event, step }) => {
    const { workspaceId, campaignIds } = event.data;
    await step.run("ended", () => closeEndedCampaigns(workspaceId, campaignIds));
    const settled = await Promise.allSettled(campaignIds.map((campaignId) => step.run(`insights-${campaignId}`, () => refreshInsights({ workspaceId, campaignId }))));
    await step.run("budgets", () => reviewBudgets({ workspaceId, campaignIds }));
    const applied = await step.run("autopilot", () => runAutopilot({ workspaceId, campaignIds }));
    return { campaigns: campaignIds.length, failed: settled.filter((s) => s.status === "rejected").length, autopilot: applied };
  },
);

const budgets = inngest.createFunction(
  { id: "results-budgets", name: "Look for better budgets", triggers: [cron("40 */4 * * *")], retries: 2 },
  async ({ step }) => {
    const workspaces = await step.run("workspaces", () => activeWorkspaces());
    await Promise.all(workspaces.map(async (workspaceId) => {
      await step.run(`review-${workspaceId}`, () => reviewBudgets({ workspaceId }));
      await step.run(`autopilot-${workspaceId}`, () => runAutopilot({ workspaceId }));
    }));
    return { workspaces: workspaces.length };
  },
);

/** One change at a time per workspace, so limits and budgets are always counted from the last one. */
const apply = inngest.createFunction(
  {
    id: "results-action-apply", name: "Apply a suggestion", triggers: [on("action/apply.requested")], retries: 3, concurrency: { limit: 1, key: `"action-" + ${ofWorkspace}`, scope: "env" },
    onFailure: async ({ event, error }) => {
      const { workspaceId, actionId, by } = event.data.event.data as { workspaceId: string; actionId: string; by: "user" | "autopilot" };
      await markFailed({ workspaceId, actionId, by, error });
    },
  },
  async ({ event, step }) => step.run("apply", async () => {
    try { return await applyAction(event.data); }
    catch (e) {
      if (!(e instanceof UserError)) throw e;
      return { status: "failed" as const, message: await markFailed({ ...event.data, error: e }), campaignId: null };
    }
  }),
);

const undo = inngest.createFunction(
  {
    id: "results-action-undo", name: "Undo a change", triggers: [on("action/undo.requested")], retries: 3, concurrency: { limit: 1, key: `"action-" + ${ofWorkspace}`, scope: "env" },
    onFailure: async ({ event, error }) => { await undoFailed({ ...(event.data.event.data as { workspaceId: string; actionId: string }), error }); },
  },
  async ({ event, step }) => step.run("undo", async () => {
    try { return await undoAction(event.data); }
    catch (e) {
      if (!(e instanceof UserError)) throw e;
      return { status: "failed" as const, message: await undoFailed({ ...event.data, error: e }), campaignId: null };
    }
  }),
);

export const functions: InngestFunction.Any[] = [pull, pullPlatform, hourly, nightly, reach, insights, budgets, apply, undo];
