import "server-only";
import { createHash } from "node:crypto";
import type { EntityLevel, Platform } from "@marketone/core";
import { KEY, NotEnabledError, parentKey, type AdConnector, type LaunchSpec, type PlannedRequest, type StepResult } from "@marketone/connectors";
import type { Json } from "@marketone/core/db";
import { connectorFor } from "@/server/connectors.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { writeWithMemory, type RowWrite } from "@/server/outbox.ts";
import { reportError } from "@/server/report.ts";
import { baseGroup } from "./launch.ts";
import { claim, doneValues, failStep, layOut, madeSoFar, onKey, reopen, stepsOf, stepValues, type RunRef, type StepRow } from "./ledger.ts";
import { mask } from "./mask.ts";
import { isFinal, plainFailure } from "./words.ts";

/** Uploads and ads that do not depend on each other go out side by side. The connector keeps to the platform's own rate limit. */
const AT_ONCE = 6;
const TRIES = 3;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type Outcome = { ok: true; made: number } | { ok: false; error: string };
export interface Launch { run: RunRef; platform: Platform; platformName: string; spec: LaunchSpec; connector: AdConnector }

export const launchFor = async (run: RunRef, i: { platform: Platform; platformName: string; spec: LaunchSpec }): Promise<Launch> => ({ run, ...i, connector: await connectorFor(run.workspaceId, i.platform) });

interface Switch { key: string; level: EntityLevel; groupId: string | null; adId: string | null; of: string; label: string }
/** Objects to switch on. The campaign comes last: until then nothing under it can spend, even when a call in between fails. */
function switches(spec: LaunchSpec): Switch[] {
  return [
    ...spec.groups.flatMap((g) => g.ads.map((a): Switch => ({ key: onKey("ad", a.adId), level: "ad", groupId: g.groupId, adId: a.adId, of: KEY.ad(a.adId), label: `Switch on the ad "${a.name}"` }))),
    ...spec.groups.map((g): Switch => ({ key: onKey("group", g.groupId), level: "group", groupId: g.groupId, adId: null, of: KEY.group(g.groupId), label: `Switch on the audience "${g.name}"` })),
    { key: onKey("campaign", null), level: "campaign", groupId: null, adId: null, of: KEY.campaign, label: "Switch on the campaign" },
  ];
}

/** What a step is made from: the ad's words, link and files, or one file. Null for parts an edit to an ad does not touch. */
function fingerprint(spec: LaunchSpec, step: PlannedRequest): string | null {
  const ads = spec.groups.flatMap((g) => g.ads), ad = step.adId ? ads.find((a) => a.adId === step.adId) : null;
  const from = ad ? [ad.copy.platforms[spec.platform], ad.link, ad.media.map((m) => [m.assetId, mask(m.url)])] : ads.flatMap((a) => a.media).filter((m) => step.key === KEY.media(m.assetId)).map((m) => mask(m.url)).slice(0, 1);
  return from.length ? createHash("sha256").update(JSON.stringify(from)).digest("hex").slice(0, 24) : null;
}

/** A live connector needs IDs that only the platform can look up, and those lookups are not switched on either. */
function requestsOf(l: Launch): PlannedRequest[] {
  try { return l.connector.buildRequests(l.spec); }
  catch (e) { throw l.connector.mode === "live" ? new NotEnabledError(l.platform, "The campaign") : e; }
}

/** What is left to do on this platform: steps this campaign has not had an answer for yet, then the switches. */
export async function planSteps(l: Launch): Promise<{ planned: PlannedRequest[]; switches: Switch[]; made: Record<string, string> }> {
  const [{ made, prints, on }, rows] = await Promise.all([madeSoFar(l.run.campaignId, l.platform), stepsOf(l.run, l.platform)]);
  const all = requestsOf(l), ads = l.spec.groups.flatMap((g) => g.ads);
  // An ad that was edited after a failed launch gets its parts made again, as long as it never ran
  const edited = all.filter((s) => {
    const print = made[s.key] && prints[s.key] ? fingerprint(l.spec, s) : null;
    return print && print !== prints[s.key] && (s.adId ? !on.has(s.adId) : ads.some((a) => !on.has(a.adId) && a.media.some((m) => KEY.media(m.assetId) === s.key)));
  });
  if (edited.length) { for (const s of edited) delete made[s.key]; await reopen(l.run, l.platform, edited.map((s) => s.key)); }
  const planned = all.filter((s) => !made[s.key] || rows.some((r) => r.step_key === s.key));
  // An object from an earlier launch is running already, so only new ones need switching on
  const own = new Set(planned.map((p) => p.key));
  return { planned, switches: switches(l.spec).filter((s) => own.has(s.of)), made };
}

