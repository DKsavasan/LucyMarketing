import "server-only";
import type { PlainStatus, Platform } from "@marketone/core";
import type { Json } from "@marketone/core/db";
import { send } from "@/inngest/client.ts";
import { routes } from "@/lib/routes.ts";
import { audit } from "@/server/audit.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { UserError } from "@/server/errors.ts";
import { notify } from "@/server/notify.ts";
import { progress } from "@/server/progress.ts";
import { dropFromPlan } from "@/server/plan/without.ts";
import { reportError } from "@/server/report.ts";
import { decide, type Makers } from "./decide.ts";
import { createPaused, launchFor, switchOn, writePlan, type Launch, type Outcome } from "./engine.ts";
import { buildSpec, loadLaunch, mediaUrls, nothingLaid, platformRows, type Laid, type LaunchData } from "./launch.ts";
import type { RunRef } from "./ledger.ts";
import { money, roundMoney } from "./budgets.ts";
import { CAN_PUBLISH, check, isReady, openRun, stateOf, type RunRow } from "./preflight.ts";
import { follow, settleCampaign, settlePlatform } from "./follow.ts";
import { makersFor } from "./makers.ts";
import { outcomeWords, type Outcome as Came } from "./outcome.ts";
import { claimFix, finishFix, prepareOffers, rejectionsOf, releaseFix, setRejection, settleReplaced } from "./rejection.ts";
import type { PreflightState } from "./types.ts";
import { isFinal, plainFailure, SETTLED } from "./words.ts";

export const refOf = (run: Pick<RunRow, "id" | "workspace_id" | "campaign_id">): RunRef => ({ workspaceId: run.workspace_id, campaignId: run.campaign_id, runId: run.id });
export const loadRun = async (ref: RunRef): Promise<RunRow> => must(await serviceDb().from("publish_runs").select("*").eq("id", ref.runId).eq("workspace_id", ref.workspaceId).eq("campaign_id", ref.campaignId).single());

/** How a job runs its parts: Inngest steps in the app, plain calls in tests. Each part can be repeated safely. */
export interface Steps { run<T>(id: string, fn: () => Promise<T>): Promise<T> }
export const plainSteps: Steps = { run: (_, fn) => fn() };

export interface Started { runId: string; alreadyRunning: boolean }
/** Claims the campaign and starts the job. A second click, in this tab or another, gets the run that is already going. */
export async function startRun(i: { workspaceId: string; campaignId: string; userId: string | null; makers?: Makers }): Promise<Started> {
  const db = serviceDb();
  const running = async (): Promise<Started | null> => {
    const run = ok(await db.from("publish_runs").select("id").eq("campaign_id", i.campaignId).eq("workspace_id", i.workspaceId).not("status", "in", "(preflight,needs_answer)").order("started_at", { ascending: false }).limit(1).maybeSingle());
    const campaign = ok(await db.from("campaigns").select("status").eq("id", i.campaignId).eq("workspace_id", i.workspaceId).maybeSingle());
    return run && campaign && !CAN_PUBLISH.includes(campaign.status) ? { runId: run.id, alreadyRunning: true } : null;
  };
  const open = await openRun(i.campaignId);
  if (!open || open.workspace_id !== i.workspaceId) {
    const had = await running();
    if (had) return had;
    throw new UserError("Check the campaign first, then publish it.");
  }
  // Ads and budgets may have changed since the check was shown
  const { run, decision } = await check(open, stateOf(open)?.answers ?? {}, i.makers);
  if (!isReady(decision.state)) throw new UserError(decision.state.questions.length ? "There is a question to answer before this can be published." : "There is nothing to publish. Every platform has been left out.");

  const claimed = must(await db.from("campaigns").update({ status: "publishing", error: null }).eq("id", i.campaignId).eq("workspace_id", i.workspaceId).in("status", CAN_PUBLISH).select("id"));
  if (!claimed.length) {
    const now = ok(await db.from("campaigns").select("status").eq("id", i.campaignId).maybeSingle());
    // The other click holds the campaign and is about to start this same run
    if (now?.status === "publishing") return { runId: run.id, alreadyRunning: true };
    const had = await running();
    if (had) return had;
    throw new UserError("This campaign cannot be published right now.");
  }
  ok(await db.from("publish_runs").update({ status: "publishing", requested_by: i.userId, started_at: new Date().toISOString() }).eq("id", run.id));
  try {
    await send("campaign/publish.requested", { workspaceId: i.workspaceId, campaignId: i.campaignId, runId: run.id }, { id: `publish-${run.id}` });
  } catch (e) {
    ok(await db.from("publish_runs").update({ status: "preflight" }).eq("id", run.id));
    ok(await db.from("campaigns").update({ status: "review" }).eq("id", i.campaignId).eq("status", "publishing"));
    reportError(e, "publish start");
    throw new UserError("Publishing could not be started. Nothing was sent. Try again in a moment.");
  }
  return { runId: run.id, alreadyRunning: false };
}

