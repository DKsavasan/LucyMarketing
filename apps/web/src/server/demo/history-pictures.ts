import "server-only";
import { must, serviceDb } from "@/server/db.ts";
import { assetPlan } from "@/server/generation/aspects.ts";
import { forgetContext, genDeps, loadContext, type GenContext, type GenDeps } from "@/server/generation/context.ts";
import { rankPhotos } from "@/server/generation/photos.ts";
import { recordLineage } from "@/server/generation/record.ts";
import { composeImages, saveOwnPhoto } from "@/server/generation/render.ts";
import { mapLimit } from "@/server/generation/steps.ts";
import { reportError } from "@/server/report.ts";

const AT_ONCE = 3;
/** Two shapes cover every platform once cropped, and keep this quick. */
const SHAPES = 2;
const CAROUSEL = 3;

interface Past { workspaceId: string; campaignId: string }
/** Examples can be removed while the last parts about them are still on their way. */
export const stillThere = async (i: Past): Promise<boolean> => must(await serviceDb().from("campaigns").select("id").eq("workspace_id", i.workspaceId).eq("id", i.campaignId).limit(1)).length > 0;
async function open(i: Past): Promise<{ deps: GenDeps; ctx: GenContext; ads: { id: string; format: string; name: string }[] }> {
  const deps = await genDeps(i.workspaceId);
  forgetContext(i.campaignId);
  return { deps, ctx: await loadContext(deps, i.campaignId), ads: must(await serviceDb().from("ads").select("id, format, name").eq("campaign_id", i.campaignId).order("group_id").order("id")) };
}

/** Tells the memory how every past ad was made, so its results have something to belong to. */
export async function rememberHistory(i: Past): Promise<void> {
  if (!(await stillThere(i))) return;
  const { deps, ctx, ads } = await open(i);
  await mapLimit(ads, AT_ONCE * 2, (ad) => recordLineage(deps, ctx, ad.id));
}

/** Sets the past ads on the brand's own photos. No image model is called. An ad whose picture fails keeps its words and results. */
export async function pictureHistory(i: Past): Promise<number> {
  if (!(await stillThere(i))) return 0;
  const { deps, ctx, ads } = await open(i);
  const done = new Set(must(await serviceDb().from("assets").select("ad_id").eq("campaign_id", i.campaignId).in("kind", ["image", "carousel_frame"]).eq("status", "ready")).map((a) => a.ad_id));
  const made = await mapLimit(ads, AT_ONCE, async (ad, n) => {
    if (done.has(ad.id)) return 0;
    try { return await picture(deps, ctx, ad, n); } catch (e) { reportError(e, "history picture", { adId: ad.id }); return 0; }
  });
  return made.reduce<number>((a, b) => a + b, 0);
}

/** Past campaigns with ads that have no picture yet, because the job that made them was stopped. */
export async function unpictured(workspaceId: string): Promise<string[]> {
  const db = serviceDb(), ads = must(await db.from("ads").select("id, campaign_id, campaigns!inner (is_history)").eq("workspace_id", workspaceId).eq("campaigns.is_history", true).limit(500));
  if (!ads.length) return [];
  const has = new Set(must(await db.from("assets").select("ad_id").eq("workspace_id", workspaceId).in("kind", ["image", "carousel_frame"]).eq("status", "ready").in("campaign_id", [...new Set(ads.map((a) => a.campaign_id))]).limit(1000)).map((a) => a.ad_id));
  return [...new Set(ads.filter((a) => !has.has(a.id)).map((a) => a.campaign_id))];
}

async function picture(deps: GenDeps, ctx: GenContext, ad: { id: string; format: string; name: string }, n: number): Promise<number> {
  const plan = assetPlan(ctx, ad.format as "image" | "video" | "carousel"), images = plan.images.slice(0, SHAPES);
  const photos = rankPhotos(ctx, ad.name), best = photos.filter((p) => !ctx.product || p.product_id === ctx.product.id), pool = best.length ? best : photos;
  const count = ad.format === "carousel" ? CAROUSEL : 1;
  for (const aspect of plan.masters.filter((m) => images.some((x) => x.aspect === m)).concat(images.slice(0, 1).map((x) => x.aspect)).filter((a, at, all) => all.indexOf(a) === at))
    for (let position = 0; position < count; position++) await saveOwnPhoto(deps, ctx, ad.id, { aspect, position, photo: pool[(n + position) % Math.max(1, pool.length)] ?? null, why: "A past ad set on the brand's own photo", attempt: 1 });
  return (await composeImages(deps, ctx, ad.id, { ...plan, images })).length;
}
