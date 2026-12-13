import "server-only";
import { randomUUID } from "node:crypto";
import type { z } from "zod";
import { BroxStudy, type BroxStudyInput } from "@marketone/core";
import type { Json } from "@marketone/core/db";
import { IntegrationError, type FalClient, type FalMedia, type FalSubmitInput, type ImageInput, type Integrations, type JudgeClient, type LlmClient, type Vendor } from "@marketone/integrations";
import { serverEnv } from "@/env.ts";
import { sourceFor, workspaceNow } from "@/server/clock.ts";
import { ok, serviceDb } from "@/server/db.ts";
import { workspaceEmails } from "@/server/email.ts";
import { getMedia, putMedia } from "@/server/media.ts";
import { memo } from "@/server/memo.ts";
import { reportError } from "@/server/report.ts";
import { doubled } from "./doubles.ts";
import { hide, places, sha, show } from "./replay-keys.ts";

/**
 * Answers of the writing, picture and judging services in a demo workspace are kept, so the same steps can be shown again without calling
 * anyone. Playing back is the "replay" switch on the demo page, and a step that was never recorded is made for real. Only people who can open
 * that page could ever play anything back, so nothing is kept for anybody else.
 */
const KEPT_DAYS = 90, FOLDER = "replay", SCHEME = "replay:";
const modes = memo<"record" | "play" | "off">(5_000);
export const forgetReplayMode = (workspaceId: string): void => modes.delete(workspaceId);
const modeOf = (workspaceId: string) => modes.get(workspaceId, async () => {
  if ((await sourceFor(workspaceId)) === "live") return "off";
  if (ok(await serviceDb().from("demo_settings").select("replay_mode").eq("workspace_id", workspaceId).maybeSingle())?.replay_mode) return "play";
  const { ADMIN_EMAILS: admins } = serverEnv();
  return admins.length > 0 && (await workspaceEmails(workspaceId)).some((e) => admins.includes(e.toLowerCase())) ? "record" : "off";
});
const todayIn = async (workspaceId: string) => (await workspaceNow(workspaceId)).toISOString().slice(0, 10);
const VENDOR = { llm: "llm", fal: "fal", job: "fal", panel: "brox", study: "brox", ticket: "brox", answer: "brox" } as const satisfies Record<string, Vendor>;
/** What a stand-in made up is kept apart, so it can never be played back as a real run. */
const prefix = (workspaceId: string, kind: keyof typeof VENDOR) => `${SCHEME}${workspaceId}:${kind}${doubled(VENDOR[kind]) ? "~" : ""}:`;

async function read<T>(key: string): Promise<T | null> {
  return (ok(await serviceDb().from("integration_cache").select("response").eq("key", key).maybeSingle())?.response ?? null) as T | null;
}
/** Keeping an answer must never fail the call that paid for it. */
async function keep(key: string, vendor: Vendor, value: unknown): Promise<void> {
  const { error } = await serviceDb().from("integration_cache").upsert({ key, vendor, response: value as NonNullable<Json>, created_at: new Date().toISOString(), expires_at: new Date(Date.now() + KEPT_DAYS * 86_400_000).toISOString() });
  if (error) reportError(new Error(`replay: ${error.message}`), "keep for replay");
}

/* ---------- Writing ---------- */

interface Kept { text: string; on: string; modelId: string; version: { templateKey: string; version: number } | null }
interface Asked { promptKey: string; vars: Record<string, string>; cacheable?: string; images?: ImageInput[]; schemaName?: string }

function llm(real: LlmClient, workspaceId: string): LlmClient {
  const keyOf = (kind: string, i: Asked) => {
    // "today" is written out in words as well, so it is left out and worked out dates are moved along instead
    const vars = Object.entries(i.vars).filter(([name]) => name !== "today").sort(([a], [b]) => (a < b ? -1 : 1));
    const { same, was } = places(JSON.stringify([i.promptKey, i.schemaName ?? null, vars, i.cacheable ?? null]));
    return { was, key: `${prefix(workspaceId, "llm")}${kind}:${i.promptKey}:${sha(same + (i.images ?? []).map((p) => sha(p.data)).join())}` };
  };
  const play = async (key: string, was: string[]) => { const kept = await read<Kept>(key); return kept && { ...kept, text: show(kept.text, was, kept.on, await todayIn(workspaceId)) }; };
  const record = async (key: string, was: string[], text: string, modelId: string, version: Kept["version"]) => keep(key, "llm", { text: hide(text, was), on: await todayIn(workspaceId), modelId, version } satisfies Kept);
  return {
    async object(i) {
      const mode = await modeOf(workspaceId);
      if (mode === "off") return real.object(i);
      const { was, key } = keyOf("object", i), kept = mode === "play" ? await play(key, was) : null;
      const parsed = kept && i.schema.safeParse(JSON.parse(kept.text));
      if (kept && parsed?.success) return { object: parsed.data as z.infer<typeof i.schema>, promptVersion: kept.version ?? { templateKey: i.promptKey, version: 1 }, modelId: kept.modelId, costUsd: 0 };
      const made = await real.object(i);
      await record(key, was, JSON.stringify(made.object), made.modelId, made.promptVersion);
      return made;
    },
    async text(i) {
      const mode = await modeOf(workspaceId);
      if (mode === "off") return real.text(i);
      const { was, key } = keyOf("text", i), kept = mode === "play" ? await play(key, was) : null;
      if (kept) return { text: kept.text, modelId: kept.modelId, costUsd: 0 };
      const made = await real.text(i);
      await record(key, was, made.text, made.modelId, null);
      return made;
    },
    async stream(i) {
      const mode = await modeOf(workspaceId);
      if (mode === "off") return real.stream(i);
      const { was, key } = keyOf("stream", i), kept = mode === "play" ? await play(key, was) : null;
      if (kept) return { textStream: (async function* () { yield kept.text; })(), done: Promise.resolve({ text: kept.text, costUsd: 0 }) };
      const made = await real.stream(i);
      return { textStream: made.textStream, done: made.done.then(async (d) => { await record(key, was, d.text, "", null); return d; }) };
    },
  };
}