/** Writes every step down as waiting. Nothing is sent. */
export async function writePlan(l: Launch): Promise<number> {
  const { planned, switches: later } = await planSteps(l);
  return (await layOut(l.run, l.platform, [...planned, ...later.map(asStep)])).length;
}
const asStep = (s: Switch) => ({ key: s.key, kind: "activate" as const, label: s.label, level: s.level, groupId: s.groupId, adId: s.adId, method: "POST" as const, url: "", body: null });

/**
 * Creates everything a platform needs, switched off, in the order its objects depend on each other. Each answer is saved with the object it made in
 * one transaction before the next step that needs it goes out, so running this again carries on after the last success.
 */
export async function createPaused(l: Launch): Promise<Outcome> {
  const { planned, made } = await planSteps(l);
  const rows = new Map((await layOut(l.run, l.platform, planned)).map((r) => [r.step_key!, r]));
  const refs = { ...made };
  const waiting = new Map(planned.filter((p) => !refs[p.key]).map((p) => [p.key, p]));
  const running = new Map<string, Promise<void>>();
  let failure: string | null = null, count = 0;

  while (waiting.size || running.size) {
    if (!failure) {
      for (const step of waiting.values()) {
        if (running.size >= AT_ONCE) break;
        if (!step.dependsOn.every((k) => refs[k])) continue;
        waiting.delete(step.key);
        running.set(step.key, one(step).finally(() => running.delete(step.key)));
      }
      if (!running.size && waiting.size) failure = "Some parts of this campaign could not be put together. Check the ads and try again.";
    }
    if (failure && !running.size) break;
    await Promise.race(running.values());
  }
  return failure ? { ok: false, error: failure } : { ok: true, made: count };

  async function one(step: PlannedRequest): Promise<void> {
    const { mine, row } = await claim(rows.get(step.key)!);
    if (!mine) { if (row.external_id) refs[step.key] = row.external_id; return; }
    try {
      const result = await send(() => l.connector.create(step, refs, l.spec));
      if (!result.ok || !result.externalId) {
        failure ??= result.error?.plain ?? `${l.platformName} did not confirm this step.`;
        await failStep(row.id, { plain: result.error?.plain ?? "The platform sent back no ID for this step.", raw: result.error?.raw, request: result.request, response: result.response });
        return;
      }
      await saveMade(l, step, row, result, refs);
      refs[step.key] = result.externalId;
      count++;
    } catch (e) {
      const plain = plainFailure(e, l.platformName);
      if (!isFinal(e)) reportError(e, `publish ${l.platform} ${step.key}`, { runId: l.run.runId });
      failure ??= plain;
      await failStep(row.id, { plain });
    }
  }
}

/** Short waits for a busy platform. Anything the platform refuses for good comes straight back. */
async function send(call: () => Promise<StepResult>): Promise<StepResult> {
  for (let n = 1; ; n++) {
    const r = await call();
    if (r.ok || !r.error?.retryable || n >= TRIES) return r;
    await wait(300 * 2 ** n);
  }
}

