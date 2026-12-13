import { createHash, createPublicKey, verify, type JsonWebKey, type KeyObject } from "node:crypto";
import { createFalClient } from "@fal-ai/client";
import { ModelRegistryRow } from "@marketone/core";
import { callVendor } from "./lib/call.ts";
import { IntegrationError, type CallContext, type ErrorKind, type FalClient, type FalMedia, type FalSubmitInput, type IntegrationConfig, type IntegrationDeps } from "./types.ts";

type Price = ModelRegistryRow["price"];
type Job = Parameters<FalClient["status"]>[0];
type Json = Record<string, unknown>;

export interface FalOptions { fetch?: typeof fetch }

const JWKS_URL = "https://rest.fal.ai/.well-known/jwks.json";
const JWKS_MAX_AGE_MS = 24 * 60 * 60 * 1000;
/** Keys can rotate, so a signature that fails against cached keys earns one fresh look, at most this often. */
const JWKS_RECHECK_MS = 5 * 60 * 1000;
const WEBHOOK_TOLERANCE_SECONDS = 300;
const MAX_DOWNLOAD_BYTES = 200 * 1024 * 1024;
const MEDIA_TYPES = /^(image|video|audio)\/[\w.+-]+$/;
const NO_CONTEXT: CallContext = { workspaceId: null };

const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const numberOrNull = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const fail = (kind: ErrorKind, message: string, plain: string, more: { status?: number; cause?: unknown; retryable?: boolean } = {}) => new IntegrationError({ vendor: "fal", kind, message, plain, ...more });

// ---------------------------------------------------------------------------
// Request: our neutral names to the model's own fields, as described in the registry row
// ---------------------------------------------------------------------------

interface FieldRule {
  name: string; format?: "string" | "list" | "first" | "integer" | "integer_string" | "seconds_suffix" | "milliseconds";
  maxLength?: number; maxItems?: number; min?: number; max?: number; allowed?: (string | number)[]; map?: Record<string, unknown>; default?: unknown;
}
interface InputMap { required?: string[]; fields?: Record<string, FieldRule>; defaults?: Json }

const NEUTRAL = ["prompt", "imageUrls", "aspect", "durationSeconds", "seed", "text", "voice"] as const;
const WORDS_FOR: Record<string, string> = { prompt: "a description", imageUrls: "a picture", text: "the words to say", durationSeconds: "a length", aspect: "a shape", voice: "a voice" };

function applyRule(key: string, rule: FieldRule, given: unknown): { sent: unknown; neutral: unknown } | null {
  let value = given ?? rule.default;
  if (value === undefined || value === null || (Array.isArray(value) && value.length === 0)) return null;
  if (typeof value === "number") {
    if (rule.min !== undefined) value = Math.max(rule.min, value as number);
    if (rule.max !== undefined) value = Math.min(rule.max, value as number);
  }
  if (rule.allowed?.length && !rule.allowed.includes(value as string | number)) {
    if (typeof value === "number") {
      const wanted = value;
      const steps = rule.allowed.filter((a): a is number => typeof a === "number").sort((a, b) => a - b);
      value = steps.find((a) => a >= wanted) ?? steps.at(-1) ?? value;
    } else if (rule.default !== undefined) value = rule.default;
    else throw fail("invalid_input", `fal input ${key}: ${String(value)} is not one of ${rule.allowed.join(", ")}`, "That option is not available for this model.");
  }
  if (typeof value === "string" && rule.maxLength !== undefined && value.length > rule.maxLength) {
    if (key === "text") throw fail("invalid_input", `fal input text is ${value.length} characters, over ${rule.maxLength}`, `That script is too long for one voice-over. Keep it under ${rule.maxLength.toLocaleString("en")} characters.`);
    value = value.slice(0, rule.maxLength).replace(/\s+\S*$/, "");
  }
  const neutral = value;
  if (rule.map) {
    if (!Object.hasOwn(rule.map, String(value))) throw fail("invalid_input", `fal input ${key}: no mapping for ${String(value)}`, `This model cannot make the ${key === "aspect" ? `shape ${String(value)}` : `option ${String(value)}`}.`);
    value = rule.map[String(value)];
  }
  switch (rule.format) {
    case "list": { const list = Array.isArray(value) ? value : [value]; return { sent: list.slice(0, rule.maxItems ?? list.length), neutral: list.slice(0, rule.maxItems ?? list.length) }; }
    case "first": { const first: unknown = Array.isArray(value) ? value[0] : value; return { sent: first, neutral: [first] }; }
    case "integer": return { sent: Math.round(Number(value)), neutral };
    case "integer_string": return { sent: String(Math.round(Number(value))), neutral };
    case "seconds_suffix": return { sent: `${Math.round(Number(value))}s`, neutral };
    case "milliseconds": return { sent: Math.round(Number(value) * 1000), neutral };
    default: return { sent: value, neutral };
  }
}

