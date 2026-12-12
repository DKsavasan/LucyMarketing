import { invoke, type GetStepTools, type GroupTools, type InngestFunction } from "inngest";
import { z } from "zod";
import { routes } from "@/lib/routes.ts";
import { serviceDb } from "@/server/db.ts";
import { buildAd, lookAd, type Built } from "@/server/generation/ad.ts";
import { makeGeneric } from "@/server/generation/baseline.ts";
import { makeCampaign, markGenerationFailed } from "@/server/generation/campaign.ts";
import { genDeps } from "@/server/generation/context.ts";
import { redoAd } from "@/server/generation/edit.ts";
import { makeFilm, type FilmResult } from "@/server/generation/film.ts";
import { makeGroup, type GroupResult } from "@/server/generation/group.ts";
import { line } from "@/server/generation/run.ts";
import type { Steps } from "@/server/generation/steps.ts";
import { makeVariants } from "@/server/generation/variants.ts";
import { markRedoFailed } from "@/server/generation/versions.ts";
import { publishAddedAd } from "@/server/publish/added.ts";
import { inngest, on } from "../client.ts";
import { jobDefaults, onFailed } from "../defaults.ts";

/**
 * The pipelines are plain functions; this is the only place that knows they run on Inngest.
 * Every step carries the parallel mode, also outside a parallel part. When branches finish, the job is entered once per branch, and a step
 * without the mode would run straight away in each of them, so a model call could be made and paid for twice. With it the server plans the step once.
 */
function stepsOf(step: GetStepTools<typeof inngest>, group: GroupTools): Steps {
  const once = (id: string) => ({ id, parallelMode: "race" as const });
  return {
    run: <T>(id: string, fn: () => Promise<T>) => step.run(once(id), fn) as Promise<T>,
    sleep: (id, seconds) => step.sleep(once(id), `${seconds}s`),
    parallel: (branches) => group.parallel({ mode: "race" }, () => Promise.all(branches.map((b) => b()))),
    async falEvent(id, requestId, seconds) {
      const e = await step.waitForEvent(once(id), { event: on("fal/webhook.received"), timeout: `${seconds}s`, if: `async.data.requestId == ${JSON.stringify(requestId)}` });
      return e ? { status: e.data.status, error: e.data.error ?? null } : null;
    },
  };
}

const Ids = z.object({ workspaceId: z.uuid(), campaignId: z.uuid() });
const AdPart = Ids.extend({ adId: z.uuid(), part: z.enum(["look", "build", "film"]) });
const GroupPart = Ids.extend({ groupId: z.uuid() });

/** One ad, or one part of it. Each ad is its own run, so one that breaks never takes another with it. */
const makeAd = inngest.createFunction(
  { id: "campaign-ad", triggers: [invoke(AdPart)], ...jobDefaults({ provider: "llm", perWorkspace: 30, retries: 2 }) },
  async ({ event, step, group }): Promise<Built | FilmResult | { ok: boolean }> => {
    const { workspaceId, campaignId, adId, part } = event.data;
    const deps = await genDeps(workspaceId), steps = stepsOf(step, group);
    if (part === "look") return { ok: (await lookAd(deps, steps, { campaignId, adId })).ok };
    return part === "build" ? buildAd(deps, steps, { campaignId, adId }) : makeFilm(line(deps, steps, { campaignId, adId }));
  },
);

const makeAudience = inngest.createFunction(
  { id: "campaign-group", triggers: [invoke(GroupPart)], ...jobDefaults({ provider: "llm", perWorkspace: 20, retries: 2 }) },
  async ({ event, step, group }): Promise<GroupResult> => {
    const { workspaceId, campaignId, groupId } = event.data;
    const ask = <T>(part: "look" | "build" | "film", adId: string) => step.invoke(`${part}:${adId}`, { function: makeAd, data: { workspaceId, campaignId, adId, part }, timeout: "40m" }) as Promise<T>;
    return makeGroup(await genDeps(workspaceId), stepsOf(step, group), { look: (id) => ask("look", id), build: (id) => ask<Built>("build", id), film: (id) => ask<FilmResult>("film", id) }, { campaignId, groupId });
  },
);

const generate = inngest.createFunction(
  {
    id: "campaign-generate", triggers: [on("campaign/generate.requested")], singleton: { key: "event.data.campaignId", mode: "skip" }, ...jobDefaults({ retries: 2 }),
    onFailure: onFailed("campaign/generate.requested", { step: "generate", title: "Making your ads stopped", subject: (d) => ({ type: "campaign", id: d.campaignId }), href: (d) => routes.campaignAds(d.campaignId), mark: (d, message) => markGenerationFailed({ db: serviceDb() }, d, message) }),
  },
  async ({ event, step, group }) => {
    const { workspaceId, campaignId } = event.data;
    return makeCampaign(await genDeps(workspaceId), stepsOf(step, group), (groupId) => step.invoke(`group:${groupId}`, { function: makeAudience, data: { workspaceId, campaignId, groupId }, timeout: "1h" }) as Promise<GroupResult>, { workspaceId, campaignId });
  },
);

const oneAtATime = { limit: 1, key: "event.data.adId", scope: "fn" } as const;
const redo = inngest.createFunction(
  {
    id: "ad-regenerate", triggers: [on("ad/regenerate.requested")], retries: 2, concurrency: [oneAtATime, { limit: 10, key: "event.data.workspaceId", scope: "fn" }],
    onFailure: onFailed("ad/regenerate.requested", { step: "edit", title: "Your change could not be made", subject: (d) => ({ type: "ad", id: d.adId }), href: (d) => routes.ad(d.campaignId, d.adId), mark: (d, message) => markRedoFailed({ db: serviceDb() }, d, message) }),
  },
  async ({ event, step, group }) => {
    const { workspaceId, campaignId, adId, instruction, asNewVersion, hookOnly } = event.data;
    return redoAd(await genDeps(workspaceId), stepsOf(step, group), { workspaceId, campaignId, adId, instruction: instruction ?? null, asNewVersion, hookOnly, key: event.id ?? adId });
  },
);

const variants = inngest.createFunction(
  {
    id: "ad-variants", triggers: [on("ad/variants.requested")], retries: 2, concurrency: [oneAtATime, { limit: 20, key: "event.data.workspaceId", scope: "fn" }],
    onFailure: onFailed("ad/variants.requested", { step: "variants", title: "The new versions could not be made", subject: (d) => ({ type: "ad", id: d.adId }), href: (d) => routes.ad(d.campaignId, d.adId) }),
  },
  async ({ event, step, group }) => {
    const { workspaceId, campaignId, adId, count, instruction, publishWhenReady } = event.data;
    return makeVariants(await genDeps(workspaceId), stepsOf(step, group), { workspaceId, campaignId, adId, count, instruction, publishWhenReady, key: event.id ?? adId }, async (id) => { await publishAddedAd({ workspaceId, campaignId, adId: id, actor: "autopilot" }); });
  },
);

const generic = inngest.createFunction(
  { id: "campaign-generic", triggers: [on("campaign/generic.requested")], singleton: { key: "event.data.campaignId", mode: "skip" }, ...jobDefaults({ provider: "llm", retries: 2 }) },
  async ({ event, step, group }) => { const { workspaceId, campaignId } = event.data; return makeGeneric(await genDeps(workspaceId), stepsOf(step, group), { workspaceId, campaignId, key: event.id ?? campaignId }); },
);

export const functions: InngestFunction.Any[] = [makeAd, makeAudience, generate, redo, variants, generic];
