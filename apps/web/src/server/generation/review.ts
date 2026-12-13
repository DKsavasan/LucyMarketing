import "server-only";
import { graphemeLength, Platform, type BroxStudy, type PlatformCopy } from "@marketone/core";
import { must, ok, type Db, type Row } from "@marketone/core/db";
import { send } from "@/inngest/client.ts";
import type { WorkspaceAccess } from "@/server/contract.ts";
import { UserError } from "@/server/errors.ts";
import { integrationsFor } from "@/server/integrations.ts";
import { notTwice } from "@/server/limits.ts";
import { progress } from "@/server/progress.ts";
import { mustBeOpenToday } from "@/server/spending.ts";
import { assetPlan } from "./aspects.ts";

import { forgetContext, loadContext, type GenContext, type GenDeps } from "./context.ts";
import { copyOf, nameFor, type SavedCopy } from "./copy.ts";
import { recordEdits } from "./edit.ts";
import { valueAt } from "./value.ts";
import { rejoinFilm } from "./film.ts";
import { applyLimits, buttonsFor } from "./limits.ts";
import { adConcept } from "./look.ts";
import { recordLineage, asJson } from "./record.ts";
import { composeImages } from "./render.ts";
import { adIdOf, createAds } from "./select.ts";
import { budgetOf, capNotice } from "./spend.ts";
import { isStalled } from "./stalled.ts";
import { settleScore, shownNow } from "./tested.ts";
import { batchKey } from "./batch.ts";
import { wantsPhoto } from "./photos.ts";
import { familyVersion, hasStandIn, isOnPlatform, newVersion } from "./versions.ts";

export type Who = Pick<WorkspaceAccess, "workspace" | "user"> & { db: Db };

export async function adIn(who: Who, adId: string): Promise<Row<"ads">> {
  const ad = ok(await who.db.from("ads").select("*").eq("id", adId).eq("workspace_id", who.workspace.id).maybeSingle());
  if (!ad) throw new UserError("That ad could not be found. It may have been removed.");
  return ad;
}
async function campaignIn(who: Who, campaignId: string): Promise<Row<"campaigns">> {
  const row = ok(await who.db.from("campaigns").select("*").eq("id", campaignId).eq("workspace_id", who.workspace.id).maybeSingle());
  if (!row) throw new UserError("That campaign could not be found. It may have been removed.");
  return row;
}
const notBusy = (ad: Row<"ads">) => { if (ad.status === "generating") throw new UserError("This ad is still being made. Try again when it is ready."); };
const hasText = (ad: Row<"ads">) => { if (!ad.copy) throw new UserError("This ad has no text yet."); };

// ---------- Deciding ----------

export async function approve(who: Who, adId: string): Promise<{ status: string }> {
  const ad = await adIn(who, adId);
  notBusy(ad); hasText(ad);
  if (ad.status === "failed" || ad.status === "archived") throw new UserError("This ad was not finished, so it cannot run. Make it again first.");
  ok(await who.db.from("ads").update({ status: "approved", approved_at: new Date().toISOString(), approved_by: who.user.id }).eq("id", ad.id));
  return { status: "approved" };
}

/** Every ad that was picked, in one go. Runners-up and ads that are still being made are left as they are. */
export async function approveAll(who: Who, i: { campaignId: string; groupId?: string }): Promise<{ approved: number; stillMaking: number }> {
  const campaign = await campaignIn(who, i.campaignId);
  let q = who.db.from("ads").update({ status: "approved", approved_at: new Date().toISOString(), approved_by: who.user.id }).eq("campaign_id", campaign.id).eq("status", "ready").not("copy", "is", null);
  if (i.groupId) q = q.eq("group_id", i.groupId);
  const approved = ok(await q.select("id")) ?? [];
  const making = ok(await who.db.from("ads").select("id").eq("campaign_id", campaign.id).eq("status", "generating")) ?? [];
  if (!approved.length && !making.length) {
    const had = ok(await who.db.from("ads").select("id").eq("campaign_id", campaign.id).eq("status", "approved").limit(1)) ?? [];
    if (!had.length) throw new UserError("There are no finished ads to approve yet.");
  }
  return { approved: approved.length, stillMaking: making.length };
}