/* ---------- Pictures, film and sound ---------- */

interface KeptFile { modelId: string; media: FalMedia; path: string }
function fal(real: FalClient, workspaceId: string, brandOf: () => Promise<string>): FalClient {
  // Links to uploads, and seeds made from new ids, change every run; the words, the shape and the number of pictures do not
  const keyOf = (i: FalSubmitInput) => `${prefix(workspaceId, "fal")}${sha(places(JSON.stringify([i.task, i.prompt ?? null, i.aspect ?? null, i.durationSeconds ?? null, i.text ?? null, i.voice ?? null, i.imageUrls?.length ?? 0])).same)}`;
  const jobKey = (requestId: string) => `${prefix(workspaceId, "job")}${requestId}`;
  const address = (v: string) => `${SCHEME}//${encodeURIComponent(v)}`, isKept = (url: string) => url.startsWith(`${SCHEME}//`), inside = (url: string) => decodeURIComponent(url.slice(`${SCHEME}//`.length));
  /** Results waiting to be downloaded: the recording is made from the same bytes, so nothing is fetched twice. */
  const waiting = new Map<string, { key: string; modelId: string; media: FalMedia }>();
  return {
    ...real,
    async submit(i) {
      const mode = await modeOf(workspaceId);
      if (mode === "off") return real.submit(i);
      const key = keyOf(i), kept = mode === "play" ? await read<KeptFile>(key) : null;
      if (kept) return { requestId: `${SCHEME}${randomUUID()}`, modelId: kept.modelId, statusUrl: address(key), responseUrl: address(key), estimatedCostUsd: 0, input: {} };
      const sent = await real.submit(i);
      await keep(jobKey(sent.requestId), "fal", { key });
      return sent;
    },
    status: async (s) => (isKept(s.statusUrl) ? { state: "done", position: null } : real.status(s)),
    async result(s) {
      if (isKept(s.responseUrl)) {
        const kept = await read<KeptFile>(inside(s.responseUrl));
        if (!kept) throw new IntegrationError({ vendor: "fal", kind: "not_found", message: "The recording is gone", plain: "The recorded picture is no longer there. Switch replay off to make a new one.", retryable: false });
        return [{ ...kept.media, url: address(kept.path) }];
      }
      const media = await real.result(s), first = media[0];
      const job = first && (await modeOf(workspaceId)) !== "off" ? await read<{ key: string }>(jobKey(s.requestId)) : null;
      if (first && job) { waiting.set(first.url, { key: job.key, modelId: s.modelId, media: first }); if (waiting.size > 200) waiting.delete(waiting.keys().next().value!); }
      return media;
    },
    async download(url) {
      if (isKept(url)) {
        const path = inside(url);
        if (!path.startsWith(`${workspaceId}/`)) throw new Error("That recording belongs to another workspace");
        const { bytes, mime } = await getMedia(path);
        return { bytes, mediaType: mime };
      }
      const file = await real.download(url), w = waiting.get(url);
      if (w) {
        waiting.delete(url);
        await brandOf().then((brandId) => putMedia({ workspaceId, brandId, folder: FOLDER, bytes: file.bytes, mime: file.mediaType }))
          .then(({ path }) => keep(w.key, "fal", { modelId: w.modelId, media: w.media, path } satisfies KeptFile)).catch((e) => reportError(e, "keep for replay"));
      }
      return file;
    },
  };
}

/* ---------- The pre-launch judge ---------- */

