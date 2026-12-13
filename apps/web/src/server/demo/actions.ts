"use server";

import { z } from "zod";
import { Platform } from "@marketone/core";
import { send } from "@/inngest/client.ts";
import { isAdmin } from "@/server/access.ts";
import { action, UserError } from "@/server/action.ts";
import type { WorkspaceAccess } from "@/server/contract.ts";
import { AccessError } from "@/server/errors.ts";
import { platformRows } from "@/server/brand/budgets.ts";
import { connectDemoAccount } from "@/server/brand/connections.ts";
import { saveOnboarding } from "@/server/brand/onboarding.ts";
import { workspaceNow } from "@/server/clock.ts";
import { modeFor } from "@/server/connectors.ts";
import { industryRows } from "@/server/results/reference.ts";
import { moveAhead, playDays } from "./ahead.ts";
import { clockNote, setClockPace, stopClock } from "./clock.ts";
import { refuseLive } from "./guard.ts";
import { historyNote, historyProgress, readyForHistory } from "./history.ts";
import { clockView, currentRun } from "./load.ts";
import { checkReadiness } from "./readiness.ts";
import { forgetReplayMode } from "./replay.ts";
import { removeExamples, resetWorkspace } from "./reset.ts";
import { demoSettings, saveDemoSettings } from "./settings.ts";

const perHour = (max: number) => ({ max, seconds: 3600 });
const days = z.number("Enter the days as a number.").int("Use whole days.").min(1, "Play at least one day.").max(60, "Play 60 days at most.");
const realSeconds = z.number("Enter the seconds as a number.").int("Use whole seconds.").min(10, "Take at least 10 seconds.").max(900, "Keep it under 15 minutes.");

const simulated = async (ctx: WorkspaceAccess) => { await refuseLive(ctx.workspace); return ctx.workspace.id; };
/** The demo page is for the people who run the site, and so is everything on it. */
const demo = async (ctx: WorkspaceAccess) => {
  if (!isAdmin(ctx.user.email)) throw new AccessError("The demo controls are for the people who run this site.");
  return simulated(ctx);
};

/** Removes campaigns, results, lessons and what the demo memory learned. The account and the brand stay. Without `keepScan` the website is read again. */
export const resetDemo = action({ name: "demo.reset", minRole: "admin", limit: perHour(20), input: z.object({ keepScan: z.boolean().default(true), keepConnections: z.boolean().default(true) }) }, async (i, ctx) => {
  const workspaceId = await demo(ctx), { brand } = ctx;
  const gone = await resetWorkspace(workspaceId, i);
  if (!i.keepScan && brand) {
    // JSON leaves out what is undefined, so onboarding opens at the brand card again
    await saveOnboarding(workspaceId, { cardConfirmedAt: undefined, setupDoneAt: undefined, finishedAt: undefined });
    if (brand.url) await send("brand/scan.requested", { workspaceId, brandId: brand.id, url: brand.url, refresh: false });
  }
  await send("demo/reset.requested", { workspaceId });
  return gone;
});

/** Same seed, same results. Campaigns that already ran keep the numbers they have. */
export const setSeed = action({ name: "demo.seed", minRole: "admin", input: z.object({ seed: z.number("Enter the seed as a number.").int("Use a whole number.").min(1, "Use a number from 1 up.").max(999_999_999, "Use at most nine digits.") }) }, async ({ seed }, ctx) => {
  await saveDemoSettings(await demo(ctx), { seed });
  return { seed };
});

/** What kind of advertiser the sample accounts belong to. Anything left empty is worked out from the brand. Counts for campaigns launched from now on. */
export const setAccountProfile = action({
  name: "demo.profile", minRole: "admin",
  input: z.object({
    age: z.enum(["new", "established"]), industry: z.string().max(60).nullish(), country: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, "Use a two-letter country code, like GB.").nullish(),
    aov: z.number("Enter the order value as a number.").positive("Use an order value above zero.").max(1_000_000).nullish(), dailyBudget: z.number("Enter the budget as a number.").positive("Use a budget above zero.").max(1_000_000).nullish(),
  }),
}, async (i, ctx) => {
  const workspaceId = await demo(ctx);
  if (i.industry && !(await industryRows()).some((r) => r.key === i.industry)) throw new UserError("Pick an industry from the list.", "industry");
  const { profile } = await demoSettings(workspaceId);
  await saveDemoSettings(workspaceId, { account_profile: { age: i.age, industry: i.industry || null, country: i.country ?? null, aov: i.aov ?? null, dailyBudget: i.dailyBudget ?? null, past: profile.past } });
  return { age: i.age };
});

/** One ad on this platform comes back rejected in its next review. Null lets everything through. */
export const setRejectPlatform = action({ name: "demo.reject_platform", minRole: "admin", input: z.object({ platform: Platform.nullable() }) }, async ({ platform }, ctx) => {
  await saveDemoSettings(await demo(ctx), { reject_platform: platform });
  return { platform };
});

export const setShowApiRequests = action({ name: "demo.show_requests", minRole: "admin", input: z.object({ show: z.boolean() }) }, async ({ show }, ctx) => {
  await saveDemoSettings(await demo(ctx), { show_api_requests: show });
  return { show };
});

export const setReplayMode = action({ name: "demo.replay", minRole: "admin", input: z.object({ on: z.boolean() }) }, async ({ on }, ctx) => {
  const workspaceId = await demo(ctx);
  await saveDemoSettings(workspaceId, { replay_mode: on });
  forgetReplayMode(workspaceId);
  return { on };
});