export async function decline(who: Who, adId: string): Promise<{ status: string }> {
  const ad = await adIn(who, adId);
  notBusy(ad);
  if (await isOnPlatform({ db: who.db }, ad.id)) throw new UserError("This ad is already with the platforms. Pause it in Results instead.");
  ok(await who.db.from("ads").update({ status: "declined", approved_at: null, approved_by: null }).eq("id", ad.id));
  return { status: "declined" };
}

export async function restore(who: Who, adId: string): Promise<{ status: string }> {
  const ad = await adIn(who, adId);
  hasText(ad);
  if (ad.status !== "declined") return { status: ad.status };
  ok(await who.db.from("ads").update({ status: "ready" }).eq("id", ad.id));
  return { status: "ready" };
}

/** Puts a runner-up, or an idea that was never made, in the place of a picked ad. Without `insteadOf` it is simply added. */
export async function swapIn(deps: GenDeps, who: Who, i: { runnerUpId?: string; conceptId?: string; insteadOf?: string }): Promise<{ adId: string; making: boolean }> {
  const out = i.insteadOf ? await adIn(who, i.insteadOf) : null;
  if (out) {
    notBusy(out);
    if (await isOnPlatform(deps, out.id)) throw new UserError("This ad is already with the platforms. Swap it from the publish page instead.");
  }
  const concept = i.conceptId ? ok(await who.db.from("concepts").select("*").eq("id", i.conceptId).eq("workspace_id", who.workspace.id).maybeSingle()) : null;
  let next = i.runnerUpId ? await adIn(who, i.runnerUpId) : concept ? ok(await who.db.from("ads").select("*").eq("id", adIdOf(concept.id)).maybeSingle()) : null;
  if (!next && !concept) throw new UserError("That idea could not be found. It may have been removed.");
  if (out && (next?.group_id ?? concept?.group_id) !== out.group_id) throw new UserError("These two ads are for different audiences.");
  let making = false;
  if (!next?.copy || next.status === "failed" || next.status === "archived") {
    const row = concept ?? (next?.concept_id ? ok(await who.db.from("concepts").select("*").eq("id", next.concept_id).maybeSingle()) : null);
    if (!row) throw new UserError("That idea could not be found. It may have been removed.");
    const ctx = await loadContext(deps, row.campaign_id);
    await roomToSpend(ctx);
    const [adId] = await createAds(deps, ctx, [row]);
    ok(await who.db.from("ads").update({ status: "generating", error: null }).eq("id", adId as string));
    ok(await who.db.from("concepts").update({ status: "selected" }).eq("id", row.id));
    next = await adIn(who, adId as string);
    await askRedo(who, next, {});
    making = true;
  } else {
    notBusy(next);
    if (next.status !== "approved") ok(await who.db.from("ads").update({ status: "ready", judge_rank: out?.judge_rank ?? next.judge_rank }).eq("id", next.id));
  }
  if (out && out.id !== next.id) ok(await who.db.from("ads").update({ status: "runner_up", judge_rank: null, approved_at: null, approved_by: null }).eq("id", out.id));
  return { adId: next.id, making };
}

// ---------- Changing ----------

const FIELDS = { platforms: ["headline", "body", "button", "brandName", "displayUrl"], overlay: ["headline", "sub", "price", "button"], frames: ["headline", "sub"] } as const;
const FIELD = /^(?:platforms\.(meta|tiktok|snapchat|reddit|x)\.(headline|body|button|brandName|displayUrl)|overlay\.(headline|sub|price|button)|frames\.(\d)\.(headline|sub))$/;
export const isField = (path: string): boolean => FIELD.test(path);
/** A lock covers one field, everything on one platform, one field on every platform, the picture or the script. */
export const isLock = (path: string): boolean => isField(path) || /^(visual|script|overlay|platforms\.(meta|tiktok|snapchat|reddit|x)|platforms\.\*\.(headline|body|button))$/.test(path);
const NAMES: Record<string, string> = { headline: "headline", body: "text", button: "button", brandName: "brand name", displayUrl: "web address", sub: "second line", price: "price" };
const REQUIRED = new Set<string>(["headline", "body", "button"]);
const MAX_ON_PICTURE = 120;

