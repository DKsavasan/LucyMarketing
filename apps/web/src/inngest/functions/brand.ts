import { cron, type GetStepTools, type InngestFunction } from "inngest";
import { EVENTS } from "@marketone/core";
import { routes } from "@/lib/routes.ts";
import { readCompetitorSafely } from "@/server/brand/read-competitor.ts";
import { claimDueRefreshes, markScanFailed } from "@/server/brand/refresh.ts";
import { markUnread } from "@/server/brand/competitors.ts";
import { mapMarket, writeMarketMap } from "@/server/brand/market.ts";
import { scanBrand } from "@/server/brand/scan.ts";
import type { CompetitorRead, Steps } from "@/server/brand/steps.ts";
import { jobDefaults, onFailed } from "../defaults.ts";
import { inngest, on } from "../client.ts";

type Tools = { step: GetStepTools<typeof inngest>; group: { parallel: <T>(o: { mode: "race" }, fn: () => Promise<T>) => Promise<T> } };

const competitorRead = inngest.createFunction(
  {
    id: "brand-competitor-read", triggers: [on("competitor/added")], ...jobDefaults({ provider: "firecrawl", perWorkspace: 6, retries: 2 }),
    onFailure: onFailed("competitor/added", { step: "competitor", title: "A competitor could not be read", subject: (d) => ({ type: "brand", id: d.brandId }), href: () => routes.market, mark: (d, message) => markUnread(d, message) }),
  },
  async ({ event, step }) => {
    const { workspaceId, brandId, competitorId } = event.data;
    const job = { workspaceId, brandId, competitorId };
    const read = await step.run("read", () => readCompetitorSafely(job));
    // The market job compares everyone at the end. One added later is compared here.
    if (read.ok && String(event.name) === "competitor/added") await step.run("compare", () => writeMarketMap(job));
    return read;
  },
);

/** The brand jobs written against Inngest, so every step is kept, retried on its own and never paid for twice. */
function durable({ step, group }: Tools): Steps {
  return {
    run: (id, fn) => step.run(id, fn) as Promise<never>,
    pause: (id, ms) => step.sleep(id, ms),
    batchMessage: async (id, jobId, ms) => {
      if (!/^[\w-]+$/.test(jobId)) return false;
      const got = await step.waitForEvent(id, { event: on("firecrawl/webhook.received"), timeout: ms, if: `async.data.jobId == '${jobId}' && async.data.type == 'batch_scrape.completed'` });
      return got !== null;
    },
    // Without this, parallel steps wait for each other at every stage and the card would come after the slowest page
    sideBySide: (fn) => group.parallel({ mode: "race" }, fn),
    send: async (id, name, data) => { await step.sendEvent(id, { name, data: EVENTS[name].parse(data) as Record<string, unknown> }); },
    readCompetitor: (id, job) => step.invoke(id, { function: competitorRead, data: job, timeout: "4m" }) as Promise<CompetitorRead>,
  };
}

const scan = inngest.createFunction(
  {
    id: "brand-scan", triggers: [on("brand/scan.requested")], singleton: { key: "event.data.brandId", mode: "skip" }, ...jobDefaults({ provider: "firecrawl", perWorkspace: 20, retries: 2 }),
    onFailure: onFailed("brand/scan.requested", { step: "scan", title: "Reading your website stopped", subject: (d) => ({ type: "brand", id: d.brandId }), href: () => routes.brand, mark: markScanFailed }),
  },
  async ({ event, step, group }) => {
    const { workspaceId, brandId, url, refresh } = event.data;
    return scanBrand({ workspaceId, brandId, url, refresh }, durable({ step, group } as unknown as Tools));
  },
);

const market = inngest.createFunction(
  {
    id: "brand-market", triggers: [on("brand/market.requested")], singleton: { key: "event.data.brandId", mode: "skip" }, ...jobDefaults({ provider: "llm", perWorkspace: 10, retries: 2 }),
    onFailure: onFailed("brand/market.requested", { step: "market", title: "Mapping your market stopped", subject: (d) => ({ type: "brand", id: d.brandId }), href: () => routes.market }),
  },
  async ({ event, step, group }) => {
    const { workspaceId, brandId } = event.data;
    return mapMarket({ workspaceId, brandId }, durable({ step, group } as unknown as Tools));
  },
);

/** Each brand is read again a week after its last reading. Looking every hour spreads the work over the week. */
const refresh = inngest.createFunction(
  { id: "brand-weekly-refresh", triggers: [cron("17 * * * *")], ...jobDefaults({ perWorkspace: null, retries: 2 }) },
  async ({ step }) => {
    const due = await step.run("claim", () => claimDueRefreshes(new Date()));
    if (due.length) await step.sendEvent("scan", due.map((b) => ({ name: "brand/scan.requested", data: { ...b, refresh: true } })));
    return { brands: due.length };
  },
);

export const functions: InngestFunction.Any[] = [scan, market, competitorRead, refresh];
