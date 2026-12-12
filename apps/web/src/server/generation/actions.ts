"use server";
import { after } from "next/server";
import { z } from "zod";
import { action } from "@/server/action.ts";
import { reportError } from "@/server/report.ts";
import { genDeps } from "./context.ts";
import * as review from "./review.ts";

const id = z.uuid();
const ad = z.object({ adId: id });
const paid = { max: 30, seconds: 300 };
const quick = { max: 120, seconds: 60 };
const sentence = z.string().trim().min(2, "Say in a few words what to change.").max(600, "Keep it under 600 characters.");

/** "Warmer", "shorter", "show the shop". The change is made in the background; follow the progress of this ad. */
export const editAd = action({ name: "ad.edit", input: ad.extend({ instruction: sentence, selected: z.string().max(80).refine(review.isLock, "That part of the ad cannot be changed here.").optional() }), limit: paid }, async (i, ctx) =>
  review.requestRedo(await genDeps(ctx.workspace.id), ctx, { adId: i.adId, instruction: i.selected ? `${i.instruction}\n[selected: ${i.selected}]` : i.instruction }));

/** One text field, saved as typed. The words on the picture are drawn again straight away. */
export const editAdField = action({ name: "ad.edit_field", input: ad.extend({ field: z.string().max(80), value: z.string().max(5000) }), limit: quick }, async (i, ctx) => {
  const deps = await genDeps(ctx.workspace.id);
  const saved = await review.editField(deps, ctx, { ...i, key: crypto.randomUUID() });
  if (saved.film) {
    const { campaign_id: campaignId } = await review.adIn(ctx, saved.adId);
    after(() => review.refreshFilm(deps, { campaignId, adId: saved.adId }).catch((e) => reportError(e, "refresh film after a text change")));
  }
  return saved;
});

export const setLocks = action({ name: "ad.set_locks", input: ad.extend({ locks: z.array(z.string().max(80)).max(40) }), limit: quick }, async (i, ctx) => review.setLocks(ctx, i));

/** A new take on the same idea. When the ad was finished with a stand-in picture, only the pictures are tried again. */
export const regenerateAd = action({ name: "ad.regenerate", input: ad, limit: paid }, async (i, ctx) => review.requestRedo(await genDeps(ctx.workspace.id), ctx, i));
export const regenerateHook = action({ name: "ad.regenerate_hook", input: ad.extend({ reason: z.string().trim().max(300).optional() }), limit: paid }, async (i, ctx) => review.requestRedo(await genDeps(ctx.workspace.id), ctx, { adId: i.adId, instruction: i.reason || null, hookOnly: true }));
export const makeVariants = action({ name: "ad.make_variants", input: ad.extend({ count: z.number().int().min(1).max(3).default(3), instruction: z.string().trim().max(600).default("") }), limit: { max: 10, seconds: 300 } }, async (i, ctx) => review.requestVariants(await genDeps(ctx.workspace.id), ctx, i));

export const approveAd = action({ name: "ad.approve", input: ad, limit: quick }, async (i, ctx) => review.approve(ctx, i.adId));
export const approveAll = action({ name: "ad.approve_all", input: z.object({ campaignId: id, groupId: id.optional() }), limit: quick }, async (i, ctx) => review.approveAll(ctx, i));
export const declineAd = action({ name: "ad.decline", input: ad, limit: quick }, async (i, ctx) => review.decline(ctx, i.adId));
export const restoreAd = action({ name: "ad.restore", input: ad, limit: quick }, async (i, ctx) => review.restore(ctx, i.adId));

/** Give `runnerUpId` for a finished runner-up, or `conceptId` for an idea that still has to be made. */
export const swapInRunnerUp = action({ name: "ad.swap_in", input: z.object({ runnerUpId: id.optional(), conceptId: id.optional(), insteadOf: id.optional() }).refine((v) => v.runnerUpId || v.conceptId, "Pick an ad to swap in."), limit: paid }, async (i, ctx) => review.swapIn(await genDeps(ctx.workspace.id), ctx, i));

export const retryImages = action({ name: "campaign.retry_images", input: z.object({ campaignId: id }), limit: { max: 5, seconds: 300 } }, async (i, ctx) => review.retryImages(await genDeps(ctx.workspace.id), ctx, i.campaignId));
/** For a campaign where some or all ads could not be finished. */
export const makeMissingAds = action({ name: "campaign.make_missing", input: z.object({ campaignId: id }), limit: { max: 5, seconds: 300 } }, async (i, ctx) => review.makeMissing(await genDeps(ctx.workspace.id), ctx, i.campaignId));
export const generateGenericBaseline = action({ name: "campaign.generic", input: z.object({ campaignId: id }), limit: { max: 10, seconds: 300 } }, async (i, ctx) => review.requestGeneric(ctx, i.campaignId));

export const askTwin = action({ name: "twin.ask", input: z.object({ studyId: id, twinRef: z.string().min(1).max(80), question: z.string().trim().min(3, "Type a question first.").max(300, "Keep the question under 300 characters.") }), limit: { max: 20, seconds: 60 }, audit: false }, async (i, ctx) => review.ask(ctx, i));