const laidOf = (s: PreflightState | null): Laid => (s ? { edits: s.edits, maxAds: s.maxAds, budgets: s.budgets, link: s.link, legalName: s.legalName, excluded: s.excluded, excludedAds: s.excludedAds } : nothingLaid());

/** The launch for one platform, built fresh from the database with the run's fixes over it. Null when nothing is left to run there. */
export async function launchOn(ref: RunRef, platform: Platform, o: { adIds?: string[] } = {}): Promise<Launch | null> {
  const run = await loadRun(ref);
  // A replacement belongs only on the platform that turned the first ad down
  const elsewhere = new Set(rejectionsOf(run).filter((r) => r.platform !== platform && r.replacedBy).map((r) => r.replacedBy));
  const data = await loadLaunch(ref.workspaceId, ref.campaignId, { adIds: o.adIds ?? run.ad_ids.filter((id) => !elsewhere.has(id)) });
  return launchFrom(data, run, platform);
}
async function launchFrom(data: LaunchData, run: RunRow, platform: Platform): Promise<Launch | null> {
  const setup = data.setups.find((s) => s.platform === platform);
  const spec = setup ? buildSpec(data, setup, laidOf(stateOf(run)), { runId: run.id, urls: await mediaUrls(data) }) : null;
  return setup && spec ? launchFor(refOf(run), { platform, platformName: setup.name, spec }) : null;
}

/**
 * Turns the check into facts: budgets, shortened text and left-out platforms are saved on the campaign, and every step is written down as waiting.
 * Gives back the platforms to work on.
 */
export async function prepareRun(ref: RunRef): Promise<Platform[]> {
  const db = serviceDb(), run = await loadRun(ref);
  if (run.status !== "publishing") return [];
  const state = stateOf(run), platforms = run.platforms as Platform[], added = state?.kind === "added";
  const data = await loadLaunch(ref.workspaceId, ref.campaignId, { adIds: run.ad_ids });
  if (state && !added) await commit(data, state);
  if (!added) ok(await db.from("campaign_platforms").update({ status: "publishing", error: null, updated_at: new Date().toISOString() }).eq("campaign_id", ref.campaignId).in("platform", platforms).neq("status", "live"));
  const names = new Map((await platformRows()).map((p) => [p.key, p.name]));
  await Promise.all(platforms.map(async (platform) => {
    const launch = await launchFrom(data, run, platform).catch((e: unknown) => { reportError(e, `publish plan ${platform}`, { runId: ref.runId }); return null; });
    // A platform that cannot be planned says why in its own part, where it stops nobody else
    const total = launch ? await writePlan(launch).catch((e: unknown) => { if (!isFinal(e)) reportError(e, `publish plan ${platform}`, { runId: ref.runId }); return 0; }) : 0;
    await progress({ workspaceId: ref.workspaceId, subject: { type: "campaign", id: ref.campaignId }, step: `publish.${platform}`, label: `Creating everything on ${names.get(platform) ?? platform}, switched off`, detail: { platform, runId: ref.runId, steps: total } });
  }));
  return platforms;
}
async function commit(data: LaunchData, s: PreflightState): Promise<void> {
  const db = serviceDb(), { campaign } = data;
  for (const b of s.budgets) ok(await db.from("budget_allocations").update({ daily_budget: b.daily, updated_at: new Date().toISOString() }).eq("campaign_id", campaign.id).eq("group_id", b.groupId).eq("platform", b.platform));
  if (s.excluded.length) {
    ok(await db.from("campaign_platforms").update({ status: "excluded", updated_at: new Date().toISOString() }).eq("campaign_id", campaign.id).in("platform", s.excluded).in("status", ["planned", "failed"]));
    ok(await db.from("budget_allocations").update({ daily_budget: 0, updated_at: new Date().toISOString() }).eq("campaign_id", campaign.id).in("platform", s.excluded));
    // Its budget went to the others, and the plan should say so. A launch never waits for that
    await dropFromPlan({ workspaceId: campaign.workspace_id, campaignId: campaign.id, platforms: s.excluded }).catch((e: unknown) => reportError(e, "publish plan without", { campaignId: campaign.id }));
  }
  // The text people see in the app is the text that runs
  for (const ad of data.ads) {
    const edits = s.edits.filter((e) => e.adId === ad.id && /^copy\.(headline|body)$/.test(e.field) && typeof e.value === "string" && e.value !== "");
    if (!edits.length) continue;
    const copy = structuredClone(ad.copy) as unknown as { platforms: Record<string, Record<string, unknown>> };
    for (const e of edits) if (copy.platforms[e.platform]) copy.platforms[e.platform]![e.field.slice(5)] = e.value;
    ok(await db.from("ads").update({ copy: copy as unknown as Json }).eq("id", ad.id));
  }
  const raised = s.dailyTotal > s.approvedDailyTotal + 0.005 && s.approvedDailyTotal > 0;
  const total = campaign.total_budget === null ? null : Number(campaign.total_budget);
  // Only after the person said yes to spending more
  const total_budget = raised && total && Object.values(s.answers).includes("raise") ? roundMoney((total * s.dailyTotal) / s.approvedDailyTotal, campaign.currency) : undefined;
  if (total_budget || s.link) ok(await db.from("campaigns").update({ ...(total_budget ? { total_budget } : {}), ...(s.link ? { landing_url: s.link } : {}) }).eq("id", campaign.id));
}