/** Builds the model's own input from a registry row's params.input. `used` holds what was really asked for, for pricing. */
export function buildFalInput(params: Json, i: Omit<FalSubmitInput, "ctx">): { input: Json; used: Json } {
  const spec: InputMap = isObject(params.input) ? (params.input as InputMap) : {};
  const fields = spec.fields ?? {};
  const { useFallback: _useFallback, ...extra } = i.extra ?? {};
  const given: Json = { ...extra, ...Object.fromEntries(NEUTRAL.filter((k) => i[k] !== undefined).map((k) => [k, i[k]])) };
  const input: Json = { ...(spec.defaults ?? {}) };
  const used: Json = {};
  for (const [key, rule] of Object.entries(fields)) {
    const r = applyRule(key, rule, given[key]);
    if (r) { input[rule.name] = r.sent; used[key] = r.neutral; }
  }
  for (const key of spec.required ?? []) {
    if (used[key] === undefined || used[key] === "") throw fail("invalid_input", `fal input is missing ${key} for ${i.task}`, `This step needs ${WORDS_FOR[key] ?? key} first.`);
  }
  // Anything in extra that the row does not name is already in the model's own words.
  for (const [key, value] of Object.entries(extra)) if (!fields[key]) input[key] = value;
  return { input, used };
}

/** A price from the registry row and what the request asks for. The real bill can differ a little. */
export function falCost(price: Price, input: Json, used: Json): { costUsd: number; units: Record<string, number> } {
  const rate = price.output;
  const seconds = numberOrNull(used.durationSeconds) ?? 0;
  switch (price.unit) {
    case "image": {
      const images = numberOrNull(input.num_images) ?? 1;
      const sent = Array.isArray(used.imageUrls) ? used.imageUrls.length : 0;
      return { costUsd: images * rate + sent * price.input, units: { images, imagesIn: sent } };
    }
    case "second": return { costUsd: seconds * rate, units: { seconds } };
    case "minute": return { costUsd: Math.ceil(seconds / 60) * rate, units: { minutes: Math.ceil(seconds / 60) } };
    case "thousand_chars": { const characters = String(used.text ?? used.prompt ?? "").length; return { costUsd: (characters / 1000) * rate, units: { characters } }; }
    default: return { costUsd: rate, units: { calls: 1 } };
  }
}

// ---------------------------------------------------------------------------
// Response: every model's output shape to FalMedia
// ---------------------------------------------------------------------------

const OUTPUT_KEYS: [string, FalMedia["kind"]][] = [["images", "image"], ["image", "image"], ["videos", "video"], ["video", "video"], ["audio", "audio"], ["audio_file", "audio"], ["audio_url", "audio"]];
const TYPE_BY_EXTENSION: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", avif: "image/avif", mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", m4a: "audio/mp4" };
const TYPE_BY_KIND: Record<FalMedia["kind"], string> = { image: "image/png", video: "video/mp4", audio: "audio/mpeg" };

