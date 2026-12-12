import "server-only";
import sharp from "sharp";
import type { AspectRatio } from "@marketone/core";
import { must, ok, type Json, type Row } from "@marketone/core/db";
import { IntegrationError, type FalMedia, type FalSubmitInput } from "@marketone/integrations";
import { getMedia, putMedia } from "@/server/media.ts";
import { memo } from "@/server/memo.ts";
import type { GenDeps } from "./context.ts";
import { shortHash } from "./ids.ts";
import { attempt, type Attempt, type Steps } from "./steps.ts";

/** One paid job on fal, tied to one row in assets. The row is written first and holds the request id, so a replay picks the job up again instead of paying twice. */
export interface JobSpec {
  assetId: string; workspaceId: string; brandId: string; campaignId: string | null; adId: string | null;
  kind: Row<"assets">["kind"]; aspect: AspectRatio | null; position?: number;
  task: FalSubmitInput["task"]; prompt?: string; text?: string; voice?: string; durationSeconds?: number; seed?: number; extra?: Record<string, unknown>;
  /** Stored files sent along as pictures, in order. */
  inputPaths?: string[]; sourceAssetIds?: string[]; meta?: Record<string, Json>;
  /** What it should cost, held against the limit from the moment the job is claimed until the real cost is written. */
  expectedUsd?: () => Promise<number>;
  /** Runs right before money is spent, and not at all when the job was already sent or made. Throw to stop it. */
  before?: () => Promise<void>;
}
interface Saved { statusUrl: string; responseUrl: string; startedAt: number; meta?: Record<string, Json>; words?: Json }

const uploads = memo<string>(20 * 60_000, 300);
/** fal reads pictures by address, and the media bucket is private, so each file is handed over once and its address reused. */
const handOver = (deps: GenDeps, path: string) => uploads.get(path, async () => {
  const { bytes, mime } = await getMedia(path);
  const small = await sharp(bytes).rotate().resize({ width: 2048, height: 2048, fit: "inside", withoutEnlargement: true }).toFormat(mime === "image/jpeg" ? "jpeg" : "png", mime === "image/jpeg" ? { quality: 92 } : {}).toBuffer();
  return deps.ai.fal.upload(new Uint8Array(small), mime === "image/jpeg" ? "image/jpeg" : "image/png");
});

const cacheKey = (j: JobSpec) => shortHash([j.workspaceId, j.task, j.prompt ?? null, j.text ?? null, j.voice ?? null, j.aspect, j.durationSeconds ?? null, j.seed ?? null, j.extra ?? null, j.inputPaths ?? []]);

/** How long one sender has to hear back from fal before another may take over. */
const CLAIM_MS = 30_000;
type Claimed = { mine: true; stamp: string } | { mine: false; row: Row<"assets"> };
/** Only one caller may send a job. A step that timed out can still be running when its retry starts, so the second one waits for the first one's answer. */
async function claim(deps: GenDeps, j: JobSpec): Promise<Claimed> {
  const expected = (await j.expectedUsd?.()) ?? 0;
  for (;;) {
    const row = must(await deps.db.from("assets").select("*").eq("id", j.assetId).single());
    if (row.status === "ready" || (row.status === "running" && row.request_id)) return { mine: false, row };
    const held = (row.params as { claimedAt?: string } | null)?.claimedAt ?? null;
    if (row.status === "running" && held && Date.now() - Date.parse(held) < CLAIM_MS) { await new Promise((r) => setTimeout(r, 400)); continue; }
    const stamp = new Date().toISOString();
    let q = deps.db.from("assets").update({ status: "running", request_id: null, error: null, cost_usd: expected, params: { meta: j.meta ?? {}, claimedAt: stamp } }).eq("id", j.assetId).eq("status", row.status);
    q = held ? q.eq("params->>claimedAt", held) : q.is("params->>claimedAt", null);
    if (ok(await q.select("id"))?.length) return { mine: true, stamp };
  }
}

