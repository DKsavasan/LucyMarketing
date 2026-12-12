"use server";
import { z } from "zod";
import { Platform } from "@marketone/core";
import { action } from "@/server/action.ts";
import { requireAd, requireCampaign } from "@/server/access.ts";
import { endCampaign, publishAddedAd, setAdPaused, setCampaignPaused, setDailyBudget } from "./entities.ts";
import { answerPreflight, runPreflight } from "./preflight.ts";
import { requestFix } from "./rejection.ts";
import { requestRetry, startRun } from "./run.ts";

const id = z.uuid("That link is not valid. Refresh the page.");
const limit = { max: 60, seconds: 60 };
/** Each action checks again that the campaign belongs to this person's workspace. An ID from the browser is never trusted. */
const own = async (campaignId: string) => { const { workspace, user } = await requireCampaign(campaignId, "editor"); return { workspaceId: workspace.id, campaignId, userId: user.id }; };

/** Checks the launch against every platform's rules and shows what was fixed. Creates nothing. */
export const preflight = action({ name: "publish.preflight", input: z.object({ campaignId: id, restart: z.boolean().optional() }), limit, audit: false }, async (i) => runPreflight({ ...(await own(i.campaignId)), restart: i.restart }));

export const answerQuestion = action({ name: "publish.answer", input: z.object({ campaignId: id, runId: id, questionId: z.string().min(1).max(200), value: z.string().min(1, "Pick one of the answers.").max(2000) }), limit }, async (i) => {
  const { workspaceId } = await own(i.campaignId);
  return answerPreflight({ workspaceId, runId: i.runId, questionId: i.questionId, value: i.value });
});

/** Starts publishing. Pressing it twice gives back the launch that is already running. */
export const startPublish = action({ name: "publish.start", input: z.object({ campaignId: id }), limit: { max: 20, seconds: 60 } }, async (i) => startRun(await own(i.campaignId)));

export const retryPlatform = action({ name: "publish.retry", input: z.object({ campaignId: id, platform: Platform }), limit: { max: 20, seconds: 60 } }, async (i) => requestRetry({ ...(await own(i.campaignId)), platform: i.platform }));

/** Swaps the rejected ad for what was offered. The replacement comes from the server, not from the browser. */
export const acceptFix = action({ name: "publish.accept_fix", input: z.object({ campaignId: id, runId: id, platform: Platform, adId: id }), limit: { max: 20, seconds: 60 } }, async (i) => {
  const { workspaceId, campaignId } = await own(i.campaignId);
  await requestFix({ workspaceId, campaignId, runId: i.runId, platform: i.platform, adId: i.adId });
  return { started: true };
});

export const pauseCampaign = action({ name: "publish.pause_campaign", input: z.object({ campaignId: id, paused: z.boolean() }), limit, audit: false }, async (i) => {
  const { workspaceId, campaignId, userId } = await own(i.campaignId);
  return setCampaignPaused({ workspaceId, campaignId, paused: i.paused, actor: "user", actorId: userId });
});

export const finishCampaign = action({ name: "publish.end_campaign", input: z.object({ campaignId: id }), limit, audit: false }, async (i) => {
  const { workspaceId, campaignId, userId } = await own(i.campaignId);
  return endCampaign({ workspaceId, campaignId, actor: "user", actorId: userId });
});

export const pauseAd = action({ name: "publish.pause_ad", input: z.object({ adId: id, platforms: z.array(Platform).min(1).nullable().default(null), paused: z.boolean() }), limit, audit: false }, async (i) => {
  const { workspace, user, ad } = await requireAd(i.adId, "editor");
  return setAdPaused({ workspaceId: workspace.id, adId: ad.id, platforms: i.platforms, paused: i.paused, actor: "user", actorId: user.id });
});

export const changeBudget = action({ name: "publish.change_budget", input: z.object({ campaignId: id, platform: Platform, groupId: id.nullable().default(null), dailyBudget: z.number("Enter a daily budget.").positive("Enter a daily budget above zero.").max(1_000_000, "That budget is too high.") }), limit, audit: false }, async (i) => {
  const { workspaceId, campaignId, userId } = await own(i.campaignId);
  return setDailyBudget({ workspaceId, campaignId, platform: i.platform, groupId: i.groupId, dailyBudget: i.dailyBudget, actor: "user", actorId: userId });
});

/** Puts a finished ad, such as a new variant, into the campaign while it runs. */
export const addAd = action({ name: "publish.add_ad", input: z.object({ adId: id }), limit: { max: 20, seconds: 60 }, audit: false }, async (i) => {
  const { workspace, user, ad } = await requireAd(i.adId, "editor");
  return publishAddedAd({ workspaceId: workspace.id, campaignId: ad.campaign_id, adId: ad.id, actor: "user", actorId: user.id });
});