const typeFromUrl = (url: string) => { const data = /^data:([\w/+.-]+)/.exec(url)?.[1]; if (data) return data; const ext = /\.([a-z0-9]+)(?:[?#]|$)/i.exec(url)?.[1]?.toLowerCase(); return ext ? TYPE_BY_EXTENSION[ext] : undefined; };

type Word = NonNullable<FalMedia["timestamps"]>[number];

/** Joins single characters with times into words, leaving out delivery notes such as [whispers]. */
function wordsFromCharacters(chars: { text: string; start: number; end: number }[]): Word[] {
  const words: Word[] = [];
  let word: Word | null = null;
  let inNote = false;
  const flush = () => { if (word) words.push(word); word = null; };
  for (const c of chars) {
    if (c.text === "[") { flush(); inNote = true; continue; }
    if (c.text === "]") { inNote = false; continue; }
    if (inNote) continue;
    if (!c.text.trim()) { flush(); continue; }
    word = word ? { text: word.text + c.text, start: word.start, end: c.end } : { ...c };
  }
  flush();
  return words;
}

export function readTimestamps(raw: unknown): Word[] | undefined {
  const list = Array.isArray(raw) ? raw : isObject(raw) ? (Array.isArray(raw.words) ? raw.words : [raw]) : null;
  if (!list?.length) return undefined;
  const pieces: { text: string; start: number; end: number }[] = [];
  let fromCharacters = false;
  for (const entry of list.filter(isObject)) {
    if (Array.isArray(entry.characters)) {
      fromCharacters = true;
      const starts = (entry.character_start_times_seconds ?? entry.start_times ?? []) as unknown[];
      const ends = (entry.character_end_times_seconds ?? entry.end_times ?? []) as unknown[];
      entry.characters.forEach((c, n) => { const start = numberOrNull(starts[n]); const end = numberOrNull(ends[n]); if (start !== null && end !== null) pieces.push({ text: String(c), start, end }); });
      continue;
    }
    const text = entry.text ?? entry.word ?? entry.character;
    const start = numberOrNull(entry.start) ?? numberOrNull(entry.start_time);
    const end = numberOrNull(entry.end) ?? numberOrNull(entry.end_time);
    if (typeof text === "string" && start !== null && end !== null) pieces.push({ text, start, end });
  }
  if (!pieces.length) return undefined;
  const words = fromCharacters || pieces.every((p) => p.text.length <= 1) ? wordsFromCharacters(pieces) : pieces.map((p) => ({ ...p, text: p.text.trim() })).filter((p) => p.text);
  return words.length ? words : undefined;
}

export function readFalOutput(payload: unknown): FalMedia[] {
  const body = isObject(payload) && isObject(payload.data) && !("images" in payload) ? payload.data : payload;
  if (!isObject(body)) throw fail("invalid_output", "fal sent no output", "The result came back empty. Trying again usually works.");
  const media: FalMedia[] = [];
  for (const [key, kind] of OUTPUT_KEYS) {
    const found = body[key];
    if (!found) continue;
    for (const file of Array.isArray(found) ? found : [found]) {
      const item: Json = typeof file === "string" ? { url: file } : isObject(file) ? file : {};
      if (typeof item.url !== "string" || !item.url) continue;
      const stated = typeof item.content_type === "string" && MEDIA_TYPES.test(item.content_type) ? item.content_type : undefined;
      const timestamps = kind === "audio" ? readTimestamps(body.timestamps) : undefined;
      media.push({
        url: item.url, kind, contentType: stated ?? typeFromUrl(item.url) ?? TYPE_BY_KIND[kind], width: numberOrNull(item.width), height: numberOrNull(item.height),
        durationSeconds: numberOrNull(item.duration) ?? numberOrNull(item.duration_seconds) ?? (kind !== "image" ? numberOrNull(body.duration) : null) ?? timestamps?.at(-1)?.end ?? null,
        seed: numberOrNull(body.seed), ...(timestamps ? { timestamps } : {}),
      });
    }
    if (media.length) break;
  }
  if (!media.length) throw fail("invalid_output", "fal output holds no media", "The result came back empty. Trying again usually works.");
  return media;
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

const PLAIN_BY_TYPE: Record<string, [ErrorKind, string]> = {
  content_policy_violation: ["refused", "The AI model would not make this because its content rules flagged the words or the picture. Change one of them and try again."],
  no_media_generated: ["refused", "The AI model made nothing for this request. Changing the wording usually helps."],
  image_too_small: ["invalid_input", "That picture is too small for this model. Use a larger one."],
  image_too_large: ["invalid_input", "That picture is too large for this model. Use a smaller one."],
  file_too_large: ["invalid_input", "That file is too large for this model. Use a smaller one."],
  unsupported_image_format: ["invalid_input", "That picture is in a format this model cannot read. Use PNG or JPEG."],
  image_load_error: ["invalid_input", "That picture could not be opened. Try uploading it again."],
  file_download_error: ["invalid_input", "That file could not be fetched. Try uploading it again."],
  generation_timeout: ["timeout", "That took too long. Trying again usually works."],
  request_timeout: ["timeout", "That took too long. Trying again usually works."],
  startup_timeout: ["timeout", "That took too long. Trying again usually works."],
};

/** Reads fal's two error shapes: model errors (detail is a list with types) and request errors (detail is text with error_type). */
export function readFalError(status: number | undefined, body: unknown, message: string, cause?: unknown): IntegrationError | null {
  const detail = isObject(body) ? body.detail : undefined;
  const first = Array.isArray(detail) ? detail.find(isObject) : undefined;
  const type = String(first?.type ?? (isObject(body) ? (body.error_type ?? "") : ""));
  const text = first ? `${String(first.msg ?? message)}${Array.isArray(first.loc) ? ` (${first.loc.join(".")})` : ""}` : typeof detail === "string" ? detail : message;
  const known = PLAIN_BY_TYPE[type];
  if (known) return fail(known[0], `${type}: ${text}`, known[1], { status, cause });
  if (/exhausted balance|user is locked|insufficient (?:funds|balance|credit)/i.test(text)) return fail("quota", text, "The image and video service has run out of credit. Top it up to carry on.", { status, cause });
  if (/^(runner_|internal_|downstream_)/.test(type)) return fail("unavailable", `${type}: ${text}`, "This service is not responding right now.", { status, cause });
  if (status === 422 || type) return fail("invalid_input", `${type || "unprocessable"}: ${text}`, "The AI model could not use this request.", { status, cause });
  return null;
}

function readError(e: unknown): IntegrationError | null {
  const err = e as { status?: number; body?: unknown; message?: string };
  return err?.status === undefined ? null : readFalError(err.status, err.body, err.message ?? String(e), e);
}

class HttpError extends Error {
  readonly status: number; readonly body: unknown;
  constructor(status: number, body: unknown) { super(`fal answered ${status}`); this.status = status; this.body = body; }
}

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

function sniff(b: Uint8Array): string | undefined {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (b[0] === 0x89 && ascii(1, 4) === "PNG") return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
  if (ascii(0, 4) === "RIFF") return ascii(8, 12) === "WEBP" ? "image/webp" : ascii(8, 12) === "WAVE" ? "audio/wav" : undefined;
  if (ascii(4, 8) === "ftyp") return ascii(8, 11) === "M4A" ? "audio/mp4" : "video/mp4";
  if (ascii(0, 3) === "ID3" || (b[0] === 0xff && ((b[1] ?? 0) & 0xe0) === 0xe0)) return "audio/mpeg";
  if (ascii(0, 4) === "GIF8") return "image/gif";
  return undefined;
}

const tooLarge = () => fail("invalid_input", `File is over ${MAX_DOWNLOAD_BYTES} bytes`, "That file is too large to use.", { retryable: false });

async function readLimited(res: Response): Promise<Uint8Array> {
  if (Number(res.headers.get("content-length") ?? 0) > MAX_DOWNLOAD_BYTES) { await res.body?.cancel(); throw tooLarge(); }
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of (res.body ?? []) as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > MAX_DOWNLOAD_BYTES) throw tooLarge();
    chunks.push(chunk);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { bytes.set(c, at); at += c.byteLength; }
  return bytes;
}

/** The same kinds of file under the names some servers give them. Storage only takes the usual ones. */
const OTHER_NAMES: Record<string, string> = { "audio/x-m4a": "audio/mp4", "audio/m4a": "audio/mp4", "audio/mp3": "audio/mpeg", "audio/x-wav": "audio/wav", "audio/wave": "audio/wav", "image/jpg": "image/jpeg" };

/** Checks that bytes are a picture, video or sound, trusting the file itself over a vague content type. */
export function checkMedia(bytes: Uint8Array, stated: string | null): string {
  const named = stated?.split(";")[0]?.trim().toLowerCase() ?? "", type = OTHER_NAMES[named] ?? named;
  const mediaType = MEDIA_TYPES.test(type) ? type : type === "" || type === "application/octet-stream" || type === "binary/octet-stream" ? sniff(bytes) : undefined;
  if (!mediaType) throw fail("invalid_output", `Expected a media file, got ${type || "an unknown type"}`, "The file that came back was not a picture, video or sound.");
  if (!bytes.byteLength) throw fail("invalid_output", "The file is empty", "The file came back empty. Trying again usually works.");
  return mediaType;
}

/** The account key only ever goes to fal's own hosts, even though job URLs are read back from storage. */
function requireFalUrl(raw: string): string {
  let url: URL | null = null;
  try { url = new URL(raw); } catch { /* handled below */ }
  if (!url || url.protocol !== "https:" || !/(^|\.)fal\.(run|ai|dev)$/.test(url.hostname)) throw fail("invalid_input", `Not a fal address: ${raw.slice(0, 200)}`, "Something is set up wrong on our side, so this step could not run.");
  return url.href;
}

/** Files are fetched from public https addresses only. */
function requirePublicUrl(raw: string): string {
  let url: URL | null = null;
  try { url = new URL(raw); } catch { /* handled below */ }
  const host = url?.hostname ?? "";
  if (!url || url.protocol !== "https:" || !host.includes(".") || /^[\d.]+$/.test(host) || host.startsWith("[") || /\.(local|internal|localhost)$/.test(host)) throw fail("invalid_input", `Refusing to download from ${raw.slice(0, 200)}`, "That file address cannot be used.");
  return url.href;
}

// ---------------------------------------------------------------------------
// Webhook signatures
// ---------------------------------------------------------------------------

export function webhookMessage(requestId: string, userId: string, timestamp: string, rawBody: Uint8Array): Buffer {
  return Buffer.from([requestId, userId, timestamp, createHash("sha256").update(rawBody).digest("hex")].join("\n"), "utf8");
}

function readKeys(body: unknown): KeyObject[] {
  const keys = isObject(body) && Array.isArray(body.keys) ? body.keys : [];
  return keys.filter(isObject).flatMap((k) => {
    if (typeof k.x !== "string") return [];
    try { return [createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: k.x } as JsonWebKey, format: "jwk" })]; } catch { return []; }
  });
}

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------

