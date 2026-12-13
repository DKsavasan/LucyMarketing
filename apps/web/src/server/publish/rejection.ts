import "server-only";
import { AdCopy, AdEditLlm, adEditFromLlm, type Platform } from "@marketone/core";
import type { Json, Row } from "@marketone/core/db";
import { send } from "@/inngest/client.ts";
import { routes } from "@/lib/routes.ts";
import { audit } from "@/server/audit.ts";
import { brandContext } from "@/server/brand/context.ts";
import { connectionsFor, connectorFor } from "@/server/connectors.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { UserError } from "@/server/errors.ts";
import { genDeps, loadContext } from "@/server/generation/context.ts";
import { withFrames, type SavedCopy } from "@/server/generation/copy.ts";
import { stableId } from "@/server/generation/ids.ts";
import { recordLineage } from "@/server/generation/record.ts";
import { familyVersion } from "@/server/generation/versions.ts";
import { integrationsFor } from "@/server/integrations.ts";
import { notify } from "@/server/notify.ts";
import { progress } from "@/server/progress.ts";
import { reportError } from "@/server/report.ts";
import { platformRows } from "./launch.ts";
import type { RunRef } from "./ledger.ts";
import type { Offer, Rejection } from "./types.ts";
import { platformWord } from "./words.ts";

type RunRow = Row<"publish_runs">;
type SetRejection = (name: "publish_set_rejection", args: { p_run: string; p_ad: string; p_platform: string; p_value: Json; p_expect: string | null }) => PromiseLike<{ data: boolean; error: { message: string } | null }>;
/** Changes one rejection on a run. With `expect` it only does so from that state, which is how a second click loses. */
export async function setRejection(runId: string, adId: string, platform: Platform, value: Partial<Rejection>, expect: Rejection["status"] | "none" | null = null): Promise<boolean> {
  const db = serviceDb();
  return ok(await (db.rpc.bind(db) as unknown as SetRejection)("publish_set_rejection", { p_run: runId, p_ad: adId, p_platform: platform, p_value: value as unknown as Json, p_expect: expect })) === true;
}
export const rejectionsOf = (run: Pick<RunRow, "rejection">): Rejection[] => (Array.isArray(run.rejection) ? (run.rejection as unknown as Rejection[]) : []);
export const rejectionOn = (run: Pick<RunRow, "rejection">, adId: string, platform: Platform) => rejectionsOf(run).find((r) => r.adId === adId && r.platform === platform) ?? null;
/** The newest run this ad was part of. */
export const runWith = async (campaignId: string, adId: string): Promise<RunRow | null> =>
  ok(await serviceDb().from("publish_runs").select("*").eq("campaign_id", campaignId).contains("ad_ids", [adId]).not("status", "in", "(preflight,needs_answer)").order("started_at", { ascending: false }).limit(1).maybeSingle());

const WRITING = "We are rewriting the text so it meets the rule.";
const rowOf = async (platform: Platform) => (await platformRows()).find((p) => p.key === platform);
const nameOf = async (platform: Platform) => (await platformRows()).find((p) => p.key === platform)?.name ?? platform;

/** Saves why a platform turned an ad down and what can be done about it. The second best ad is offered first, because it is ready to run. */
export async function noteRejection(i: { workspaceId: string; campaignId: string; platform: Platform; adId: string; reason: string | null; word: string }): Promise<void> {
  const db = serviceDb();
  const [run, ad, name] = await Promise.all([runWith(i.campaignId, i.adId), db.from("ads").select("*").eq("id", i.adId).single().then(must), nameOf(i.platform)]);
  const reason = i.reason ?? `${name} gave no reason.`;
  await notify({ workspaceId: i.workspaceId, kind: "ad_rejected", title: `${name} rejected "${ad.name}"`, body: reason, href: run ? routes.publish(i.campaignId) : routes.ad(i.campaignId, i.adId), dedupeKey: `rejected:${i.adId}:${i.platform}` });
  if (!run) return;
  const spare = await runnerUp(ad, i.platform);
  const offer: Offer = spare
    ? { kind: "runner_up", replacementAdId: spare.id, replacementName: spare.name, text: `Use the runner-up "${spare.name}" instead?`, before: null, after: null }
    : { kind: "none", replacementAdId: null, replacementName: null, text: WRITING, before: null, after: null };
  const added = await setRejection(run.id, i.adId, i.platform, { adName: ad.name, reason, platformWord: i.word, offer, status: "open", replacedBy: null, error: null }, "none");
  if (added) await progress({ workspaceId: i.workspaceId, subject: { type: "campaign", id: i.campaignId }, step: `publish.${i.platform}.rejected`, label: `${name} rejected "${ad.name}"`, status: "info", detail: { platform: i.platform, adId: i.adId, reason } });
}

