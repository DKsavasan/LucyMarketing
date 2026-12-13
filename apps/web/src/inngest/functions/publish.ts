import { cron, type InngestFunction } from "inngest";
import { routes } from "@/lib/routes.ts";
import { checkHealth, syncWorkspace, watchedWorkspaces } from "@/server/publish/health.ts";
import type { RunRef } from "@/server/publish/ledger.ts";
import { abandonRun, applyFix, dropFix, publishRun, retryRun, type Steps } from "@/server/publish/run.ts";
import { freeStuck } from "@/server/publish/stuck.ts";
import { closeEndedCampaigns } from "@/server/results/status.ts";
import { inngest, on } from "../client.ts";
import { jobDefaults, onFailed, plainMessage } from "../defaults.ts";

const refOf = (d: { workspaceId: string; campaignId: string; runId: string }): RunRef => ({ workspaceId: d.workspaceId, campaignId: d.campaignId, runId: d.runId });
/** Everything a part returns is plain JSON, so what comes back after a replay is what went in. */
const stepsOf = (step: { run: (id: string, fn: () => Promise<unknown>) => Promise<unknown> }): Steps => ({ run: <T>(id: string, fn: () => Promise<T>) => step.run(id, fn) as Promise<T> });
const subject = (d: { campaignId: string }) => ({ type: "campaign" as const, id: d.campaignId });

const publish = inngest.createFunction(
  {
    id: "publish-campaign", name: "Publish a campaign", triggers: [on("campaign/publish.requested")], idempotency: "event.data.runId", ...jobDefaults({ perWorkspace: 20 }),
    onFailure: onFailed("campaign/publish.requested", { step: "publish", title: "Publishing stopped", subject, href: (d) => routes.publish(d.campaignId), mark: (d, message) => abandonRun(refOf(d), message) }),
  },
  ({ event, step }) => publishRun(stepsOf(step), refOf(event.data)),
);

const retry = inngest.createFunction(
  {
    id: "publish-platform-retry", name: "Try one platform again", triggers: [on("publish/platform.retry")], ...jobDefaults({ perWorkspace: 10 }),
    onFailure: onFailed("publish/platform.retry", { step: "publish", title: "Publishing stopped", subject, href: (d) => routes.publish(d.campaignId), mark: (d, message) => abandonRun(refOf(d), message) }),
  },
  ({ event, step }) => retryRun(stepsOf(step), refOf(event.data), event.data.platform),
);

/** One swap at a time per campaign, because each one adds to the same run. */
const fix = inngest.createFunction(
  {
    id: "publish-fix", name: "Swap a rejected ad", triggers: [on("publish/fix.accepted")], retries: 3, concurrency: { limit: 1, key: "event.data.campaignId", scope: "fn" },
    onFailure: async ({ event, error }) => { const d = event.data.event.data; await dropFix(refOf(d), d, plainMessage(error)); },
  },
  ({ event, step }) => applyFix(stepsOf(step), refOf(event.data), event.data),
);

/** Every hour: launches that stopped half way, where live ads stand, campaigns whose last day is over, and connections, payments and pixels that stopped working. */
const hourly = inngest.createFunction(
  { id: "publish-hourly", name: "Check live ads and connections", triggers: [cron("35 * * * *")], retries: 2 },
  async ({ step }) => {
    await step.run("stuck", () => freeStuck());
    const workspaces = await step.run("workspaces", () => watchedWorkspaces());
    const settled = await Promise.allSettled(workspaces.map(async (id) => {
      await step.run(`sync-${id}`, () => syncWorkspace(id));
      await step.run(`ended-${id}`, () => closeEndedCampaigns(id));
      return step.run(`health-${id}`, () => checkHealth(id));
    }));
    return { workspaces: workspaces.length, failed: settled.filter((s) => s.status === "rejected").length };
  },
);

export const functions: InngestFunction.Any[] = [publish, retry, fix, hourly];
