import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import { callVendor } from "../lib/call.ts";
import { buildFalInput, falCost, readFalWebhook, webhookMessage } from "../fal.ts";
import { IntegrationError, type FalClient, type FalSubmitInput, type IntegrationConfig, type IntegrationDeps } from "../types.ts";

export interface FalDoubleOptions {
  fetch?: typeof fetch;
  /** How long after submit the webhook is posted. Null turns webhooks off. */
  webhookDelayMs?: number | null;
  /** Makes a job fail: return the error text, or null to let it finish. */
  failWhen?(i: FalSubmitInput): string | null;
}

/** Everything a job needs to finish travels in its URLs, so any process can read the result. */
interface Job { task: FalSubmitInput["task"]; seed: number; width: number; height: number; seconds: number; words: string; error: string | null }

const HOST = "https://double.fal.run";
const SIGNATURE = "double";
const VIDEO_TASKS = new Set(["video_standard", "video_premium"]);
const AUDIO_TASKS = new Set(["voiceover", "music"]);
const SECONDS_PER_WORD = 0.38;

const pack = (job: Job) => Buffer.from(JSON.stringify(job)).toString("base64url");
const unpack = (url: string): Job => {
  const raw = new URL(url).searchParams.get("job");
  if (!raw) throw new IntegrationError({ vendor: "fal", kind: "not_found", message: `Not a double job: ${url}`, plain: "That could not be found." });
  return JSON.parse(Buffer.from(raw, "base64url").toString()) as Job;
};

function sizeFor(aspect: string | undefined): { width: number; height: number } {
  const [w, h] = (aspect ?? "1:1").split(":").map(Number);
  if (!w || !h) return { width: 1080, height: 1080 };
  return w >= h ? { width: Math.round((1080 * w) / h / 2) * 2, height: 1080 } : { width: 1080, height: Math.round((1080 * h) / w / 2) * 2 };
}

const spokenWords = (text: string) => text.replace(/\[[^\]]*\]/g, " ").split(/\s+/).filter(Boolean);

/** fal's own output shapes, so reading them goes through the same code as real results. */
function outputOf(job: Job): Record<string, unknown> {
  const query = `job=${pack({ ...job, words: "" })}`;
  const file = (name: string, type: string, more: Record<string, unknown> = {}) => ({ url: `${HOST}/media/${name}?${query}`, content_type: type, file_name: name, ...more });
  if (VIDEO_TASKS.has(job.task)) return { video: file("clip.mp4", "video/mp4", { width: job.width, height: job.height, duration: job.seconds }), seed: job.seed };
  if (AUDIO_TASKS.has(job.task)) {
    const timestamps = spokenWords(job.words).map((text, i) => ({ text, start: Number((i * SECONDS_PER_WORD).toFixed(2)), end: Number((i * SECONDS_PER_WORD + SECONDS_PER_WORD * 0.9).toFixed(2)) }));
    return { audio: file("sound.mp3", "audio/mpeg", { duration: job.seconds }), ...(timestamps.length ? { timestamps } : {}) };
  }
  const image = file("picture.png", "image/png", { width: job.width, height: job.height });
  return job.task === "background_remove" || job.task === "upscale" ? { image, seed: job.seed } : { images: [image], seed: job.seed };
}

// ---------------------------------------------------------------------------
// Bytes
// ---------------------------------------------------------------------------

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b: Uint8Array) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

function chunk(type: string, data: Uint8Array): Buffer {
  const out = Buffer.alloc(data.length + 12);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "latin1");
  out.set(data, 8);
  out.writeUInt32BE(crc32(out.subarray(4, data.length + 8)), data.length + 8);
  return out;
}