/** The best ad that was kept in reserve for this audience, has words for this platform and has not been used there. */
async function runnerUp(ad: Row<"ads">, platform: Platform): Promise<Row<"ads"> | null> {
  const db = serviceDb();
  const [spares, files, used, setting] = await Promise.all([
    db.from("ads").select("*").eq("campaign_id", ad.campaign_id).eq("group_id", ad.group_id).eq("status", "runner_up").order("judge_score", { ascending: false, nullsFirst: false }).order("id").then(must),
    db.from("assets").select("ad_id").eq("campaign_id", ad.campaign_id).eq("status", "ready").not("storage_path", "is", null).not("ad_id", "is", null).then(must),
    db.from("platform_entities").select("ad_id").eq("campaign_id", ad.campaign_id).eq("platform", platform).eq("level", "ad").then(must),
    db.from("campaign_platforms").select("formats").eq("campaign_id", ad.campaign_id).eq("platform", platform).maybeSingle().then(ok),
  ]);
  const taken = new Set(used.map((u) => u.ad_id)), finished = new Set(files.map((f) => f.ad_id)), formats = setting?.formats ?? [];
  const fits = spares.filter((s) => !taken.has(s.id) && (s.format === "text" || finished.has(s.id)) && AdCopy.safeParse(s.copy).data?.platforms[platform] && (!formats.length || formats.includes(s.format)));
  return fits.find((s) => s.format === ad.format) ?? fits[0] ?? null;
}

/** Rejections that another job read from the platform first. Without a note here nobody could do anything about them. */
async function noteMissed(workspaceId: string, campaignId: string, platform: Platform): Promise<void> {
  const db = serviceDb();
  const refused = must(await db.from("platform_entities").select("ad_id, review_reason, platform_status").eq("workspace_id", workspaceId).eq("campaign_id", campaignId).eq("platform", platform).eq("level", "ad").eq("plain_status", "rejected").not("ad_id", "is", null));
  if (!refused.length) return;
  const known = new Set(must(await db.from("publish_runs").select("rejection").eq("campaign_id", campaignId).not("rejection", "is", null)).flatMap(rejectionsOf).filter((r) => r.platform === platform).map((r) => r.adId));
  const words = (await rowOf(platform))?.statuses;
  for (const e of refused) if (!known.has(e.ad_id!)) await noteRejection({ workspaceId, campaignId, platform, adId: e.ad_id!, reason: e.review_reason, word: platformWord(e.platform_status, "rejected", words) ?? "" });
}

/** Writes a corrected text for rejections that have no runner-up. The picture stays, only this platform's words change. */
export async function prepareOffers(workspaceId: string, campaignId: string, platform: Platform): Promise<number> {
  await noteMissed(workspaceId, campaignId, platform);
  const runs = must(await serviceDb().from("publish_runs").select("*").eq("workspace_id", workspaceId).eq("campaign_id", campaignId).not("rejection", "is", null));
  const open = runs.flatMap((run) => rejectionsOf(run).filter((r) => r.platform === platform && r.status === "open" && r.offer.kind === "none" && r.offer.text === WRITING).map((r) => ({ run, r })));
  await Promise.all(open.map(async ({ run, r }) => {
    const offer = await rewrite(run, r).catch((e: unknown) => { reportError(e, "publish rewrite"); return null; });
    await setRejection(run.id, r.adId, platform, { offer: offer ?? { kind: "none", replacementAdId: null, replacementName: null, text: "Change the ad and send the new version.", before: null, after: null } }, "open");
  }));
  return open.length;
}