/** What a study was asked, by the id it was given. `kept` is set when its answers come from a recording. */
interface Ticket { key: string; was: string[]; kept: boolean }
function judge(real: JudgeClient, workspaceId: string): JudgeClient {
  // Picture links are signed and change every run
  const asked = (input: BroxStudyInput) => places(JSON.stringify({ ...input, items: input.items.map((i) => ({ ...i, imageUrls: undefined })) }));
  const studyKey = (same: string) => `${prefix(workspaceId, "study")}${sha(same)}`, ticketKey = (studyId: string) => `${prefix(workspaceId, "ticket")}${studyId}`;
  const answerKey = (study: string, twinRef: string, question: string) => `${prefix(workspaceId, "answer")}${sha(`${study}|${twinRef}|${question.trim().toLowerCase()}`)}`;
  return {
    adapter: real.adapter,
    async matchPanel(audience, size) {
      const mode = await modeOf(workspaceId);
      if (mode === "off") return real.matchPanel(audience, size);
      const key = `${prefix(workspaceId, "panel")}${sha(places(JSON.stringify([audience, size])).same)}`, kept = mode === "play" ? await read<Awaited<ReturnType<JudgeClient["matchPanel"]>>>(key) : null;
      if (kept) return kept;
      const made = await real.matchPanel(audience, size);
      await keep(key, "brox", made);
      return made;
    },
    async runStudy(input, idempotencyKey) {
      const mode = await modeOf(workspaceId);
      if (mode === "off") return real.runStudy(input, idempotencyKey);
      const { same, was } = asked(input), key = studyKey(same), kept = mode === "play" && (await read(key)) !== null;
      const studyId = kept ? `${SCHEME}${sha(`${idempotencyKey}|${key}`).slice(0, 32)}` : (await real.runStudy(input, idempotencyKey)).studyId;
      await keep(ticketKey(studyId), "brox", { key, was, kept } satisfies Ticket);
      return { studyId };
    },
    async getStudy(studyId) {
      if ((await modeOf(workspaceId)) === "off") return real.getStudy(studyId);
      const ticket = await read<Ticket>(ticketKey(studyId));
      if (ticket?.kept) {
        const kept = await read<{ text: string }>(ticket.key), study = kept && BroxStudy.safeParse(JSON.parse(show(kept.text, ticket.was, "1970-01-01", "1970-01-01")));
        if (study?.success) return { ...study.data, studyId };
        throw new IntegrationError({ vendor: "brox", kind: "not_found", message: "The recording is gone", plain: "The recorded test is no longer there. Switch replay off to run a new one.", retryable: false });
      }
      const study = await real.getStudy(studyId);
      if (ticket && study.status === "complete") await keep(ticket.key, "brox", { text: hide(JSON.stringify(study), ticket.was), studyId });
      return study;
    },
    async askTwin(i) {
      const mode = await modeOf(workspaceId), ticket = mode === "off" ? null : await read<Ticket>(ticketKey(i.studyId));
      if (!ticket) return real.askTwin(i);
      const key = answerKey(ticket.key, i.twinRef, i.question), kept = mode === "play" ? await read<{ answer: string }>(key) : null;
      if (kept) return kept;
      // The people behind a recorded study are still there, under the id it had when it was run
      const made = await real.askTwin({ ...i, studyId: ticket.kept ? ((await read<{ studyId: string }>(ticket.key))?.studyId ?? i.studyId) : i.studyId });
      await keep(key, "brox", made);
      return made;
    },
  };
}

/** Wraps a workspace's vendor clients. Live workspaces pass straight through. */
export function withReplay(workspaceId: string, real: Integrations): Integrations {
  const brandOf = async () => ok(await serviceDb().from("brands").select("id").eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(1).maybeSingle())?.id ?? "shared";
  return { ...real, llm: llm(real.llm, workspaceId), fal: fal(real.fal, workspaceId, brandOf), judge: judge(real.judge, workspaceId) };
}

/** Recordings are not tied to a row, so they go when the workspace does. The files are removed with its other files. */
export async function forgetRecordings(workspaceId: string): Promise<void> {
  ok(await serviceDb().from("integration_cache").delete().like("key", `${SCHEME}${workspaceId}:%`));
}

export const REPLAY_NOTICE = "Replay is on. Steps that were recorded before are played back instead of made again.";
/** For the app shell and the screens where ads are made. Null when nothing needs saying. */
export async function replayNotice(workspaceId: string): Promise<string | null> {
  const row = ok(await serviceDb().from("demo_settings").select("replay_mode, workspaces (ads_mode)").eq("workspace_id", workspaceId).maybeSingle());
  return row?.replay_mode && row.workspaces.ads_mode !== "live" ? REPLAY_NOTICE : null;
}

export interface Recorded { writing: number; media: number; studies: number; lastAt: string | null }
/** How much there is to play back. */
export async function recordedSteps(workspaceId: string): Promise<Recorded> {
  const of = async (kind: keyof typeof VENDOR) => {
    const r = await serviceDb().from("integration_cache").select("created_at", { count: "exact" }).like("key", `${prefix(workspaceId, kind)}%`).order("created_at", { ascending: false }).limit(1);
    return { last: ok(r)?.[0]?.created_at ?? null, count: r.count ?? 0 };
  };
  const [writing, media, studies] = await Promise.all([of("llm"), of("fal"), of("study")]);
  return { writing: writing.count, media: media.count, studies: studies.count, lastAt: [writing.last, media.last, studies.last].filter((x): x is string => x !== null).sort().at(-1) ?? null };
}