function hue(h: number, light: number): [number, number, number] {
  const f = (n: number) => { const k = (n + h * 12) % 12; return Math.round(255 * (light - 0.42 * Math.min(light, 1 - light) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
  return [f(0), f(8), f(4)];
}

/** A two-colour gradient with a round shape in the middle. Different seeds give clearly different pictures. `cutOut` leaves only the shape. */
export function samplePng(seed: number, width: number, height: number, cutOut = false): Uint8Array {
  const base = (Math.abs(Math.trunc(seed)) % 360) / 360;
  const from = hue(base, 0.32);
  const to = hue((base + 0.12) % 1, 0.72);
  const shape = hue((base + 0.5) % 1, 0.58);
  const channels = cutOut ? 4 : 3;
  const radius = Math.min(width, height) * 0.28;
  const [cx, cy] = [width / 2, height * 0.46];
  const raw = Buffer.alloc((width * channels + 1) * height);
  const ramp = Array.from({ length: 256 }, (_, i) => from.map((a, c) => Math.round(a + ((to[c]! - a) * i) / 255)) as [number, number, number]);
  let at = 0;
  for (let y = 0; y < height; y++) {
    raw[at++] = 0;
    const half = Math.abs(y - cy) < radius ? Math.sqrt(radius * radius - (y - cy) * (y - cy)) : -1;
    for (let x = 0; x < width; x++) {
      const inside = half >= 0 && Math.abs(x - cx) <= half;
      const colour = inside ? shape : ramp[Math.floor((y / height) * 200 + (x / width) * 55)]!;
      raw[at++] = colour[0]; raw[at++] = colour[1]; raw[at++] = colour[2];
      if (cutOut) raw[at++] = inside ? 255 : 0;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, cutOut ? 6 : 2, 0, 0, 0], 8);
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(raw, { level: 6 })), chunk("IEND", new Uint8Array(0))]));
}

/** One of three five second clips in the nearest shape, replayed faster or slower to last as long as asked. */
export function sampleMp4(width: number, height: number, seconds: number): Uint8Array {
  const ratio = width / height;
  const bytes = Buffer.from(ratio < 0.7 ? TALL_CLIP : ratio > 1.4 ? WIDE_CLIP : SQUARE_CLIP, "base64");
  for (const box of ["mvhd", "mdhd"]) {
    const scaleAt = bytes.indexOf(box, 0, "latin1") + 16;
    bytes.writeUInt32BE(Math.round((bytes.readUInt32BE(scaleAt) * CLIP_SECONDS) / seconds), scaleAt);
  }
  return new Uint8Array(bytes);
}

/** A quiet hum. MP3 frames stand alone, so repeating them gives any length. */
export function sampleMp3(seconds: number): Uint8Array {
  const second = Buffer.from(HUM, "base64");
  const frames = Math.max(1, Math.round(seconds / HUM_FRAME_SECONDS));
  const out = Buffer.alloc(frames * HUM_FRAME_BYTES);
  for (let at = 0; at < out.length; at += second.length) second.copy(out, at);
  return new Uint8Array(out);
}

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------

/** Files handed to upload(), so download() can give them back within the same process. */
const uploads = new Map<string, { bytes: Uint8Array; mediaType: string }>();