export interface PlatformOutcome { platform: Platform; ok: boolean; error: string | null }
const ROUNDS = 8;

/** One platform from first call to Live. It never throws for something the platform said, so the others carry on whatever happens here. */
export async function publishPlatform(steps: Steps, ref: RunRef, platform: Platform, key: string = platform): Promise<PlatformOutcome> {
  const created = await steps.run(`${key}-create`, () => attempt(ref, platform, createPaused));
  if (!created.ok) return failPlatform(steps, ref, platform, created.error, key);
  const on = await steps.run(`${key}-switch-on`, () => attempt(ref, platform, switchOn));
  if (!on.ok) return failPlatform(steps, ref, platform, on.error, key);
  await steps.run(`${key}-submitted`, () => submitted(ref, platform));
  await watch(steps, ref, platform, key);
  return { platform, ok: true, error: null };
}

async function watch(steps: Steps, ref: RunRef, platform: Platform, key: string): Promise<void> {
  for (let round = 1; round <= ROUNDS; round++) {
    // Reviews that take longer than this are picked up by the hourly check
    if (await steps.run(`${key}-review-${round}`, () => follow(ref, platform))) break;
  }
  await steps.run(`${key}-offers`, () => prepareOffers(ref.workspaceId, ref.campaignId, platform));
}

async function attempt(ref: RunRef, platform: Platform, work: (l: Launch) => Promise<Outcome>, adIds?: string[]): Promise<Outcome> {
  const name = (await platformRows()).find((p) => p.key === platform)?.name ?? platform;
  try {
    const launch = await launchOn(ref, platform, { adIds });
    return launch ? await work(launch) : { ok: false, error: `None of the ads in this campaign can run on ${name} any more.` };
  } catch (e) {
    if (isFinal(e)) return { ok: false, error: plainFailure(e, name) };
    throw e;
  }
}

async function submitted(ref: RunRef, platform: Platform): Promise<null> {
  const name = (await platformRows()).find((p) => p.key === platform)?.name ?? platform;
  ok(await serviceDb().from("campaign_platforms").update({ status: "in_review", error: null, updated_at: new Date().toISOString() }).eq("campaign_id", ref.campaignId).eq("platform", platform).in("status", ["planned", "publishing", "failed"]));
  const run = await loadRun(ref);
  if (stateOf(run)?.kind === "added") await settleReplaced(ref.campaignId, run.ad_ids, platform);
  await progress({ workspaceId: ref.workspaceId, subject: { type: "campaign", id: ref.campaignId }, step: `publish.${platform}`, label: `${name} is reviewing the ads`, detail: { platform, runId: ref.runId } });
  return null;
}