export interface FieldEdited { adId: string; value: string | null; /** The video is being put together again with the new words. */ film: boolean }
/** The owner's own words, saved as typed. Only the words on the picture are drawn again; no new picture is paid for. */
export async function editField(deps: GenDeps, who: Who, i: { adId: string; field: string; value: string; key: string }): Promise<FieldEdited> {
  if (!isField(i.field)) throw new UserError("That part of the ad cannot be changed here.");
  let ad = await adIn(who, i.adId);
  notBusy(ad); hasText(ad);
  forgetContext(ad.campaign_id);
  const ctx = await loadContext(deps, ad.campaign_id);
  const [root, second, third] = i.field.split(".") as [keyof typeof FIELDS, string, string | undefined];
  const name = (third ?? second) as string, value = i.value.trim();
  if (!value && (root === "platforms" ? REQUIRED.has(name) : name === "headline")) throw new UserError(`The ${NAMES[name]} cannot be empty.`, "value");
  if (root !== "platforms" && graphemeLength(value) > MAX_ON_PICTURE) throw new UserError(`Text on the picture can have up to ${MAX_ON_PICTURE} characters. This has ${graphemeLength(value)}.`, "value");
  const copy = copyOf(ad), next = structuredClone(copy) as SavedCopy;
  const before = valueAt(copy, i.field);
  let saved: string | null = value || null;
  if (root === "platforms") {
    const platform = Platform.parse(second), target = next.platforms[platform] as PlatformCopy | undefined;
    if (!target) throw new UserError("This ad does not run on that platform.");
    const label = ctx.platformRows.find((p) => p.key === platform)?.name ?? platform;
    if (name === "button") {
      const { values } = buttonsFor(ctx.rules[platform] ?? [], ctx.plan.goal);
      if (values.length && !values.includes(value)) throw new UserError(`${label} does not offer that button. Pick one from the list.`, "value");
    }
    (target as unknown as Record<string, unknown>)[name] = saved;
    const fitted = applyLimits({ platforms: { [platform]: target }, overlay: next.overlay }, ctx.rules, ctx.plan.goal);
    const long = fitted.tooLong.find((t) => t.field === name);
    if (long) throw new UserError(`On ${label} the ${NAMES[name]} can have up to ${long.max} characters. This has ${long.measure(long.text)}.`, "value");
    next.platforms[platform] = fitted.copy.platforms[platform];
    saved = valueAt(next, i.field);
  } else if (root === "overlay") (next.overlay as Record<string, unknown>)[name] = saved;
  else {
    const frame = next.frames?.[Number(second)];
    if (!frame) throw new UserError("That card is no longer part of this ad.");
    (frame as unknown as Record<string, unknown>)[name] = saved;
  }
  if (saved === before) return { adId: ad.id, value: saved, film: false };

  const shown = await shownNow(deps.db, ad.id);
  // An ad that is running keeps running as it was; the change goes into a new version to approve
  if (await isOnPlatform(deps, ad.id)) {
    const id = await newVersion(deps, ad, { key: i.key, version: (await familyVersion(deps, ad)) + 1, why: `A new version of "${ad.name}" with your change.` });
    ok(await who.db.from("ads").update({ status: "ready" }).eq("id", id));
    ad = await adIn(who, id);
  }
  ok(await who.db.from("ads").update({ copy: asJson(next), ...(i.field === "overlay.headline" ? { name: nameFor(value) } : {}) }).eq("id", ad.id));
  const drawn = root !== "platforms" || ad.id !== i.adId;
  if (drawn && ad.format !== "text" && ad.visual_spec) await composeImages(deps, ctx, ad.id, assetPlan(ctx, (await adConcept(deps, ad.id)).concept.format));
  await recordEdits(deps, ctx, ad.id, { key: i.key, instruction: null, by: who.user.id, changes: [{ path: i.field, before, after: saved }] });
  if (ad.id === i.adId) await settleScore(deps.db, ad.id, shown);
  return { adId: ad.id, value: saved, film: ad.format === "video" && (root === "overlay" || ad.id !== i.adId) };
}
/** The slow part of a text change on a video: the end card and captions are joined to the same shots again. */
export async function refreshFilm(deps: GenDeps, i: { campaignId: string; adId: string }): Promise<void> {
  const ctx = await loadContext(deps, i.campaignId);
  if (await rejoinFilm(deps, ctx, i.adId)) await recordLineage(deps, ctx, i.adId);
}