/** Sends the job, or returns the one already sent. */
export async function submitJob(deps: GenDeps, j: JobSpec): Promise<{ assetId: string; requestId: string | null; done: boolean }> {
  const key = cacheKey(j);
  ok(await deps.db.from("assets").upsert({
    id: j.assetId, workspace_id: j.workspaceId, brand_id: j.brandId, campaign_id: j.campaignId, ad_id: j.adId, kind: j.kind, aspect: j.aspect, position: j.position ?? 0,
    task: j.task, prompt: j.prompt ?? j.text ?? null, seed: j.seed ?? null, source_asset_ids: j.sourceAssetIds ?? [], cache_key: key, params: { meta: j.meta ?? {} },
  }, { onConflict: "id", ignoreDuplicates: true }));
  const twin = ok(await deps.db.from("assets").select("*").eq("cache_key", key).eq("status", "ready").eq("workspace_id", j.workspaceId).neq("id", j.assetId).not("storage_path", "is", null).limit(1))?.[0];
  const claimed = await claim(deps, j);
  if (!claimed.mine) return { assetId: j.assetId, requestId: claimed.row.request_id, done: claimed.row.status === "ready" };
  if (twin) {
    ok(await deps.db.from("assets").update({
      status: "ready", storage_path: twin.storage_path, mime: twin.mime, width: twin.width, height: twin.height, duration_seconds: twin.duration_seconds, model_id: twin.model_id, seed: twin.seed,
      cost_usd: 0, params: { ...(twin.params as object), meta: j.meta ?? {} } as NonNullable<Json>,
    }).eq("id", j.assetId));
    return { assetId: j.assetId, requestId: null, done: true };
  }
  try {
    await j.before?.();
    const imageUrls = j.inputPaths?.length ? await Promise.all(j.inputPaths.map((p) => handOver(deps, p))) : undefined;
    const s = await deps.ai.fal.submit({
      task: j.task, prompt: j.prompt, imageUrls, aspect: j.aspect ?? undefined, durationSeconds: j.durationSeconds, seed: j.seed, text: j.text, voice: j.voice, extra: j.extra,
      webhookUrl: deps.falWebhookUrl ?? undefined, ctx: { workspaceId: j.workspaceId, campaignId: j.campaignId, adId: j.adId },
    });
    const saved: Saved = { statusUrl: s.statusUrl, responseUrl: s.responseUrl, startedAt: Date.now(), meta: j.meta ?? {} };
    ok(await deps.db.from("assets").update({ request_id: s.requestId, model_id: s.modelId, cost_usd: s.estimatedCostUsd, params: saved as unknown as NonNullable<Json> }).eq("id", j.assetId));
    return { assetId: j.assetId, requestId: s.requestId, done: false };
  } catch (e) {
    // Nothing was sent, so the claim and the money held for it are given back
    const plain = e instanceof IntegrationError ? e.plain : "This could not be sent.";
    ok(await deps.db.from("assets").update({ status: "failed", cost_usd: 0, error: plain, params: { meta: j.meta ?? {} } }).eq("id", j.assetId).is("request_id", null));
    throw e;
  }
}

/** Looks at a job and, once it has finished, copies the file into our own storage straight away. */
export async function checkJob(deps: GenDeps, assetId: string): Promise<{ state: "waiting" | "ready" }> {
  const row = must(await deps.db.from("assets").select("*").eq("id", assetId).single());
  if (row.status === "ready") return { state: "ready" };
  const saved = row.params as unknown as Saved;
  const ref = { requestId: row.request_id ?? "", modelId: row.model_id ?? "", statusUrl: saved.statusUrl, responseUrl: saved.responseUrl };
  const s = await deps.ai.fal.status(ref);
  if (s.state === "queued" || s.state === "running") return { state: "waiting" };
  try {
    if (s.state === "failed") throw new IntegrationError({ vendor: "fal", kind: "invalid_output", message: s.error ?? "fal reported a failure", plain: "The picture could not be made.", retryable: false });
    await store(deps, row, saved, await deps.ai.fal.result(ref));
  } catch (e) {
    if (e instanceof IntegrationError && !e.retryable) ok(await deps.db.from("assets").update({ status: "failed", error: e.plain }).eq("id", assetId));
    throw e;
  }
  return { state: "ready" };
}