async function failPlatform(steps: Steps, ref: RunRef, platform: Platform, error: string, key: string): Promise<PlatformOutcome> {
  await steps.run(`${key}-failed`, async () => {
    const db = serviceDb(), name = (await platformRows()).find((p) => p.key === platform)?.name ?? platform;
    const run = await loadRun(ref);
    if (stateOf(run)?.kind === "added") {
      await settleReplaced(ref.campaignId, run.ad_ids, platform, error);
      const { status } = must(await db.from("campaigns").select("status").eq("id", ref.campaignId).single());
      await progress({ workspaceId: ref.workspaceId, subject: { type: "campaign", id: ref.campaignId }, step: `publish.${platform}`, label: `${name} did not accept the new ad`, status: "failed", detail: { platform, runId: ref.runId, message: error } });
      await notify({ workspaceId: ref.workspaceId, kind: "publish_failed", title: `${name} did not accept the new ad`, body: status === "live" ? `${error} The rest of the campaign keeps running.` : `${error} Nothing is spending on ${name}.`, href: routes.publish(ref.campaignId), dedupeKey: `publish-failed:${ref.runId}:${platform}` });
      return null;
    }
    ok(await db.from("campaign_platforms").update({ status: "failed", error, updated_at: new Date().toISOString() }).eq("campaign_id", ref.campaignId).eq("platform", platform).neq("status", "live"));
    const attempts = must(await db.from("publish_steps").select("attempt").eq("run_id", ref.runId).eq("platform", platform).order("attempt", { ascending: false }).limit(1))[0]?.attempt ?? 0;
    await progress({ workspaceId: ref.workspaceId, subject: { type: "campaign", id: ref.campaignId }, step: `publish.${platform}`, label: `${name} did not accept the campaign`, status: "failed", detail: { platform, runId: ref.runId, message: error } });
    await notify({ workspaceId: ref.workspaceId, kind: "publish_failed", title: `${name} did not accept the campaign`, body: `${error} Nothing is spending on ${name}.`, href: routes.publish(ref.campaignId), dedupeKey: `publish-failed:${ref.runId}:${platform}:${attempts}` });
    await audit({ workspaceId: ref.workspaceId, action: "publish.platform_failed", targetType: "campaign", targetId: ref.campaignId, detail: { platform, runId: ref.runId, error } });
    return null;
  });
  return { platform, ok: false, error };
}

/** Closes the run and the campaign's own status, and tells people once what came of it. Safe to call after a retry too. */
export async function finishRun(ref: RunRef): Promise<{ status: string }> {
  const db = serviceDb(), run = await loadRun(ref), added = stateOf(run)?.kind === "added";
  const platforms = run.platforms as Platform[];
  const steps = must(await db.from("publish_steps").select("platform, status").eq("run_id", ref.runId));
  const done = platforms.filter((p) => { const own = steps.filter((s) => s.platform === p); return own.length > 0 && own.every((s) => s.status === "done" || s.status === "skipped"); });
  const status = done.length === platforms.length ? "done" : done.length ? "partial" : "failed";
  ok(await db.from("publish_runs").update({ status, finished_at: new Date().toISOString() }).eq("id", ref.runId));
  if (added) for (const p of platforms) await settlePlatform(ref.workspaceId, ref.campaignId, p);
  await settleCampaign(ref.workspaceId, ref.campaignId);

  const [campaign, came, ads] = await Promise.all([db.from("campaigns").select("name").eq("id", ref.campaignId).single().then(must), standing(ref, run.ad_ids, platforms, done), added ? db.from("ads").select("name").in("id", run.ad_ids).then(must) : []]);
  const { label, good, notice } = outcomeWords(campaign.name, ads.map((a) => a.name), came);
  await progress({ workspaceId: ref.workspaceId, subject: { type: "campaign", id: ref.campaignId }, step: "publish", label, status: good ? "done" : "failed", detail: { runId: ref.runId, status } });
  if (notice) await notify({ workspaceId: ref.workspaceId, kind: good ? "published" : "publish_failed", title: notice.title, body: notice.body, href: routes.publish(ref.campaignId), dedupeKey: `${notice.key}:${ref.runId}` });
  await audit({ workspaceId: ref.workspaceId, actorId: run.requested_by, action: "publish.finished", targetType: "campaign", targetId: ref.campaignId, detail: { runId: ref.runId, status, platforms: done, daily: stateOf(run) ? money(stateOf(run)!.dailyTotal, stateOf(run)!.currency) : null } });
  return { status };
}

