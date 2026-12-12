import type { InngestFunction } from "inngest";
import { routes } from "@/lib/routes.ts";
import { draftPlan, finishPlan, markPlanFailed } from "@/server/plan/pipeline.ts";
import { inngest, on } from "../client.ts";
import { jobDefaults, onFailed } from "../defaults.ts";

const makePlan = inngest.createFunction(
  {
    id: "campaign-plan", triggers: [on("campaign/plan.requested")], singleton: { key: "event.data.campaignId", mode: "skip" }, ...jobDefaults({ provider: "llm", retries: 2 }),
    onFailure: onFailed("campaign/plan.requested", { step: "ready", title: "Planning your campaign stopped", subject: (d) => ({ type: "campaign", id: d.campaignId }), href: (d) => routes.plan(d.campaignId), mark: markPlanFailed }),
  },
  async ({ event, step }) => {
    const job = { workspaceId: event.data.workspaceId, campaignId: event.data.campaignId };
    const draft = await step.run("draft", () => draftPlan(job));
    if (!draft) return { skipped: true };
    return (await step.run("numbers", () => finishPlan(job, draft))) ?? { skipped: true };
  },
);

export const functions: InngestFunction.Any[] = [makePlan];