async function rewrite(run: RunRow, r: Rejection): Promise<Offer | null> {
  const db = serviceDb(), { platform } = r;
  const ad = must(await db.from("ads").select("*").eq("id", r.adId).single());
  const copy = AdCopy.parse(ad.copy), own = copy.platforms[platform], name = await nameOf(platform);
  if (!own) return null;
  const [{ llm }, brand, banned] = await Promise.all([integrationsFor(run.workspace_id), brandContext(run.workspace_id, ad.brand_id), db.from("banned_phrases").select("phrase").or(`workspace_id.is.null,workspace_id.eq.${run.workspace_id}`).limit(200).then(must)]);
  const { object } = await llm.object({
    task: "ad_edit", promptKey: "ad_edit", schema: AdEditLlm, schemaName: "AdEditLlm", ctx: { workspaceId: run.workspace_id, campaignId: run.campaign_id, adId: ad.id },
    vars: {
      instruction: `${name} rejected this ad. Change only the ${name} text so it meets the rule, and keep the offer. The reason ${name} gave is: ${JSON.stringify(r.reason)}`,
      selected: `platforms.${platform}`, ad: JSON.stringify(copy), visual: "Stays as it is.", locks: "None.", brandContext: brand.text,
      facts: brand.facts.filter((f) => ad.fact_ids.includes(f.id)).map((f) => `- ${f.text}`).join("\n") || "None.", platforms: name, banned: banned.map((b) => b.phrase).join(", ") || "None.",
    },
  });
  const changes = object.changes.filter((c) => c.path === `platforms.${platform}.headline` || c.path === `platforms.${platform}.body`);
  const edit = adEditFromLlm({ ...object, changes }, { copy, locks: [] });
  const changed = edit.changed[0];
  if (!changed) return null;
  const id = stableId("rejection-fix", run.id, platform, ad.id), adName = `${ad.name}, reworded`;
  const { id: _, created_at: _c, updated_at: _u, embedding: _e, judge_score: _s, judge_rank: _r, tested: _t, approved_at: _a, approved_by: _b, ...same } = ad;
  // It only joins the spare ads once its files are there, so half a copy is never offered
  ok(await db.from("ads").upsert({ ...same, id, name: adName, based_on_ad_id: ad.based_on_ad_id ?? ad.id, version: (await familyVersion({ db }, ad)) + 1, status: "archived", copy: withFrames(edit.copy, ad.copy as unknown as SavedCopy) as unknown as Json }, { onConflict: "id" }));
  const assets = must(await db.from("assets").select("*").eq("ad_id", ad.id).eq("status", "ready").not("storage_path", "is", null));
  // The request that made a file belongs to the first copy of it
  if (assets.length) ok(await db.from("assets").upsert(assets.map(({ created_at: _ac, ...a }) => ({ ...a, id: stableId(id, a.id), ad_id: id, request_id: null, cache_key: null, cost_usd: 0, source_asset_ids: [a.id], params: a.params ?? {} })), { onConflict: "id" }));
  ok(await db.from("ads").update({ status: "runner_up" }).eq("id", id));
  // Learning can do without this; the offer cannot wait for it
  await (async () => { const deps = await genDeps(run.workspace_id); await recordLineage(deps, await loadContext(deps, run.campaign_id), id); })().catch((e: unknown) => reportError(e, "publish lineage"));
  return { kind: "fixed_text", replacementAdId: id, replacementName: adName, text: edit.reply || `Use this wording on ${name} instead?`, before: changed.before, after: changed.after };
}

/** Said about a campaign none of whose ads may run. */
export const allDown = (names: string[]): string => `${new Intl.ListFormat("en", { type: "conjunction" }).format(names)} turned down every ad. Nothing is spending.`;

