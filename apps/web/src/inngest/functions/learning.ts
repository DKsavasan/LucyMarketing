import { cron, type InngestFunction } from "inngest";
import { workspaceNow } from "@/server/clock.ts";
import { deliverDigest, digestsDue, draftNext, writeDigest } from "@/server/learning/digest.ts";
import { finalScores, finishReview, gradePanel, writeLessons } from "@/server/learning/review.ts";
import { dailyWork, scoreCampaigns } from "@/server/learning/schedule.ts";
import { reportError } from "@/server/report.ts";
import { activeWorkspaces } from "@/server/results/targets.ts";
import { routes } from "@/lib/routes.ts";
import { inngest, on } from "../client.ts";
import { jobDefaults, onFailed } from "../defaults.ts";

const ofWorkspace = "event.data.workspaceId";

/** Looks back at a finished campaign: final scores, how good the test audience was, what to remember. */
const campaignEnded = inngest.createFunction(
  {
    id: "learning-campaign-ended", name: "Learn from a finished campaign", triggers: [on("campaign/ended")], ...jobDefaults({ provider: "llm", perWorkspace: 4 }),
    onFailure: onFailed("campaign/ended", { step: "learn", title: "We could not finish looking back at this campaign", subject: (d) => ({ type: "campaign", id: d.campaignId }), href: () => routes.learning }),
  },
  async ({ event, step }) => {
    const r = event.data, at = async () => workspaceNow(r.workspaceId);
    await step.run("scores", async () => finalScores(r, await at()));
    // The graph may be away for a while. Lessons come from the database, so they do not wait for it, and the daily run grades what is left
    const [grade, lessons] = await Promise.all([
      step.run("grade", async () => gradePanel(r, await at())).catch((e: unknown) => { reportError(e, "judge grade", { campaignId: r.campaignId }); return null; }),
      step.run("lessons", async () => writeLessons(r, await at())),
    ]);
    await step.run("finish", async () => finishReview(r, await at(), { lessons, graded: grade !== null }));
    return { grade, kept: lessons.kept, refused: lessons.refused };
  },
);

const scores = inngest.createFunction(
  { id: "learning-scores", name: "Score ads at each checkpoint", triggers: [on("metrics/updated")], retries: 3, debounce: { key: "event.data.workspaceId + event.data.campaignIds[0]", period: "5s", timeout: "30s" }, concurrency: { limit: 2, key: ofWorkspace } },
  async ({ event, step }) => step.run("score", () => scoreCampaigns(event.data)),
);

const daily = inngest.createFunction(
  { id: "learning-daily", name: "Daily learning", triggers: [cron("50 4 * * *")], retries: 2 },
  async ({ step }) => {
    const workspaces = await step.run("workspaces", () => activeWorkspaces()), today = await step.run("day", () => new Date().toISOString().slice(0, 10));
    const settled = await Promise.allSettled(workspaces.map((id) => step.run(`work-${id}`, () => dailyWork(id))));
    const ended = settled.flatMap((s, n) => (s.status === "fulfilled" ? s.value.ended.map((campaignId) => ({ name: "campaign/ended" as const, data: { workspaceId: workspaces[n]!, campaignId }, id: `campaign-ended-${campaignId}-again-${today}` })) : []));
    if (ended.length) await step.sendEvent("look-back", ended);
    return { workspaces: workspaces.length, again: ended.length };
  },
);

const weekly = inngest.createFunction(
  { id: "learning-weekly", name: "Weekly summaries", triggers: [cron("2 * * * *")], retries: 2 },
  async ({ step }) => {
    const due = await step.run("due", () => digestsDue());
    if (due.length) await step.sendEvent("write", due.map((d) => ({ name: "digest/requested" as const, data: { workspaceId: d.workspaceId, brandId: d.brandId }, id: d.key })));
    return { due: due.length };
  },
);

const digest = inngest.createFunction(
  { id: "learning-digest", name: "Write the weekly summary", triggers: [on("digest/requested")], ...jobDefaults({ provider: "llm", perWorkspace: 2 }), singleton: { key: "event.data.brandId", mode: "skip" },
    onFailure: onFailed("digest/requested", { step: "digest", title: "We could not write your weekly summary", subject: (d) => ({ type: "brand", id: d.brandId }), href: () => routes.learning }) },
  async ({ event, step }) => {
    const { workspaceId, brandId } = event.data;
    const made = await step.run("write", () => writeDigest({ workspaceId, brandId }));
    if (!made) return { written: false };
    const i = { workspaceId, digestId: made.digestId };
    const draft = await step.run("draft", () => draftNext(i)).catch((e: unknown) => { reportError(e, "digest draft", { workspaceId }); return { campaignId: null }; });
    const { emailed } = await step.run("deliver", () => deliverDigest(i));
    return { written: true, digestId: made.digestId, draft: draft.campaignId, emailed };
  },
);

export const functions: InngestFunction.Any[] = [campaignEnded, scores, daily, weekly, digest];