export async function setLocks(who: Who, i: { adId: string; locks: string[] }): Promise<{ locks: string[] }> {
  const ad = await adIn(who, i.adId);
  const locks = [...new Set(i.locks)].sort();
  if (!locks.every(isLock)) throw new UserError("That part of the ad cannot be locked.");
  ok(await who.db.from("ads").update({ locks }).eq("id", ad.id));
  return { locks };
}

/** Stops before anything is started that the limits would end halfway. */
async function roomToSpend(ctx: GenContext): Promise<void> {
  await mustBeOpenToday();
  const b = await budgetOf(ctx);
  if (b.left <= 0.05) throw new UserError(capNotice(b.cap));
}

/** Hands an ad to the background job. Returns the key that its progress lines carry. */
export async function askRedo(who: Pick<Who, "workspace">, ad: Row<"ads">, o: { instruction?: string | null; hookOnly?: boolean; asNewVersion?: boolean; /** Several ads asked for in one go. */ batch?: string }): Promise<{ key: string }> {
  const key = o.batch ? batchKey(o.batch, ad.id) : crypto.randomUUID();
  await send("ad/regenerate.requested", { workspaceId: who.workspace.id, campaignId: ad.campaign_id, adId: ad.id, instruction: o.instruction ?? null, hookOnly: o.hookOnly ?? false, asNewVersion: o.asNewVersion ?? false }, { id: key });
  return { key };
}
export async function requestRedo(deps: GenDeps, who: Who, i: { adId: string; instruction?: string | null; hookOnly?: boolean; asNewVersion?: boolean }): Promise<{ key: string; newVersion: boolean }> {
  const ad = await adIn(who, i.adId);
  notBusy(ad);
  await roomToSpend(await loadContext(deps, ad.campaign_id));
  await notTwice(`redo:${ad.id}`, [i.instruction ?? null, i.hookOnly ?? false, i.asNewVersion ?? false]);
  if (!ad.copy) ok(await who.db.from("ads").update({ status: "generating", error: null }).eq("id", ad.id));
  return { ...(await askRedo(who, ad, i)), newVersion: i.asNewVersion === true || (await isOnPlatform(deps, ad.id)) };
}

export async function requestVariants(deps: GenDeps, who: Who, i: { adId: string; count: number; instruction: string }): Promise<{ key: string }> {
  const ad = await adIn(who, i.adId);
  notBusy(ad); hasText(ad);
  await roomToSpend(await loadContext(deps, ad.campaign_id));
  await notTwice(`variants:${ad.id}`, [i.count, i.instruction]);
  const key = crypto.randomUUID();
  await send("ad/variants.requested", { workspaceId: who.workspace.id, campaignId: ad.campaign_id, adId: ad.id, count: i.count, instruction: i.instruction }, { id: key });
  return { key };
}