/** The person took the offer. Starts the swap once, however often it is pressed. */
export async function requestFix(i: { workspaceId: string; campaignId: string; runId: string; platform: Platform; adId: string }): Promise<void> {
  const db = serviceDb();
  const given = ok(await db.from("publish_runs").select("*").eq("id", i.runId).eq("workspace_id", i.workspaceId).eq("campaign_id", i.campaignId).maybeSingle());
  // An ad added later has a run of its own, so the newest run is not always the one this rejection is kept on
  const run = given && !rejectionOn(given, i.adId, i.platform) ? await runWith(i.campaignId, i.adId) : given;
  const r = run ? rejectionOn(run, i.adId, i.platform) : null;
  if (!run || !r) throw new UserError("That rejection could not be found. Refresh the page.");
  if (r.status !== "open") return;
  const replacementAdId = r.offer.replacementAdId;
  if (!replacementAdId) throw new UserError("There is nothing to swap in yet. Change this ad to send it again, or leave it out.");
  if (!(await setRejection(run.id, i.adId, i.platform, { status: "replacing", replacedBy: replacementAdId, error: null, since: new Date().toISOString() }, "open"))) return;
  const woken = must(await db.from("campaigns").update({ status: "publishing", error: null }).eq("id", i.campaignId).eq("workspace_id", i.workspaceId).eq("status", "failed").select("id")).length > 0;
  try { await send("publish/fix.accepted", { workspaceId: i.workspaceId, campaignId: i.campaignId, runId: run.id, platform: i.platform, rejectedAdId: i.adId, replacementAdId }); }
  catch (e) {
    reportError(e, "publish fix");
    await setRejection(run.id, i.adId, i.platform, { status: "open", replacedBy: null }, "replacing");
    if (woken) ok(await db.from("campaigns").update({ status: "failed", error: allDown([await nameOf(i.platform)]) }).eq("id", i.campaignId).eq("status", "publishing"));
    throw new UserError("The swap could not be started. Try again in a moment.");
  }
}

/** Checks the swap again on the server and makes the replacement part of the launch. */
export async function claimFix(ref: RunRef, i: { platform: Platform; rejectedAdId: string; replacementAdId: string }): Promise<void> {
  const db = serviceDb();
  const [ads, entity] = await Promise.all([
    db.from("ads").select("*").eq("workspace_id", ref.workspaceId).eq("campaign_id", ref.campaignId).in("id", [i.rejectedAdId, i.replacementAdId]).then(must),
    db.from("platform_entities").select("plain_status, review_reason").eq("campaign_id", ref.campaignId).eq("platform", i.platform).eq("ad_id", i.rejectedAdId).eq("level", "ad").order("created_at", { ascending: false }).limit(1).maybeSingle().then(ok),
  ]);
  const rejected = ads.find((a) => a.id === i.rejectedAdId), replacement = ads.find((a) => a.id === i.replacementAdId);
  if (!rejected || !replacement || replacement.id === rejected.id || replacement.group_id !== rejected.group_id || !["runner_up", "ready", "approved"].includes(replacement.status)) throw new UserError("That replacement is not part of this campaign any more.");
  if (entity?.plain_status !== "rejected") throw new UserError("The platform has not rejected that ad.");
  const values = { status: "replacing" as const, replacedBy: replacement.id, error: null };
  const known = (await setRejection(ref.runId, rejected.id, i.platform, values, "open")) || (await setRejection(ref.runId, rejected.id, i.platform, values, "replacing"));
  if (!known) {
    // Accepted from the results page for a rejection the publish run never saw
    const name = await nameOf(i.platform);
    await setRejection(ref.runId, rejected.id, i.platform, { adName: rejected.name, reason: entity.review_reason ?? `${name} gave no reason.`, platformWord: "", offer: { kind: "runner_up", replacementAdId: replacement.id, replacementName: replacement.name, text: "", before: null, after: null }, ...values }, "none");
  }
  ok(await db.from("ads").update({ status: "approved", approved_at: replacement.approved_at ?? new Date().toISOString() }).eq("id", replacement.id));
}