/** Where the ads of one run stand on each platform, by the platform's name. Having been created there does not mean that any of them runs. */
async function standing(ref: RunRef, adIds: string[], platforms: Platform[], done: Platform[]): Promise<Came> {
  const [rows, entities] = await Promise.all([platformRows(), serviceDb().from("platform_entities").select("platform, plain_status").eq("campaign_id", ref.campaignId).eq("level", "ad").in("ad_id", adIds).then(must)]);
  const out: Came = { on: [], waiting: [], down: [], failed: [] };
  for (const p of platforms) {
    const own = entities.filter((e) => e.platform === p).map((e) => e.plain_status as PlainStatus), name = rows.find((r) => r.key === p)?.name ?? p;
    const at = !done.includes(p) ? "failed" : own.some((s) => SETTLED.has(s) && s !== "rejected" && s !== "error") ? "on" : own.some((s) => !SETTLED.has(s)) ? "waiting" : "down";
    out[at].push(name);
  }
  return out;
}

/** The whole launch: every platform side by side, then the summary. */
export async function publishRun(steps: Steps, ref: RunRef): Promise<{ status: string; platforms: PlatformOutcome[] }> {
  const platforms = await steps.run("prepare", () => prepareRun(ref));
  if (!platforms.length) return { status: "skipped", platforms: [] };
  const settled = await Promise.allSettled(platforms.map((p) => publishPlatform(steps, ref, p)));
  const outcomes = await Promise.all(settled.map((s, i) => (s.status === "fulfilled" ? s.value : failPlatform(steps, ref, platforms[i]!, "Something went wrong on our side before this finished. Nothing is spending. Try again.", `${platforms[i]!}-stopped`))));
  const { status } = await steps.run("finish", () => finishRun(ref));
  return { status, platforms: outcomes };
}

/** Swaps a rejected ad for its replacement on one platform. The campaign, audience and every other ad stay as they are. */
export async function applyFix(steps: Steps, ref: RunRef, i: { platform: Platform; rejectedAdId: string; replacementAdId: string }, makers?: Makers): Promise<PlatformOutcome> {
  const { platform, replacementAdId } = i, key = `fix-${platform}`;
  const back = async (error: string): Promise<PlatformOutcome> => { await steps.run(`${key}-back`, async () => { await dropFix(ref, i, error); return null; }); return { platform, ok: false, error }; };
  const wrong = await steps.run(`${key}-check`, async () => {
    try { await claimFix(ref, i); return await fitAd(ref, platform, replacementAdId, makers); }
    catch (e) { if (e instanceof UserError) return e.message; throw e; }
  });
  if (wrong) return back(wrong);
  const only = [replacementAdId];
  const created = await steps.run(`${key}-create`, () => attempt(ref, platform, async (l) => { await writePlan(l); return createPaused(l); }, only));
  if (!created.ok) return back(created.error);
  const on = await steps.run(`${key}-switch-on`, () => attempt(ref, platform, switchOn, only));
  if (!on.ok) return back(on.error);
  await steps.run(`${key}-swapped`, async () => { await finishFix(ref, i); await settlePlatform(ref.workspaceId, ref.campaignId, platform); return null; });
  await watch(steps, ref, platform, key);
  await steps.run(`${key}-settled`, async () => { await settleCampaign(ref.workspaceId, ref.campaignId); return null; });
  return { platform, ok: true, error: null };
}

/** The swap did not work out: the offer is back, and a campaign with nothing else running waits for the person again. */
export async function dropFix(ref: RunRef, i: { platform: Platform; rejectedAdId: string }, error: string): Promise<void> {
  await releaseFix(ref, i, error);
  await settleCampaign(ref.workspaceId, ref.campaignId);
}

