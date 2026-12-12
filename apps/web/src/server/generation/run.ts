import "server-only";
import { ok } from "@marketone/core/db";
import { progress } from "@/server/progress.ts";
import { loadContext, type GenContext, type GenDeps } from "./context.ts";
import { runJob, type JobSpec } from "./jobs.ts";
import { addPromptVersions } from "./record.ts";
import type { PromptUse } from "./look.ts";
import { jobPrice, mustAfford, type JobSize } from "./spend.ts";
import { attempt, type Attempt, type Steps } from "./steps.ts";

/** One ad moving through its steps. Every piece of work goes through `go`, so a crash anywhere continues from the last finished step. */
export interface Line {
  deps: GenDeps; steps: Steps; campaignId: string; adId: string;
  go<T>(id: string, fn: (ctx: GenContext) => Promise<T>): Promise<Attempt<T>>;
  /** A paid job: checks the limit, sends it once, waits, and stores the file. */
  make(id: string, spec: (ctx: GenContext) => Promise<JobOrder>, maxSeconds: number): Promise<Attempt<{ assetId: string }>>;
}
export type JobOrder = Omit<JobSpec, "workspaceId" | "brandId" | "campaignId" | "adId" | "before"> & { size?: JobSize };

export function line(deps: GenDeps, steps: Steps, i: { campaignId: string; adId: string }): Line {
  const load = () => loadContext(deps, i.campaignId);
  return {
    deps, steps, ...i,
    go: (id, fn) => attempt(steps, id, async () => fn(await load())),
    async make(id, spec, maxSeconds) {
      // The order is built inside a step, so a replay sends exactly the same one
      const order = await attempt(steps, `${id}:order`, async () => { const ctx = await load(); return { ...(await spec(ctx)), workspaceId: ctx.workspace.id, brandId: ctx.brand.brand.id }; });
      if (!order.ok) return order;
      const { size, ...rest } = order.value;
      return runJob(deps, steps, id, {
        ...rest, campaignId: i.campaignId, adId: i.adId,
        expectedUsd: () => jobPrice(deps, rest.task, size ?? { images: rest.inputPaths?.length, seconds: rest.durationSeconds, characters: rest.text?.length }), before: async () => mustAfford(deps, await load()),
      }, maxSeconds);
    },
  };
}

export const usePrompts = async (deps: GenDeps, adId: string, used: (PromptUse | null | undefined)[]): Promise<void> => { const list = used.filter((u): u is PromptUse => !!u); if (list.length) await addPromptVersions(deps, adId, list); };

/** "4 of 6 pictures ready": counted from what is stored, so it is right whichever ad finishes first. */
export async function pictureProgress(deps: GenDeps, ctx: GenContext, adId: string, name: string): Promise<void> {
  const rows = ok(await deps.db.from("assets").select("ad_id, ads!inner (status)").eq("campaign_id", ctx.campaign.id).in("kind", ["image", "carousel_frame"]).eq("status", "ready").neq("ads.status", "archived")) ?? [];
  const done = new Set(rows.map((r) => r.ad_id)).size;
  const total = Math.max(done, ctx.groups.length * ctx.plan.adsPerGroup);
  await progress({ workspaceId: ctx.workspace.id, subject: { type: "campaign", id: ctx.campaign.id }, step: `picture:${adId}`, label: `${done} of ${total} ${total === 1 ? "picture" : "pictures"} ready: "${name}"`, detail: { adId, done, total } });
}