export function createFalDouble(_config: IntegrationConfig, deps: IntegrationDeps, options: FalDoubleOptions = {}): FalClient {
  const now = () => (deps.now ?? Date.now)();
  const http: typeof fetch = options.fetch ?? ((...a) => fetch(...a));
  let count = 0;

  async function post(webhookUrl: string, requestId: string, job: Job) {
    const body = Buffer.from(JSON.stringify(job.error ? { request_id: requestId, gateway_request_id: requestId, status: "ERROR", error: job.error, payload: { detail: job.error } } : { request_id: requestId, gateway_request_id: requestId, status: "OK", payload: outputOf(job) }));
    for (let attempt = 0; attempt < 4; attempt++) {
      const timestamp = String(Math.floor(now() / 1000));
      const signature = createHash("sha256").update(webhookMessage(requestId, SIGNATURE, timestamp, body)).digest("hex");
      try {
        const res = await http(webhookUrl, { method: "POST", body, headers: { "content-type": "application/json", "x-fal-webhook-request-id": requestId, "x-fal-webhook-user-id": SIGNATURE, "x-fal-webhook-timestamp": timestamp, "x-fal-webhook-signature": signature } });
        if (res.ok) return;
      } catch { /* tried again below */ }
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt).unref?.());
    }
  }

  return {
    async submit(i) {
      const row = await deps.models.get(i.task);
      const { input, used } = buildFalInput(row.params, i);
      const cost = falCost(row.price, input, used);
      const aspect = typeof used.aspect === "string" ? used.aspect : i.aspect;
      const words = i.task === "voiceover" ? String(used.text ?? i.text ?? "") : "";
      const seconds = i.task === "voiceover" ? Math.max(1, spokenWords(words).length * SECONDS_PER_WORD) : Number(used.durationSeconds ?? i.durationSeconds ?? 5);
      const seed = i.seed ?? createHash("sha256").update(JSON.stringify([i.task, i.prompt, i.imageUrls, i.text, i.extra])).digest().readUInt32BE(0) % 1_000_000;
      const job: Job = { task: i.task, seed, ...sizeFor(aspect), seconds: Number(seconds.toFixed(2)), words, error: options.failWhen?.(i) ?? null };
      const requestId = `double-${createHash("sha256").update(JSON.stringify([job, now(), process.pid, ++count])).digest("hex").slice(0, 24)}`;
      const r = await callVendor(deps, { vendor: "fal", task: i.task, modelId: "double", ctx: i.ctx, timeoutMs: 10_000, retries: 0, paid: true, run: async () => ({ value: requestId, units: cost.units }) });
      if (i.webhookUrl && options.webhookDelayMs !== null) setTimeout(() => void post(i.webhookUrl!, requestId, job), options.webhookDelayMs ?? 1500).unref?.();
      const at = `${HOST}/requests/${r.value}`;
      return { requestId, modelId: row.modelId, statusUrl: `${at}/status?job=${pack(job)}`, responseUrl: `${at}?job=${pack(job)}`, estimatedCostUsd: cost.costUsd, input };
    },
    async status(s) {
      const { error } = unpack(s.statusUrl);
      return error ? { state: "failed", position: null, error } : { state: "done", position: null };
    },
    async result(s) {
      const job = unpack(s.responseUrl);
      if (job.error) throw new IntegrationError({ vendor: "fal", kind: "unavailable", message: job.error, plain: job.error });
      return readFalWebhook(s.modelId, outputOf(job));
    },
    parseWebhook: readFalWebhook,
    async upload(bytes, mediaType) {
      const id = createHash("sha256").update(bytes).digest("hex").slice(0, 32);
      uploads.set(id, { bytes, mediaType });
      return `${HOST}/uploads/${id}`;
    },
    async download(url) {
      const inline = /^data:([\w/+.-]+);base64,(.*)$/s.exec(url);
      if (inline) return { bytes: new Uint8Array(Buffer.from(inline[2]!, "base64")), mediaType: inline[1]! };
      const uploaded = url.startsWith(`${HOST}/uploads/`) ? uploads.get(url.slice(`${HOST}/uploads/`.length)) : undefined;
      if (uploaded) return uploaded;
      if (!url.startsWith(`${HOST}/media/`)) throw new IntegrationError({ vendor: "fal", kind: "not_found", message: `The fal double has no file at ${url.slice(0, 200)}`, plain: "That could not be found." });
      const job = unpack(url);
      if (VIDEO_TASKS.has(job.task)) return { bytes: sampleMp4(job.width, job.height, job.seconds), mediaType: "video/mp4" };
      if (AUDIO_TASKS.has(job.task)) return { bytes: sampleMp3(job.seconds), mediaType: "audio/mpeg" };
      return { bytes: samplePng(job.seed, job.width, job.height, job.task === "background_remove"), mediaType: "image/png" };
    },
    async verifyWebhook(headers, rawBody) {
      const [id, user, at, signature] = ["request-id", "user-id", "timestamp", "signature"].map((h) => headers.get(`x-fal-webhook-${h}`) ?? "") as [string, string, string, string];
      return user === SIGNATURE && Math.abs(now() / 1000 - Number(at)) <= 300 && signature === createHash("sha256").update(webhookMessage(id, user, at, rawBody)).digest("hex");
    },
  };
}

// Made once with ffmpeg from its own gradient and sine sources.
const CLIP_SECONDS = 5;
const TALL_CLIP = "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";
const SQUARE_CLIP = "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";
const WIDE_CLIP = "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";
const HUM_FRAME_SECONDS = 0.036;
const HUM_FRAME_BYTES = 72;
const HUM = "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";
