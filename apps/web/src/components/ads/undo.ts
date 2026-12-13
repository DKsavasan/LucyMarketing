import "server-only";
import { must, ok, type Json } from "@marketone/core/db";
import { UserError } from "@/server/errors.ts";
import { assetPlan } from "@/server/generation/aspects.ts";
import { metaOf } from "@/server/generation/asset-meta.ts";
import { forgetContext, loadContext, type GenDeps } from "@/server/generation/context.ts";
import { copyOf, nameFor } from "@/server/generation/copy.ts";
import { recordEdits } from "@/server/generation/edit.ts";
import { adConcept } from "@/server/generation/look.ts";
import { mark } from "@/server/generation/pictures.ts";
import { asJson, TASTE } from "@/server/generation/record.ts";
import { composeImages } from "@/server/generation/render.ts";
import { adIn, type Who } from "@/server/generation/review.ts";
import { settleScore, shownNow } from "@/server/generation/tested.ts";
import { isOnPlatform } from "@/server/generation/versions.ts";
import { canUndo, lastChange } from "./changed.ts";

const STALE = 10 * 60_000;

function put(copy: Record<string, unknown>, path: string, value: string | null): void {
  const keys = path.split("."), last = keys.pop() as string;
  const target = keys.reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), copy);
  if (target && typeof target === "object") (target as Record<string, unknown>)[last] = value;
}

/** The pictures of the newest try step aside, so the ones before them are used again. Null when there is nothing to go back to. */
async function newestPictures(deps: GenDeps, adId: string): Promise<string[] | null> {
  const rows = (ok(await deps.db.from("assets").select("id, position, params").eq("ad_id", adId).eq("kind", "raw_image").eq("status", "ready")) ?? []).filter((r) => !metaOf(r).rejected);
  const round = (r: (typeof rows)[number]) => Math.floor((metaOf(r).attempt ?? 0) / 10), newest = Math.max(...rows.map(round));
  const go = rows.filter((r) => round(r) === newest), stay = rows.filter((r) => round(r) !== newest);
  return go.length && go.every((g) => stay.some((s) => s.position === g.position)) ? go.map((r) => r.id) : null;
}

/** Takes back what the last request changed, words and picture. Anything typed since then stays. */
export async function takeBack(deps: GenDeps, who: Who, adId: string, key: string): Promise<{ film: boolean; campaignId: string }> {
  const ad = await adIn(who, adId);
  const [{ data: line }, launched, edits] = await Promise.all([
    who.db.from("progress_events").select("status, created_at").eq("workspace_id", who.workspace.id).eq("subject_type", "ad").eq("subject_id", ad.id).order("id", { ascending: false }).limit(1).maybeSingle(),
    isOnPlatform(deps, ad.id),
    who.db.from("ad_edits").select("field, instruction, before, after, created_at").eq("ad_id", ad.id).neq("field", TASTE).order("created_at", { ascending: false }).limit(50).then(must),
  ]);
  if (ad.status === "generating" || (line?.status === "running" && Date.now() - Date.parse(line.created_at) < STALE)) throw new UserError("This ad is being changed right now. Try again when it is done.");
  if (launched) throw new UserError("This ad is already with the platforms, so it stays as it is. Ask for a change and it becomes a new version.");
  const change = lastChange(edits.map((e) => ({ ...e, at: e.created_at })));
  if (!change || !canUndo(change, ad.format) || !ad.copy) throw new UserError("There is nothing left to undo on this ad.");

  forgetContext(ad.campaign_id);
  const ctx = await loadContext(deps, ad.campaign_id);
  const pictures = change.visual && ad.format !== "video" ? await newestPictures(deps, ad.id) : null;
  if (!change.words.length && !pictures) throw new UserError("The picture from before this change is no longer here.");
  const copy = structuredClone(ad.copy) as Record<string, unknown>, shown = await shownNow(deps.db, ad.id);
  for (const w of change.words) put(copy, w.path, w.before);
  // A new opening on a carousel gave the ad its name too
  const named = change.words.some((w) => w.path === "frames.0.headline" && w.after && ad.name === nameFor(w.after));
  const headline = change.words.find((w) => w.path === "overlay.headline")?.before ?? (named ? copyOf(ad).overlay.headline : null);
  ok(await who.db.from("ads").update({ copy: asJson(copy) as NonNullable<Json>, ...(headline ? { name: nameFor(headline) } : {}) }).eq("id", ad.id));
  if (pictures) await mark(deps, pictures, { rejected: true });
  const onPicture = pictures !== null || change.words.some((w) => !w.path.startsWith("platforms."));
  if (onPicture && ad.format !== "text" && ad.visual_spec) await composeImages(deps, ctx, ad.id, assetPlan(ctx, (await adConcept(deps, ad.id)).concept.format));
  await recordEdits(deps, ctx, ad.id, { key, instruction: null, by: who.user.id, changes: [...change.words.map((w) => ({ path: w.path, before: w.after, after: w.before })), ...(pictures ? [{ path: "visual", before: change.instruction, after: null }] : [])] });
  await settleScore(deps.db, ad.id, shown);
  // A wish that was taken back is not a wish to remember for new ads
  ok(await who.db.from("ad_edits").delete().eq("ad_id", ad.id).eq("workspace_id", who.workspace.id).eq("field", TASTE).eq("instruction", change.instruction));
  return { film: ad.format === "video" && onPicture, campaignId: ad.campaign_id };
}