async function saveMade(l: Launch, step: PlannedRequest, row: StepRow, r: StepResult, refs: Record<string, string>): Promise<void> {
  const update = { table: "publish_steps", op: "update", values: stepValues({ ...doneValues(r), fingerprint: fingerprint(l.spec, step) }), match: { id: row.id } } as RowWrite;
  if (!step.level) { await writeWithMemory([update], []); return; }
  const group = step.level === "group" ? l.spec.groups.find((g) => g.groupId === step.groupId) : null;
  const parts = Object.fromEntries(step.dependsOn.filter((k) => /^(creative|media)/.test(k) && refs[k]).map((k) => [k, refs[k]!]));
  const bid = l.spec.advanced.bidStrategy;
  const entity: RowWrite<"platform_entities"> = {
    table: "platform_entities", op: "upsert", onConflict: ["platform", "connection_id", "external_id"],
    values: {
      workspace_id: l.run.workspaceId, campaign_id: l.run.campaignId, platform: l.platform, connection_id: l.spec.connection.id, level: step.level, external_id: r.externalId!, parent_external_id: r.parentExternalId ?? refs[parentKey(step) ?? ""] ?? null,
      group_id: step.groupId ? baseGroup(step.groupId) : null, ad_id: step.adId, related_ids: { ...parts, ...r.relatedIds }, platform_status: { word: r.platformStatus }, plain_status: "created",
      objective: l.spec.mapping.objective, bid_strategy: typeof bid === "string" ? bid : null, daily_budget: group ? group.dailyBudget : null, is_demo: l.spec.connection.mode === "demo", last_synced_at: new Date().toISOString(),
    },
  };
  const [entities] = await writeWithMemory([entity as RowWrite, update], []);
  const id = entities?.[0]?.id;
  if (typeof id === "string") ok(await serviceDb().from("publish_steps").update({ entity_id: id }).eq("id", row.id));
}

/** Switches everything on, from the ads up. Nothing is switched on until every object exists, so a half-built campaign can never spend. */
export async function switchOn(l: Launch): Promise<Outcome> {
  const { switches: wanted, made } = await planSteps(l);
  const missing = requestsOf(l).filter((s) => !made[s.key]);
  if (missing.length) return { ok: false, error: `${missing.length} ${missing.length === 1 ? "part is" : "parts are"} still missing on ${l.platformName}, so nothing was switched on.` };
  const rows = new Map((await layOut(l.run, l.platform, wanted.map(asStep))).map((r) => [r.step_key!, r]));
  let failure: string | null = null, count = 0;
  for (const level of ["ad", "group", "campaign"] as const) {
    const queue = wanted.filter((s) => s.level === level && rows.get(s.key)?.status !== "done");
    for (let i = 0; i < queue.length && !failure; i += AT_ONCE) await Promise.all(queue.slice(i, i + AT_ONCE).map(one));
    if (failure) return { ok: false, error: failure };
  }
  return { ok: true, made: count };

  async function one(s: Switch): Promise<void> {
    const { mine, row } = await claim(rows.get(s.key)!);
    if (!mine) return;
    const externalId = made[s.of]!;
    try {
      const result = await send(async () => (await l.connector.activate(l.spec, [{ level: s.level, externalId }]))[0]!);
      if (!result.ok) { failure ??= result.error!.plain; await failStep(row.id, { plain: result.error!.plain, raw: result.error!.raw, request: result.request, response: result.response }); return; }
      const entity = must(await serviceDb().from("platform_entities").select("id, objective, bid_strategy, daily_budget, group_id").eq("platform", l.platform).eq("connection_id", l.spec.connection.id).eq("external_id", externalId).single());
      const group = l.spec.groups.find((g) => g.groupId === s.groupId);
      await writeWithMemory([
        { table: "platform_entities", op: "update", values: { plain_status: "submitted", platform_status: { word: result.platformStatus } as Json }, match: { id: entity.id } } as RowWrite,
        { table: "publish_steps", op: "update", values: stepValues({ ...doneValues({ ...result, externalId }, "submitted"), entity_id: entity.id }), match: { id: row.id } } as RowWrite,
      ], s.level === "ad" ? [{
        workspaceId: l.run.workspaceId, kind: "platform_ads", idempotencyKey: `platform_ad:${l.platform}:${externalId}`,
        payload: { adId: s.adId, campaignId: l.run.campaignId, platform: l.platform, externalId, objective: entity.objective, bidStrategy: entity.bid_strategy, dailyBudget: group?.dailyBudget ?? null },
      }] : []);
      count++;
    } catch (e) {
      const plain = plainFailure(e, l.platformName);
      if (!isFinal(e)) reportError(e, `publish ${l.platform} ${s.key}`, { runId: l.run.runId });
      failure ??= plain;
      await failStep(row.id, { plain });
    }
  }
}