/** Plays `days` simulated days in `realSeconds`. */
export const startDemoClock = action({ name: "demo.clock_started", minRole: "admin", limit: perHour(60), input: z.object({ days, realSeconds, campaignId: z.uuid().nullish() }) }, async (i, ctx) => {
  const workspaceId = await demo(ctx);
  if ((await currentRun(workspaceId, await demoSettings(workspaceId)))?.status === "playing") throw new UserError("The clock is already running. Pause it first.");
  if (i.campaignId) {
    const { data, error } = await ctx.db.from("campaigns").select("id").eq("id", i.campaignId).eq("workspace_id", workspaceId).not("launched_at", "is", null).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) throw new UserError("Pick a campaign that has been launched.", "campaignId");
  }
  await playDays(workspaceId, { campaignId: i.campaignId ?? null, days: i.days, realSeconds: i.realSeconds });
  return {};
});

/** Demo time goes on at its normal pace. The days that are left can be played later. */
export const pauseDemoClock = action({ name: "demo.clock_paused", minRole: "admin", input: z.object({}) }, async (_i, ctx) => {
  const workspaceId = await demo(ctx), { run } = await demoSettings(workspaceId);
  if (run?.status !== "playing") throw new UserError("The clock is not running.");
  await stopClock(workspaceId, "paused");
  await clockNote(workspaceId, "The clock is paused", "info", { days: run.days });
  return {};
});

export const resumeDemoClock = action({ name: "demo.clock_resumed", minRole: "admin", limit: perHour(60), input: z.object({}) }, async (_i, ctx) => {
  const workspaceId = await demo(ctx), run = await currentRun(workspaceId, await demoSettings(workspaceId)), left = clockView(run, await workspaceNow(workspaceId));
  if (!run || !left.canResume) throw new UserError("There is nothing to carry on with. Start the clock again.");
  await playDays(workspaceId, { campaignId: run.campaignId, days: left.daysLeft, realSeconds: Math.min(900, Math.max(10, Math.round((left.daysLeft / run.days) * run.realSeconds))) });
  return { days: left.daysLeft };
});

/** `realSeconds` is for the whole run, so the days that are left go by at the new pace. */
export const setDemoClockSpeed = action({ name: "demo.clock_speed", minRole: "admin", input: z.object({ realSeconds }) }, async (i, ctx) => {
  if (!(await setClockPace(await demo(ctx), i.realSeconds))) throw new UserError("The clock is not running.");
  return {};
});

/** The results page offers this to the owners and admins of every workspace that only has sample accounts, so nobody waits days for numbers. It moves all their running campaigns on. */
export const seeNextDays = action({ name: "demo.ahead", minRole: "admin", limit: perHour(20), input: z.object({ days: z.literal([3, 7], "Pick 3 days or a week.") }) }, async ({ days }, ctx) => {
  await simulated(ctx);
  return moveAhead(ctx, days);
});

/** Adds made-up past campaigns, so there are results to look at. Only ever because somebody asked. Running it twice adds nothing twice. The results page offers it to every new account. */
export const addHistory = action({ name: "demo.history", minRole: "admin", limit: perHour(20), input: z.object({}) }, async (_i, ctx) => {
  const workspaceId = await simulated(ctx), { brand, db } = ctx, settings = await demoSettings(workspaceId);
  if (settings.profile.age === "new") throw new UserError("A new account has no past. Set the account to established first.");
  if (!brand || (brand.status !== "ready" && brand.status !== "partial")) throw new UserError("Set up your brand first. Past campaigns are made from your own products.");
  const { data: accounts, error } = await db.from("ad_connections").select("id").eq("workspace_id", workspaceId).eq("mode", "demo").neq("status", "disconnected").limit(1);
  if (error) throw new Error(error.message);
  if (!accounts.length) {
    // Results belong to an account, so somebody without one gets a sample account along with them. The page says so
    const first = (await platformRows()).map((p) => p.key as Platform).find((p) => modeFor(ctx.workspace, p) === "demo");
    if (!first) throw new UserError("Connect a sample account first.");
    await connectDemoAccount(ctx.workspace, brand, first, ctx.user.id);
  }
  if (!(await readyForHistory(workspaceId, brand.id))) throw new UserError("Your sample accounts already have their past campaigns. Reset the demo to make them again.");
  await saveDemoSettings(workspaceId, { account_profile: { ...settings.profile, past: true } });
  await historyNote(workspaceId, "running", "Adding past campaigns to your sample account");
  await send("demo/history.requested", { workspaceId, brandId: brand.id });
  return {};
});

/** Takes every sample campaign away at once. Allowed next to real accounts too, because only made-up campaigns go. They can be added again from an empty results page. */
export const removeSampleCampaigns = action({ name: "demo.examples_removed", minRole: "admin", limit: perHour(20), input: z.object({}) }, async (_i, ctx) => {
  const workspaceId = ctx.workspace.id;
  if ((await historyProgress(workspaceId)).state === "adding") throw new UserError("The examples are still being added. Try again in a minute.");
  const gone = await removeExamples(workspaceId);
  if (gone.campaigns > 0) {
    // An attempt that went wrong earlier is over too
    await historyNote(workspaceId, "done", "Examples removed");
    await send("demo/reset.requested", { workspaceId });
  }
  return gone;
});

/** Asks every service the demo depends on. Makes no paid calls. */
export const checkDemoReadiness = action({ name: "demo.readiness", minRole: "admin", audit: false, limit: { max: 20, seconds: 300 }, input: z.object({}) }, async (_i, ctx) => checkReadiness(await demo(ctx), { showNames: isAdmin(ctx.user.email) }));
