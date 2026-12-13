import type { InngestFunction } from "inngest";
import { routes } from "@/lib/routes.ts";
import { plansWithout } from "@/server/demo/after-examples.ts";
import { clockNote, finishClock, playTick, startClock, stopClock, ticksFor } from "@/server/demo/clock.ts";
import { finishHistory, historyNote, historyWanted, pullHistory, pullHistoryDetails, readyForHistory, writeHistory } from "@/server/demo/history.ts";
import { pictureHistory, rememberHistory, unpictured } from "@/server/demo/history-pictures.ts";
import { askForHistory, clearFiles, refreshMemory } from "@/server/demo/reset.ts";
import { inngest, on } from "../client.ts";
import { jobDefaults, onFailed } from "../defaults.ts";

const WAITS = 20;
/** Accounts connected after the first ones get their part of the past too. */
const LATER = ["1m", "3m", "6m", "15m"] as const;

/**
 * Past campaigns for an established sample account. Waits a moment first, because people connect several accounts in a row. A new request takes
 * over from one still running, which is safe because every step writes the same rows again.
 */
const history = inngest.createFunction(
  {
    id: "demo-history", name: "Add past campaigns", triggers: [on("demo/history.requested")], ...jobDefaults({ perWorkspace: 8, retries: 2 }), singleton: { key: "event.data.workspaceId", mode: "cancel" },
    onFailure: onFailed("demo/history.requested", { step: "history", title: "Past campaigns could not be added", subject: (d) => ({ type: "demo", id: d.workspaceId }), href: () => routes.results }),
  },
  async ({ event, step }) => {
    const { workspaceId, brandId } = event.data;
    const draw = (round: string, ids: string[]) => Promise.all(ids.map((campaignId) => step.run(`pictures-${round}-${campaignId}`, () => pictureHistory({ workspaceId, campaignId }))));
    // An earlier run that was replaced may have left some ads without a picture
    await draw("left", await step.run("pictures-left", () => unpictured(workspaceId)));
    let last = "";
    for (let n = 0; n < WAITS; n++) {
      const seen = await step.run(`ready-${n}`, () => readyForHistory(workspaceId, brandId));
      if (!seen) return { campaigns: 0 };
      if (seen.ready && seen.accounts === last) break;
      last = seen.accounts;
      await step.sleep(`wait-${n}`, "8s");
    }
    const add = async (round: string) => {
      // Somebody may have removed the examples while this was waiting
      const work = await step.run(`write-${round}`, async () => ((await historyWanted(workspaceId)) ? writeHistory({ workspaceId, brandId }) : null));
      if (!work) return 0;
      await step.run(`note-${round}`, () => historyNote(workspaceId, "running", "Adding past campaigns to your sample account"));
      const pulls = work.campaigns.map((c) => ({ workspaceId, campaignId: c.id, since: c.since, until: c.until }));
      // Results are ready well before the pictures, and nobody has to wait for those
      const pictures = draw(round, work.campaigns.map((c) => c.id));
      pictures.catch(() => undefined); // Awaited below, after the results
      await Promise.all(pulls.flatMap((p) => [step.run(`results-${round}-${p.campaignId}`, () => pullHistory(p)), step.run(`recipes-${round}-${p.campaignId}`, () => rememberHistory(p))]));
      await step.run(`finish-${round}`, async () => { await finishHistory(workspaceId, work); await historyNote(workspaceId, "done", `${work.campaigns.length} past campaigns added`); });
      await Promise.all([pictures, ...pulls.map((p) => step.run(`details-${round}-${p.campaignId}`, () => pullHistoryDetails(p)))]);
      return work.campaigns.length;
    };
    const campaigns = await add("first");
    if (campaigns) for (const gap of LATER) { await step.sleep(`later-${gap}`, gap); await add(gap); }
    return { campaigns };
  },
);

/** The fast clock: one step per simulated half day. A second run cannot start while one plays, and a paused one stops at its next step. */
const clock = inngest.createFunction(
  {
    id: "demo-clock", name: "Play simulated days", triggers: [on("demo/clock.started")], ...jobDefaults({ perWorkspace: 2, retries: 3 }),
    onFailure: onFailed("demo/clock.started", { step: "clock", title: "The demo clock stopped", subject: (d) => ({ type: "demo", id: d.workspaceId }), href: () => routes.results, mark: async (d) => void (await stopClock(d.workspaceId, "failed")) }),
  },
  async ({ event, step, runId }) => {
    const { workspaceId, days, realSeconds } = event.data, campaignId = event.data.campaignId ?? null;
    const run = await step.run("start", () => startClock({ workspaceId, runId, days, realSeconds, campaignId }));
    if (!run) return { played: 0 };
    let day = 0;
    for (let tick = 1; tick <= ticksFor(days); tick++) {
      const done = await step.run(`tick-${tick}`, () => playTick({ workspaceId, runId, tick }));
      if (!done) return { played: day, paused: true };
      day = done.day;
      if (!done.last && done.nextInMs > 0) await step.sleep(`until-${tick + 1}`, Math.ceil(done.nextInMs));
    }
    await step.run("stop", () => stopClock(workspaceId, "done", runId));
    await step.run("note", () => clockNote(workspaceId, `${days} ${days === 1 ? "day" : "days"} played`, "done", { day: days, days }));
    await step.run("finish", () => finishClock(workspaceId, campaignId));
    return { played: days };
  },
);

/** After a reset, and after the examples were removed. The rows are gone already. This clears what they left behind in memory and storage, then brings the past back if somebody had asked for one. */
const reset = inngest.createFunction(
  {
    id: "demo-reset", name: "Finish a demo reset", triggers: [on("demo/reset.requested")], ...jobDefaults({ perWorkspace: 2, retries: 3 }),
    onFailure: onFailed("demo/reset.requested", { step: "reset", title: "Some files of removed ads could not be cleared", subject: (d) => ({ type: "demo", id: d.workspaceId }), href: () => routes.campaigns }),
  },
  async ({ event, step, runId }) => {
    const { workspaceId } = event.data;
    // Anything on its way to the memory when the rows went arrives first, so it is cleared as well
    await step.sleep("settle", "3s");
    await step.run("plans", () => plansWithout(workspaceId, []));
    const settled = await Promise.allSettled([step.run("memory", () => refreshMemory(workspaceId)), step.run("files", () => clearFiles(workspaceId))]);
    await step.run("history", () => askForHistory(workspaceId, runId));
    for (const s of settled) if (s.status === "rejected") throw s.reason;
    return { files: settled[1].status === "fulfilled" ? settled[1].value : 0 };
  },
);

export const functions: InngestFunction.Any[] = [history, clock, reset];