/** Tries again for every ad that was finished with the brand's own photo, a first draft or a still picture. */
export async function retryImages(deps: GenDeps, who: Who, campaignId: string): Promise<{ ads: number }> {
  const campaign = await campaignIn(who, campaignId);
  forgetContext(campaign.id);
  const ctx = await loadContext(deps, campaign.id);
  await roomToSpend(ctx);
  const ads = ok(await who.db.from("ads").select("*").eq("campaign_id", campaign.id).in("status", ["ready", "approved", "runner_up"]).not("error", "is", null)) ?? [];
  const open: Row<"ads">[] = [];
  for (const ad of ads) {
    const waiting = await hasStandIn(deps, ctx, ad);
    // Any other note is about the words or a detail to look at, and those stay as they are
    if ((waiting.pictures || waiting.film) && !(await isOnPlatform(deps, ad.id))) open.push(ad);
  }
  if (!open.length) throw new UserError(ads.some((a) => wantsPhoto(a.error)) ? "Add a photo first, then try the pictures again." : "Every ad already has its own pictures.");
  await notTwice(`pictures:${campaign.id}`);
  const batch = crypto.randomUUID();
  await Promise.all(open.map(async (ad) => {
    const { key } = await askRedo(who, ad, { batch });
    await progress({ workspaceId: who.workspace.id, subject: { type: "ad", id: ad.id }, step: "edit", label: "Trying the pictures again", detail: { key } });
  }));
  return { ads: open.length };
}

/** Picks up a campaign where some or all ads are missing. Ads that are finished stay as they are. */
export async function makeMissing(deps: GenDeps, who: Who, campaignId: string): Promise<null> {
  const campaign = await campaignIn(who, campaignId);
  // A campaign that says it is being made while nothing happens any more can be started again as well; the new job takes the old one's place
  const stuck = campaign.status === "generating" && (await isStalled(deps.db, campaign, who.workspace));
  if (!(stuck || ["review", "failed"].includes(campaign.status)) || !campaign.plan) throw new UserError(campaign.status === "generating" ? "Your ads are already being made." : "Ads for this campaign cannot be made right now.");
  forgetContext(campaign.id);
  await roomToSpend(await loadContext(deps, campaign.id));
  const saved = must(await who.db.from("campaigns").update({ status: "generating", error: null }).eq("id", campaign.id).select("updated_at").single());
  await send("campaign/generate.requested", { workspaceId: who.workspace.id, campaignId: campaign.id }, { id: `generate:${campaign.id}:${saved.updated_at}` });
  return null;
}

export async function requestGeneric(who: Who, campaignId: string): Promise<null> {
  const campaign = await campaignIn(who, campaignId);
  const had = campaign.compare_generic as { status?: string } | null;
  if (had?.status === "running" && Date.now() - Date.parse(campaign.updated_at) < 5 * 60_000) return null;
  if (!campaign.plan) throw new UserError("Plan this campaign first.");
  ok(await who.db.from("campaigns").update({ compare_generic: { status: "running", request: campaign.request_text ?? "" } }).eq("id", campaign.id));
  await send("campaign/generic.requested", { workspaceId: who.workspace.id, campaignId: campaign.id }, { id: crypto.randomUUID() });
  return null;
}

/** One follow-up question to one person in a test that has finished. */
export async function ask(who: Who, i: { studyId: string; twinRef: string; question: string }): Promise<{ answer: string; simulated: boolean }> {
  const study = ok(await who.db.from("brox_studies").select("external_study_id, result, adapter, status").eq("id", i.studyId).eq("workspace_id", who.workspace.id).maybeSingle());
  const result = study?.result as unknown as BroxStudy | null;
  if (!study?.external_study_id || study.status !== "complete" || !result) throw new UserError("That test could not be found, or it has not finished yet.");
  if (!result.twinAnswers.some((a) => a.twinRef === i.twinRef)) throw new UserError("That person did not take part in this test.");
  const { answer } = await (await integrationsFor(who.workspace.id)).judge.askTwin({ studyId: study.external_study_id, twinRef: i.twinRef, question: i.question });
  return { answer, simulated: study.adapter === "simulated" };
}