const FALLBACK_KINDS = new Set<ErrorKind>(["unavailable", "rate_limited", "not_found"]);

function withoutKey(): FalClient {
  const no = async (): Promise<never> => { throw fail("not_configured", "FAL_KEY is not set", "Image and video making is not connected yet. Add FAL_KEY to the app's settings."); };
  return { submit: no, status: no, result: no, upload: no, download: no, verifyWebhook: no, parseWebhook: readFalWebhook };
}

export function createFal(config: IntegrationConfig, deps: IntegrationDeps, options: FalOptions = {}): FalClient {
  if (!config.falKey) return withoutKey();
  const key = config.falKey;
  const http: typeof fetch = options.fetch ?? ((...a) => fetch(...a));
  const client = createFalClient({ credentials: key, fetch: http, suppressLocalCredentialsWarning: true });
  const now = () => (deps.now ?? Date.now)();

  /** Polling happens every few seconds, so only failures are written down. */
  const quiet: IntegrationDeps = { cache: deps.cache, models: deps.models, prompts: deps.prompts, now: deps.now, recordUsage: async (r) => { if (!r.ok) await deps.recordUsage(r); } };

  async function getJson(url: string, signal: AbortSignal): Promise<unknown> {
    const res = await http(requireFalUrl(url), { headers: { Authorization: `Key ${key}`, Accept: "application/json" }, signal, redirect: "error" });
    const text = await res.text();
    let body: unknown = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = { detail: text.slice(0, 500) }; }
    if (!res.ok) throw new HttpError(res.status, body);
    return body;
  }

  async function submitTo(i: FalSubmitInput, target: { modelId: string; params: Json; price: Price }) {
    const { input, used } = buildFalInput(target.params, i);
    const cost = falCost(target.price, input, used);
    const r = await callVendor(deps, {
      vendor: "fal", task: i.task, modelId: target.modelId, ctx: i.ctx, timeoutMs: 60_000, retries: 1, paid: true, toError: readError,
      run: async (signal) => ({ value: await client.queue.submit(target.modelId, { input, webhookUrl: i.webhookUrl, abortSignal: signal }), ...cost }),
    });
    const { request_id: requestId, status_url: statusUrl, response_url: responseUrl } = r.value;
    return { requestId, modelId: target.modelId, statusUrl, responseUrl, estimatedCostUsd: cost.costUsd, input };
  }

  let keys: { at: number; list: KeyObject[] } | null = null;
  async function loadKeys(maxAgeMs: number): Promise<KeyObject[]> {
    if (keys && now() - keys.at < maxAgeMs) return keys.list;
    const r = await callVendor(quiet, {
      vendor: "fal", task: "webhook_keys", ctx: NO_CONTEXT, timeoutMs: 10_000, retries: 2, toError: readError,
      run: async (signal) => {
        const res = await http(JWKS_URL, { signal, headers: { Accept: "application/json" } });
        if (!res.ok) throw new HttpError(res.status, null);
        const list = readKeys(await res.json());
        if (!list.length) throw fail("unavailable", "fal's key list held no usable keys", "This service is not responding right now.");
        return { value: list };
      },
    });
    keys = { at: now(), list: r.value };
    return r.value;
  }

  return {
    async submit(i) {
      const row = await deps.models.get(i.task);
      const primary = row.enabled && i.extra?.useFallback !== true ? { modelId: row.modelId, params: row.params, price: row.price } : null;
      const ownPrice = ModelRegistryRow.shape.price.safeParse(row.fallbackParams?.price);
      const fallback = row.fallbackModelId ? { modelId: row.fallbackModelId, params: row.fallbackParams ?? {}, price: ownPrice.success ? ownPrice.data : row.price } : null;
      if (!primary && !fallback) throw fail("not_configured", `The model for ${i.task} is switched off or has no fallback`, "This step is switched off right now.");
      if (!primary) return submitTo(i, fallback!);
      try { return await submitTo(i, primary); } catch (e) {
        if (fallback && e instanceof IntegrationError && FALLBACK_KINDS.has(e.kind)) return submitTo(i, fallback);
        throw e;
      }
    },

    async status(job: Job) {
      const r = await callVendor(quiet, { vendor: "fal", task: "status", modelId: job.modelId, ctx: NO_CONTEXT, timeoutMs: 20_000, retries: 2, toError: readError, run: async (signal) => ({ value: await getJson(job.statusUrl, signal) }) });
      const body = isObject(r.value) ? r.value : {};
      if (body.status === "IN_QUEUE") return { state: "queued" as const, position: numberOrNull(body.queue_position) };
      if (body.status === "IN_PROGRESS") return { state: "running" as const, position: null };
      if (body.status === "COMPLETED" && !body.error) return { state: "done" as const, position: null };
      const known = readFalError(undefined, { detail: body.detail ?? body.error, error_type: body.error_type }, "The job failed");
      return { state: "failed" as const, position: null, error: known?.plain ?? "The AI model could not finish this. Trying again usually works." };
    },

    async result(job: Job) {
      const r = await callVendor(quiet, { vendor: "fal", task: "result", modelId: job.modelId, ctx: NO_CONTEXT, timeoutMs: 30_000, retries: 2, toError: readError, run: async (signal) => ({ value: readFalOutput(await getJson(job.responseUrl, signal)) }) });
      return r.value;
    },

    parseWebhook: readFalWebhook,

    async upload(bytes, mediaType) {
      if (!MEDIA_TYPES.test(mediaType)) throw fail("invalid_input", `Cannot upload ${mediaType}`, "Only pictures, videos and sounds can be used here.");
      if (bytes.byteLength > MAX_DOWNLOAD_BYTES) throw tooLarge();
      const r = await callVendor(quiet, { vendor: "fal", task: "upload", ctx: NO_CONTEXT, timeoutMs: 120_000, retries: 1, toError: readError, run: async () => ({ value: await client.storage.upload(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mediaType })) }) });
      return r.value;
    },

    async download(url) {
      if (url.startsWith("data:")) {
        const m = /^data:([\w/+.-]+)?((?:;[\w=.-]+)*),(.*)$/s.exec(url);
        if (!m) throw fail("invalid_input", "Malformed data address", "That file address cannot be used.");
        const bytes = new Uint8Array(m[2]?.includes(";base64") ? Buffer.from(m[3] ?? "", "base64") : Buffer.from(decodeURIComponent(m[3] ?? "")));
        return { bytes, mediaType: checkMedia(bytes, m[1] ?? null) };
      }
      const address = requirePublicUrl(url);
      const r = await callVendor(quiet, {
        vendor: "fal", task: "download", ctx: NO_CONTEXT, timeoutMs: 120_000, retries: 2, toError: readError,
        run: async (signal) => {
          const res = await http(address, { signal });
          if (!res.ok) throw new HttpError(res.status, null);
          const bytes = await readLimited(res);
          return { value: { bytes, mediaType: checkMedia(bytes, res.headers.get("content-type")) } };
        },
      });
      return r.value;
    },

    async verifyWebhook(headers, rawBody) {
      const requestId = headers.get("x-fal-webhook-request-id");
      const userId = headers.get("x-fal-webhook-user-id");
      const timestamp = headers.get("x-fal-webhook-timestamp");
      const signature = headers.get("x-fal-webhook-signature");
      if (!requestId || !userId || !timestamp || !signature) return false;
      if (!/^\d+$/.test(timestamp) || Math.abs(Math.floor(now() / 1000) - Number(timestamp)) > WEBHOOK_TOLERANCE_SECONDS) return false;
      if (!/^[0-9a-f]{128}$/i.test(signature)) return false;
      const message = webhookMessage(requestId, userId, timestamp, rawBody);
      const signed = Buffer.from(signature, "hex");
      const matches = (list: KeyObject[]) => list.some((k) => verify(null, message, k, signed));
      const known = await loadKeys(JWKS_MAX_AGE_MS);
      if (matches(known)) return true;
      const fresh = await loadKeys(JWKS_RECHECK_MS);
      return fresh !== known && matches(fresh);
    },
  };
}

/** Accepts the whole webhook body or just its payload. Throws the job's own error when fal reports a failure. */
export function readFalWebhook(_modelId: string, body: unknown): FalMedia[] {
  if (!isObject(body) || !("status" in body) || !("request_id" in body)) return readFalOutput(body);
  if (body.status === "ERROR") {
    const message = String(body.error ?? "The job failed");
    const status = Number(/\b([45]\d\d)\b/.exec(message)?.[1]) || undefined;
    throw readFalError(status, body.payload, message) ?? fail("unavailable", message, "The AI model could not finish this. Trying again usually works.", { status });
  }
  if (body.payload_error) throw fail("invalid_output", `fal could not send the result: ${String(body.payload_error)}`, "The result did not come through. Trying again usually works.");
  return readFalOutput(body.payload);
}
