import "server-only";
import { GenericBaselineLlm } from "@marketone/core";
import { must, ok } from "@marketone/core/db";
import { progress } from "@/server/progress.ts";
import { loadContext, type GenDeps } from "./context.ts";
import { seedFrom, stableId } from "./ids.ts";
import { runJob } from "./jobs.ts";
import { callCtx } from "./look.ts";
import { asJson } from "./record.ts";
import { jobPrice, mustAfford } from "./spend.ts";
import { attempt, type Steps } from "./steps.ts";

/** campaigns.compare_generic */
export interface SavedGeneric { status: "running" | "ready" | "failed"; request: string; headline?: string; body?: string; button?: string; imagePath?: string | null; error?: string | null }

/** What a general chatbot makes of the same one-line request, with none of the brand's facts, for the side by side. */
export async function makeGeneric(deps: GenDeps, steps: Steps, job: { workspaceId: string; campaignId: string; key: string }): Promise<SavedGeneric | null> {
  const load = () => loadContext(deps, job.campaignId);
  const save = async (g: SavedGeneric) => { ok(await deps.db.from("campaigns").update({ compare_generic: asJson(g) }).eq("id", job.campaignId).eq("workspace_id", job.workspaceId)); return g; };
  const wrote = await attempt(steps, "words", async () => {
    const ctx = await load();
    const request = ctx.campaign.request_text?.trim() || ctx.plan.promoted.title;
    await save({ status: "running", request });
    const r = await deps.ai.llm.object({ task: "generic_baseline", promptKey: "generic_baseline", schema: GenericBaselineLlm, schemaName: "GenericBaselineLlm", ctx: callCtx(ctx), vars: { brandName: ctx.brand.card.name, request } });
    return { request, ...r.object, brandId: ctx.brand.brand.id };
  });
  if (!wrote.ok) return steps.run("failed", async () => { const ctx = await load(); return save({ status: "failed", request: ctx.campaign.request_text ?? "", error: wrote.plain }); });
  const { brandId, imagePrompt, ...words } = wrote.value;
  const assetId = stableId("generic", job.campaignId, job.key);
  const drawn = await runJob(deps, steps, "picture", {
    assetId, workspaceId: job.workspaceId, brandId, campaignId: job.campaignId, adId: null, kind: "raw_image", aspect: "1:1", task: "image_scene", prompt: imagePrompt, seed: seedFrom(assetId), meta: { stage: "draft", why: "generic" },
    expectedUsd: () => jobPrice(deps, "image_scene"), before: async () => mustAfford(deps, await load()),
  }, 240);
  return steps.run("close", async () => {
    const path = drawn.ok ? must(await deps.db.from("assets").select("storage_path").eq("id", assetId).single()).storage_path : null;
    const saved = await save({ status: "ready", ...words, imagePath: path, error: drawn.ok ? null : "The picture for this version could not be made." });
    await progress({ workspaceId: job.workspaceId, subject: { type: "campaign", id: job.campaignId }, step: "generic", label: "The plain version is ready to compare", status: "done" });
    return saved;
  });
}
