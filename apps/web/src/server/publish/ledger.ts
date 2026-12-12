import "server-only";
import type { EntityLevel, PlainStatus, Platform } from "@marketone/core";
import type { Insert, Json, Row, Update } from "@marketone/core/db";
import { must, ok, serviceDb } from "@/server/db.ts";
import { KEY, type PlannedRequest, type StepResult } from "@marketone/connectors";
import { mask } from "./mask.ts";

export interface RunRef { workspaceId: string; campaignId: string; runId: string }
interface Ledger { step_key: string | null; external_id: string | null; fingerprint: string | null }
/** The ledger columns come from the publish_ledger migration. */
export type StepRow = Row<"publish_steps"> & Ledger;
type StepValues = Update<"publish_steps"> & Partial<Ledger>;
export const stepValues = (v: StepValues) => v as Update<"publish_steps">;

export const ON = "on:";
export const onKey = (level: EntityLevel, id: string | null) => `${ON}${level === "campaign" ? KEY.campaign : level === "group" ? KEY.group(id!) : KEY.ad(id!)}`;

/** A step another worker left in progress this long ago was interrupted, so someone else may take it over. */
const STALE_MS = 45_000;
const POLL_MS = 400;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function stepsOf(run: Pick<RunRef, "runId">, platform: Platform): Promise<StepRow[]> {
  return must(await serviceDb().from("publish_steps").select("*").eq("run_id", run.runId).eq("platform", platform).order("seq")) as StepRow[];
}

export interface Ledgered { /** Platform IDs by step key, whichever run made them. */ made: Record<string, string>; /** What each step was made from. */ prints: Record<string, string>; /** Ads that have been switched on. */ on: Set<string> }
/** Everything this campaign already has on a platform. */
export async function madeSoFar(campaignId: string, platform: Platform): Promise<Ledgered> {
  const db = serviceDb();
  const [steps, entities] = await Promise.all([
    db.from("publish_steps").select("*").eq("campaign_id", campaignId).eq("platform", platform).eq("status", "done").neq("kind", "activate").order("finished_at").then(must) as Promise<StepRow[]>,
    db.from("platform_entities").select("level, external_id, group_id, ad_id, plain_status").eq("campaign_id", campaignId).eq("platform", platform).order("created_at", { ascending: false }).then(must),
  ]);
  const out: Ledgered = { made: {}, prints: {}, on: new Set() };
  // Campaigns that were not launched by a run, such as past ones filled in for the demo, only have their objects
  for (const e of entities) {
    const key = e.level === "campaign" ? KEY.campaign : e.level === "group" ? (e.group_id ? KEY.group(e.group_id) : null) : e.ad_id ? KEY.ad(e.ad_id) : null;
    if (key) out.made[key] = e.external_id;
    if (e.ad_id && e.plain_status !== "created") out.on.add(e.ad_id);
  }
  for (const s of steps) if (s.step_key && s.external_id) { out.made[s.step_key] = s.external_id; if (s.fingerprint) out.prints[s.step_key] = s.fingerprint; }
  return out;
}

/** Opens finished steps of this run again, because what they were made from has changed. */
export async function reopen(run: RunRef, platform: Platform, keys: string[]): Promise<void> {
  if (keys.length) ok(await serviceDb().from("publish_steps").update({ status: "pending" }).eq("run_id", run.runId).eq("platform", platform).eq("status", "done").in("step_key" as "kind", keys));
}

type Planned = Pick<PlannedRequest, "key" | "kind" | "label" | "level" | "groupId" | "adId" | "method" | "url" | "body">;
/** Writes down every step before the first one is sent, so the screen can show what is coming. Steps that exist already are kept. */
export async function layOut(run: RunRef, platform: Platform, steps: Planned[]): Promise<StepRow[]> {
  const wanted = new Set(steps.map((s) => s.key));
  for (let attempt = 1; ; attempt++) {
    const had = await stepsOf(run, platform), known = new Set(had.map((s) => s.step_key));
    const fresh = steps.filter((s) => !known.has(s.key));
    if (!fresh.length) return had.filter((s) => wanted.has(s.step_key ?? ""));
    let seq = Math.max(0, ...had.map((s) => s.seq));
    const { error } = await serviceDb().from("publish_steps").insert(fresh.map((s) => ({
      workspace_id: run.workspaceId, run_id: run.runId, campaign_id: run.campaignId, platform, seq: ++seq, kind: s.kind, label: s.label, level: s.level, group_id: s.groupId?.split("#")[0] ?? null, ad_id: s.adId, method: s.method, url: mask(s.url) as string, request: mask(s.body) as Json, step_key: s.key,
    }) as unknown as Insert<"publish_steps">));
    // Another worker wrote the same plan a moment earlier: read it and add only what is missing
    if (error && (error.code !== DUPLICATE || attempt >= 5)) throw new Error(`Publish steps: ${error.message}`);
  }
}
const DUPLICATE = "23505";

/** Takes a step so only one worker sends it. Gives back the finished row instead when another worker got there first. */
export async function claim(step: StepRow): Promise<{ mine: boolean; row: StepRow }> {
  const db = serviceDb();
  for (;;) {
    const stale = new Date(Date.now() - STALE_MS).toISOString();
    const taken = must(await db.from("publish_steps").update({ status: "running", attempt: step.attempt + 1, started_at: new Date().toISOString(), finished_at: null, error_plain: null, error_raw: null })
      .eq("id", step.id).or(`status.in.(pending,failed),and(status.eq.running,started_at.lt.${stale})`).select("*")) as StepRow[];
    if (taken[0]) return { mine: true, row: taken[0] };
    const row = must(await db.from("publish_steps").select("*").eq("id", step.id).single()) as StepRow;
    if (row.status === "done" || row.status === "skipped") return { mine: false, row };
    await wait(POLL_MS);
  }
}

export const doneValues = (r: StepResult, status: PlainStatus | null = r.plainStatus): StepValues => ({
  status: "done", external_id: r.externalId, method: r.request.method, url: mask(r.request.url) as string, request: mask(r.request.body) as Json, response: mask(r.response) as Json,
  platform_status: r.platformStatus, plain_status: status, error_plain: null, error_raw: null, finished_at: new Date().toISOString(),
});

export async function failStep(id: string, i: { plain: string; raw?: unknown; request?: { method: string; url: string; body: unknown }; response?: unknown }): Promise<void> {
  ok(await serviceDb().from("publish_steps").update({
    status: "failed", plain_status: "error", error_plain: i.plain, error_raw: (mask(i.raw ?? null) as Json) ?? null, finished_at: new Date().toISOString(),
    ...(i.request ? { method: i.request.method, url: mask(i.request.url) as string, request: mask(i.request.body) as Json, response: mask(i.response ?? null) as Json } : {}),
  }).eq("id", id));
}