async function store(deps: GenDeps, row: Row<"assets">, saved: Saved, media: FalMedia[]): Promise<void> {
  const first = media[0];
  if (!first) throw new IntegrationError({ vendor: "fal", kind: "invalid_output", message: "fal returned no file", plain: "Nothing came back from the image service.", retryable: false });
  const file = await deps.ai.fal.download(first.url);
  let { bytes, mediaType } = file;
  let width = first.width, height = first.height;
  if (first.kind === "image") {
    const info = await sharp(bytes).metadata();
    width = info.width ?? width; height = info.height ?? height;
    if (!["image/png", "image/jpeg", "image/webp"].includes(mediaType)) { bytes = new Uint8Array(await sharp(bytes).png().toBuffer()); mediaType = "image/png"; }
  }
  const { path } = await putMedia({ workspaceId: row.workspace_id, brandId: row.brand_id, folder: `ads/${row.ad_id ?? row.campaign_id ?? "shared"}`, bytes, mime: mediaType });
  ok(await deps.db.from("assets").update({
    status: "ready", storage_path: path, mime: mediaType, width, height, duration_seconds: first.durationSeconds, seed: first.seed ?? row.seed, latency_ms: Date.now() - saved.startedAt,
    params: { ...saved, ...(first.timestamps ? { words: first.timestamps } : {}) } as unknown as NonNullable<Json>, error: null,
  }).eq("id", row.id));
}

const PAUSES = { image: [4, 3, 3, 4, 5, 6, 8, 10, 12, 15], long: [20, 12, 12, 15, 15, 20, 20, 30] };
/** With a webhook the wait ends when fal calls back, so checks in between can be rare. */
const PAUSES_WITH_WEBHOOK = { image: [12, 15, 20, 30], long: [60, 60, 90, 120] };

/** Send, wait without holding anything open, then collect. The same step names on a replay give the same job. */
export async function runJob(deps: GenDeps, steps: Steps, id: string, spec: JobSpec, maxSeconds: number): Promise<Attempt<{ assetId: string }>> {
  const sent = await attempt(steps, `${id}:send`, () => submitJob(deps, spec));
  if (!sent.ok) return sent;
  if (sent.value.done) return { ok: true, value: { assetId: spec.assetId } };
  const pauses = (deps.falWebhookUrl ? PAUSES_WITH_WEBHOOK : PAUSES)[spec.kind === "raw_video" || spec.kind === "music" ? "long" : "image"];
  for (let i = 0, waited = 0; waited < maxSeconds; i++) {
    const pause = pauses[Math.min(i, pauses.length - 1)] as number;
    waited += pause;
    if (deps.falWebhookUrl && sent.value.requestId) await steps.falEvent(`${id}:wait:${i}`, sent.value.requestId, pause);
    else await steps.sleep(`${id}:wait:${i}`, pause);
    const seen = await attempt(steps, `${id}:check:${i}`, () => checkJob(deps, spec.assetId));
    if (!seen.ok) return seen;
    if (seen.value.state === "ready") return { ok: true, value: { assetId: spec.assetId } };
  }
  await attempt(steps, `${id}:late`, async () => { ok(await deps.db.from("assets").update({ status: "failed", error: "This took too long." }).eq("id", spec.assetId).neq("status", "ready")); return null; });
  return { ok: false, kind: "timeout", plain: "This took too long to come back." };
}

export const wordsOf = (asset: Row<"assets">) => ((asset.params as unknown as Saved)?.words ?? []) as unknown as { text: string; start: number; end: number }[];