/** Runs the check for one more ad and adds its fixes to the run. Gives back the first problem only a person can solve. */
async function fitAd(ref: RunRef, platform: Platform, adId: string, makers?: Makers): Promise<string | null> {
  const [run, all] = await Promise.all([loadRun(ref), loadLaunch(ref.workspaceId, ref.campaignId, { adIds: [adId] })]);
  const state = stateOf(run), data = { ...all, setups: all.setups.filter((s) => s.platform === platform) };
  const { state: fitted } = await decide(data, { answers: {}, made: state?.made ?? [], kind: "added" }, makers ?? (await makersFor(ref.workspaceId, data)));
  if (fitted.questions[0]) return fitted.questions[0].text;
  if (state && fitted.edits.length) ok(await serviceDb().from("publish_runs").update({ preflight: JSON.parse(JSON.stringify({ ...state, edits: [...state.edits.filter((e) => e.adId !== adId || e.platform !== platform), ...fitted.edits.filter((e) => e.adId)], made: fitted.made })) as Json }).eq("id", run.id));
  return null;
}

/** Asks for one platform again. Parts that were created already are kept and never made twice. */
export async function requestRetry(i: { workspaceId: string; campaignId: string; platform: Platform; userId: string | null }): Promise<{ runId: string }> {
  const db = serviceDb();
  const run = ok(await db.from("publish_runs").select("id, status").eq("workspace_id", i.workspaceId).eq("campaign_id", i.campaignId).contains("platforms", [i.platform]).eq("preflight->>kind", "launch").in("status", ["publishing", "partial", "failed", "done"]).order("started_at", { ascending: false }).limit(1).maybeSingle());
  if (!run) throw new UserError("This campaign has not been published yet.");
  // The platform row is the claim, so two clicks start one retry
  const claimed = must(await db.from("campaign_platforms").update({ status: "publishing", error: null, updated_at: new Date().toISOString() }).eq("campaign_id", i.campaignId).eq("workspace_id", i.workspaceId).eq("platform", i.platform).eq("status", "failed").select("platform"));
  if (!claimed.length) throw new UserError("That platform is already being worked on.");
  ok(await db.from("campaigns").update({ status: "publishing", error: null }).eq("id", i.campaignId).eq("status", "failed"));
  try { await send("publish/platform.retry", { workspaceId: i.workspaceId, campaignId: i.campaignId, runId: run.id, platform: i.platform }); }
  catch (e) {
    ok(await db.from("campaign_platforms").update({ status: "failed", error: "The retry could not be started. Try again in a moment." }).eq("campaign_id", i.campaignId).eq("platform", i.platform));
    reportError(e, "publish retry");
    throw new UserError("The retry could not be started. Try again in a moment.");
  }
  return { runId: run.id };
}

export async function retryRun(steps: Steps, ref: RunRef, platform: Platform): Promise<PlatformOutcome> {
  await steps.run("plan-again", async () => {
    const launch = await launchOn(ref, platform).catch(() => null);
    if (launch) await writePlan(launch);
    const name = (await platformRows()).find((p) => p.key === platform)?.name ?? platform;
    await progress({ workspaceId: ref.workspaceId, subject: { type: "campaign", id: ref.campaignId }, step: `publish.${platform}`, label: `Trying ${name} again`, detail: { platform, runId: ref.runId } });
    return null;
  });
  const out = await publishPlatform(steps, ref, platform, `retry-${platform}`);
  await steps.run("finish", () => finishRun(ref));
  return out;
}

/** Marks what a crashed job left half way, so the screen offers a retry instead of waiting for ever. */
export async function abandonRun(ref: RunRef, message: string): Promise<void> {
  const db = serviceDb(), run = await loadRun(ref);
  for (const r of rejectionsOf(run)) if (r.status === "replacing") await setRejection(run.id, r.adId, r.platform, { status: "open", replacedBy: null, error: message }, "replacing");
  for (const p of stateOf(run)?.kind === "added" ? (run.platforms as Platform[]) : []) await settleReplaced(ref.campaignId, run.ad_ids, p, message);
  ok(await db.from("campaign_platforms").update({ status: "failed", error: message, updated_at: new Date().toISOString() }).eq("campaign_id", ref.campaignId).eq("status", "publishing"));
  ok(await db.from("publish_steps").update({ status: "failed", error_plain: message, finished_at: new Date().toISOString() }).eq("run_id", ref.runId).eq("status", "running"));
  const platforms = must(await db.from("campaign_platforms").select("platform, status").eq("campaign_id", ref.campaignId).in("status", ["in_review", "live", "failed"]));
  for (const p of platforms) await settlePlatform(ref.workspaceId, ref.campaignId, p.platform as Platform);
  await finishRun(ref);
}
