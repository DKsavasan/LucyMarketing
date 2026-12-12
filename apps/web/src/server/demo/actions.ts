"use server";

import { z } from "zod";
import { Platform } from "@marketone/core";
import { send } from "@/inngest/client.ts";
import { isAdmin } from "@/server/access.ts";
import { action, UserError } from "@/server/action.ts";
import type { WorkspaceAccess } from "@/server/contract.ts";
import { saveOnboarding } from "@/server/brand/onboarding.ts";
import { workspaceNow } from "@/server/clock.ts";
import { industryRows } from "@/server/results/reference.ts";
import { clockNote, setClockPace, stopClock } from "./clock.ts";
import { refuseLive } from "./guard.ts";
import { historyNote, readyForHistory } from "./history.ts";
import { clockView, currentRun } from "./load.ts";
import { checkReadiness } from "./readiness.ts";
import { forgetReplayMode } from "./replay.ts";
import { resetWorkspace } from "./reset.ts";
import { demoSettings, saveDemoSettings } from "./settings.ts";

const perHour = (max: number) => ({ max, seconds: 3600 });
const days = z.number("Enter the days as a number.").int("Use whole days.").min(1, "Play at least one day.").max(60, "Play 60 days at most.");
const realSeconds = z.number("Enter the seconds as a number.").int("Use whole seconds.").min(10, "Take at least 10 seconds.").max(900, "Keep it under 15 minutes.");

const demo = async (ctx: WorkspaceAccess) => { await refuseLive(ctx.workspace); return ctx.workspace.id; };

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
  await saveDemoSettings(workspaceId, { account_profile: { age: i.age, industry: i.industry || null, country: i.country ?? null, aov: i.aov ?? null, dailyBudget: i.dailyBudget ?? null } });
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

async function play(workspaceId: string, i: { campaignId: string | null; days: number; realSeconds: number }) {
  await clockNote(workspaceId, "Starting the clock", "running", { day: 0, days: i.days });
  await send("demo/clock.started", { workspaceId, campaignId: i.campaignId, days: i.days, realSeconds: i.realSeconds });
}

/** Plays `days` simulated days in `realSeconds`. */
export const startDemoClock = action({ name: "demo.clock_started", minRole: "admin", limit: perHour(60), input: z.object({ days, realSeconds, campaignId: z.uuid().nullish() }) }, async (i, ctx) => {
  const workspaceId = await demo(ctx);
  if ((await currentRun(workspaceId, await demoSettings(workspaceId)))?.status === "playing") throw new UserError("The clock is already running. Pause it first.");
  if (i.campaignId) {
    const { data, error } = await ctx.db.from("campaigns").select("id").eq("id", i.campaignId).eq("workspace_id", workspaceId).not("launched_at", "is", null).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) throw new UserError("Pick a campaign that has been launched.", "campaignId");
  }
  await play(workspaceId, { campaignId: i.campaignId ?? null, days: i.days, realSeconds: i.realSeconds });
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
  await play(workspaceId, { campaignId: run.campaignId, days: left.daysLeft, realSeconds: Math.min(900, Math.max(10, Math.round((left.daysLeft / run.days) * run.realSeconds))) });
  return { days: left.daysLeft };
});

/** `realSeconds` is for the whole run, so the days that are left go by at the new pace. */
export const setDemoClockSpeed = action({ name: "demo.clock_speed", minRole: "admin", input: z.object({ realSeconds }) }, async (i, ctx) => {
  if (!(await setClockPace(await demo(ctx), i.realSeconds))) throw new UserError("The clock is not running.");
  return {};
});

/** Gives an established account its past campaigns. Running it twice adds nothing twice. */
export const addHistory = action({ name: "demo.history", minRole: "admin", limit: perHour(20), input: z.object({}) }, async (_i, ctx) => {
  const workspaceId = await demo(ctx), { brand, db } = ctx, settings = await demoSettings(workspaceId);
  if (settings.profile.age === "new") throw new UserError("A new account has no past. Set the account to established first.");
  if (!brand || (brand.status !== "ready" && brand.status !== "partial")) throw new UserError("Add your website first. Past campaigns are made from your own products.");
  const { data: accounts, error } = await db.from("ad_connections").select("id").eq("workspace_id", workspaceId).eq("mode", "demo").neq("status", "disconnected").limit(1);
  if (error) throw new Error(error.message);
  if (!accounts.length) throw new UserError("Connect a sample account first.");
  if (!(await readyForHistory(workspaceId, brand.id))) throw new UserError("Your sample accounts already have their past campaigns. Reset the demo to make them again.");
  await historyNote(workspaceId, "running", "Adding past campaigns to your sample account");
  await send("demo/history.requested", { workspaceId, brandId: brand.id });
  return {};
});

/** Asks every service the demo depends on. Makes no paid calls. */
export const checkDemoReadiness = action({ name: "demo.readiness", minRole: "admin", audit: false, limit: { max: 20, seconds: 300 }, input: z.object({}) }, async (_i, ctx) => checkReadiness(await demo(ctx), { showNames: isAdmin(ctx.user.email) }));
