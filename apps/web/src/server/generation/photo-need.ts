import "server-only";
import type { Db } from "@marketone/core/db";
import { forgetContext, loadContext } from "./context.ts";
import { shortName } from "./labels.ts";
import { subjectPhotos, unseenProduct } from "./photos.ts";
import type { AdCard } from "./views.ts";

export interface PhotoNeed { /** What the photo belongs to. Null when a campaign is for everything a brand does. */ productId: string | null; name: string; /** A photo came in after the pictures were made, so trying again is enough. */ ready: boolean }

/** What the ads that wait for a photo need one of. Null when no ad does. A card whose photo has come says so. */
export async function photoNeed(db: Db, campaignId: string, cards: AdCard[]): Promise<PhotoNeed | null> {
  const bare = cards.filter((c) => c.notice?.code === "needs_photo");
  if (!bare.length) return null;
  forgetContext(campaignId);
  const ctx = await loadContext({ db }, campaignId), name = ctx.product ? shortName(ctx.product.name) : "what you sell";
  const ready = unseenProduct(ctx) === null && subjectPhotos(ctx, "").length > 0;
  if (ready) for (const c of bare) c.notice = { code: "needs_photo", canRetry: true, text: `This picture was made before there was a photo of ${name}. Try it again to show the real one.` };
  return { productId: ctx.product?.id ?? null, name, ready };
}
