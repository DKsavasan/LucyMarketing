import "server-only";
import { ok } from "@marketone/core/db";
import type { AdFormat } from "@marketone/core";
import { routes } from "@/lib/routes.ts";
import { notify } from "@/server/notify.ts";
import { progress } from "@/server/progress.ts";
import type { GenDeps } from "./context.ts";
import { copyOf, openingOf, writeHooks } from "./copy.ts";
import { freshTake, recordEdits } from "./edit.ts";
import { pictureSetup } from "./pictures.ts";
import { line, usePrompts } from "./run.ts";
import type { Steps } from "./steps.ts";
import { beforeOf, familyVersion, newVersion } from "./versions.ts";

export interface VariantJob { workspaceId: string; campaignId: string; adId: string; count: number; instruction: string; publishWhenReady: boolean; key: string }

/** One to three new versions of an ad that works, each with its own opening and scene, made side by side. */
export async function makeVariants(deps: GenDeps, steps: Steps, job: VariantJob, publish: (adId: string) => Promise<void>): Promise<{ adIds: string[] }> {
  const subject = { type: "ad" as const, id: job.adId };
  const opened = await steps.run("open", async () => {
    const ad = ok(await deps.db.from("ads").select("*").eq("id", job.adId).eq("workspace_id", job.workspaceId).eq("campaign_id", job.campaignId).maybeSingle());
    if (!ad?.copy) return null;
    const version = await familyVersion(deps, ad);
    const ids: string[] = [];
    for (let i = 0; i < job.count; i++) ids.push(await newVersion(deps, ad, { key: `${job.key}:${i}`, version: version + i + 1, why: `A new version of "${ad.name}".` }));
    await progress({ workspaceId: job.workspaceId, subject, step: "variants", label: `Making ${job.count} new ${job.count === 1 ? "version" : "versions"}`, detail: { key: job.key, adIds: ids } });
    return { ids, version, name: ad.name, format: ad.format as AdFormat, before: beforeOf(ad), opening: openingOf(copyOf(ad)), why: Array.isArray(ad.why) ? ad.why : [] };
  });
  if (!opened) return { adIds: [] };
  const first = line(deps, steps, { campaignId: job.campaignId, adId: job.adId });
  const hooks = await first.go("openings", (ctx) => writeHooks(deps, ctx, job.adId, { count: job.count, reason: job.instruction }));

  const made = await steps.parallel(opened.ids.map((id, i) => async (): Promise<string | null> => {
    const l = line(deps, { ...steps, run: (s, fn) => steps.run(`${i}:${s}`, fn), sleep: (s, n) => steps.sleep(`${i}:${s}`, n), falEvent: (s, r, n) => steps.falEvent(`${i}:${s}`, r, n) }, { campaignId: job.campaignId, adId: id });
    const setup = await l.go("setup", async (ctx) => { if (hooks.ok) await usePrompts(deps, id, [hooks.value.version]); return { ...(await pictureSetup(deps, ctx, id)), format: opened.format, retries: ctx.settings.criticRetries }; });
    const hook = hooks.ok ? hooks.value.hooks[i] : undefined;
    const note = `This is a new version of an ad that works. Keep the idea, the offer and the product. ${job.instruction} The scene must be clearly different from the last one.${hook ? ` The ad now opens with: "${hook.hook}".` : ""}`;
    const out = setup.ok ? await freshTake(l, { format: opened.format, before: opened.before, version: opened.version + i + 1 }, setup.value, note, hook) : { changed: false, reply: setup.plain };
    await l.go("done", async (ctx) => {
      ok(await deps.db.from("ads").update(out.changed ? { status: "ready" } : { status: "failed", error: "This version did not pass our checks." }).eq("id", id));
      if (out.changed && hook) await recordEdits(deps, ctx, id, { key: `${job.key}:${i}`, instruction: job.instruction, by: null, changes: [{ ...opened.opening, after: hook.overlay || hook.hook }] });
      return null;
    });
    if (out.changed && job.publishWhenReady) await l.go("publish", async () => { await publish(id); return null; });
    return out.changed ? id : null;
  }));
  const adIds = made.filter((id): id is string => id !== null);
  await steps.run("close", async () => {
    const label = adIds.length ? `${adIds.length} new ${adIds.length === 1 ? "version is" : "versions are"} ready` : "The new versions did not pass our checks";
    await progress({ workspaceId: job.workspaceId, subject, step: "variants", label, status: adIds.length ? "done" : "failed", detail: { key: job.key, adIds } });
    await notify({ workspaceId: job.workspaceId, kind: "ad_version", title: `${label}${adIds.length ? ` for "${opened.name}"` : ""}`, body: adIds.length ? "Look at them, then approve the ones you like." : "Try again, or change the ad yourself.", href: adIds.length === 1 ? routes.ad(job.campaignId, adIds[0] as string) : routes.campaignAds(job.campaignId), dedupeKey: `variants:${job.key}` });
    return null;
  });
  return { adIds };
}