/** The replacement exists and is switched on: the rejected ad is turned off and the swap is written down. */
export async function finishFix(ref: RunRef, i: { platform: Platform; rejectedAdId: string; replacementAdId: string }): Promise<void> {
  const db = serviceDb();
  const [run, ads, name, old] = await Promise.all([
    db.from("publish_runs").select("ad_ids").eq("id", ref.runId).single().then(must), db.from("ads").select("id, name").in("id", [i.rejectedAdId, i.replacementAdId]).then(must), nameOf(i.platform),
    db.from("platform_entities").select("*").eq("campaign_id", ref.campaignId).eq("platform", i.platform).eq("ad_id", i.rejectedAdId).eq("level", "ad").then(must),
  ]);
  // A rejected ad cannot run, so failing to switch it off as well is no reason to stop
  await Promise.all(old.map(async (e) => {
    const [connector, connection] = [await connectorFor(ref.workspaceId, i.platform), (await connectionsFor(ref.workspaceId)).find((c) => c.id === e.connection_id)];
    if (connection) await connector.pause(connection, { level: "ad", externalId: e.external_id, parentExternalId: e.parent_external_id });
  })).catch((e) => reportError(e, "publish pause rejected ad"));
  const title = (id: string) => ads.find((a) => a.id === id)?.name ?? "the ad";
  if (!run.ad_ids.includes(i.replacementAdId)) ok(await db.from("publish_runs").update({ ad_ids: [...run.ad_ids, i.replacementAdId] }).eq("id", ref.runId));
  await setRejection(ref.runId, i.rejectedAdId, i.platform, { status: "replaced", replacedBy: i.replacementAdId, error: null });
  await progress({ workspaceId: ref.workspaceId, subject: { type: "campaign", id: ref.campaignId }, step: `publish.${i.platform}.rejected`, label: `"${title(i.replacementAdId)}" took the place of "${title(i.rejectedAdId)}" on ${name}`, status: "done", detail: { platform: i.platform, adId: i.replacementAdId } });
  await audit({ workspaceId: ref.workspaceId, action: "publish.ad_swapped", targetType: "ad", targetId: i.rejectedAdId, detail: { platform: i.platform, replacementAdId: i.replacementAdId, runId: ref.runId } });
}

/** The person changed a rejected ad and sends the new version: it stands in for every rejected version of the same ad on those platforms. */
export async function replaceRejected(campaignId: string, ad: Pick<Row<"ads">, "id" | "based_on_ad_id">, platforms: Platform[]): Promise<void> {
  if (!ad.based_on_ad_id) return;
  const db = serviceDb();
  const [runs, family] = await Promise.all([
    db.from("publish_runs").select("*").eq("campaign_id", campaignId).not("rejection", "is", null).then(must),
    db.from("ads").select("id").eq("campaign_id", campaignId).or(`id.eq.${ad.based_on_ad_id},based_on_ad_id.eq.${ad.based_on_ad_id}`).then(must),
  ]);
  const same = new Set(family.map((f) => f.id));
  for (const run of runs) for (const r of rejectionsOf(run)) if (r.status === "open" && r.adId !== ad.id && same.has(r.adId) && platforms.includes(r.platform)) await setRejection(run.id, r.adId, r.platform, { status: "replacing", replacedBy: ad.id, error: null, since: new Date().toISOString() }, "open");
}

/** The new version is on the platform, or, with an error, could not be put there, and then the rejected one waits for an answer again. */
export async function settleReplaced(campaignId: string, adIds: string[], platform: Platform, error: string | null = null): Promise<void> {
  const runs = must(await serviceDb().from("publish_runs").select("*").eq("campaign_id", campaignId).not("rejection", "is", null));
  for (const run of runs) for (const r of rejectionsOf(run)) {
    if (r.platform === platform && r.status === "replacing" && r.replacedBy && adIds.includes(r.replacedBy)) await setRejection(run.id, r.adId, platform, error ? { status: "open", replacedBy: null, error } : { status: "replaced", error: null }, "replacing");
  }
}

/** Puts the offer back, with what went wrong. */
export async function releaseFix(ref: RunRef, i: { platform: Platform; rejectedAdId: string }, error: string): Promise<void> {
  await setRejection(ref.runId, i.rejectedAdId, i.platform, { status: "open", replacedBy: null, error }, "replacing");
  await progress({ workspaceId: ref.workspaceId, subject: { type: "campaign", id: ref.campaignId }, step: `publish.${i.platform}.rejected`, label: "The swap did not work", status: "failed", detail: { platform: i.platform, message: error } });
}
