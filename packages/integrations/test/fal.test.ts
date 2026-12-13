import { createHash, generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { beforeEach, describe, expect, it } from "vitest";
import type { ModelRegistryRow } from "@marketone/core";
import { createIntegrations } from "../src/create.ts";
import { createFalDouble } from "../src/doubles/fal.ts";
import { buildFalInput, checkMedia, createFal, falCost, readFalOutput, readTimestamps, webhookMessage } from "../src/fal.ts";
import { IntegrationError, type IntegrationConfig, type IntegrationDeps, type UsageRecord } from "../src/types.ts";

const config: IntegrationConfig = { llmProvider: "anthropic", falKey: "key-id:secret", memoryUrl: "", memoryToken: "", broxUrl: "", broxToken: "" };
const ctx = { workspaceId: "w1", adId: "a1" };
const NOW = 1_800_000_000_000;

/** The rows as they are seeded, read from the seed file so both sides stay in step. */
const seed = readFileSync(new URL("../../../supabase/seeds/40_models.sql", import.meta.url), "utf8");
function seeded(task: string): ModelRegistryRow {
  const at = seed.indexOf(`('${task}', 'fal'`);
  const strings = [...seed.slice(at, at + 6000).matchAll(/'((?:[^']|'')*)'|\bnull\b/g)].map((m) => m[1] ?? null);
  const [, , modelId, params, price, fallbackProvider, fallbackModelId, fallbackParams] = strings;
  return { task: task as ModelRegistryRow["task"], provider: "fal", modelId: modelId!, params: JSON.parse(params!), price: { input: 0, output: 0, ...JSON.parse(price!) }, fallbackProvider, fallbackModelId, fallbackParams: fallbackParams ? JSON.parse(fallbackParams) : null, enabled: true };
}

let usage: UsageRecord[];
let deps: IntegrationDeps;
let requests: { url: string; method: string; headers: Headers; body: unknown }[];
beforeEach(() => {
  usage = []; requests = [];
  deps = { recordUsage: async (r) => { usage.push(r); }, cache: { get: async () => null, set: async () => {} }, models: { get: async (t) => seeded(t) }, prompts: { get: async () => { throw new Error("unused"); } }, now: () => NOW };
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
function falWith(answer: (url: string) => Response | Promise<Response>) {
  const fake = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    requests.push({ url, method: init?.method ?? "GET", headers: new Headers(init?.headers), body: typeof init?.body === "string" ? JSON.parse(init.body) : init?.body });
    return answer(url);
  }) as typeof fetch;
  return createFal(config, deps, { fetch: fake });
}
const job = { requestId: "r1", modelId: "fal-ai/nano-banana-pro/edit", statusUrl: "https://queue.fal.run/fal-ai/nano-banana-pro/requests/r1/status", responseUrl: "https://queue.fal.run/fal-ai/nano-banana-pro/requests/r1" };
const errorOf = async (p: Promise<unknown>) => p.then(() => { throw new Error("It did not fail"); }, (e) => e as IntegrationError);

describe("request mapping from the seeded rows", () => {
  it("product picture: shape, seed, list of pictures", () => {
    const row = seeded("image_final");
    const { input, used } = buildFalInput(row.params, { task: "image_final", prompt: "On a table", imageUrls: ["https://a/1.png", "https://a/2.png"], aspect: "1.91:1", seed: 7 });
    expect(input).toEqual({ prompt: "On a table", image_urls: ["https://a/1.png", "https://a/2.png"], aspect_ratio: "16:9", seed: 7, resolution: "2K", num_images: 1, output_format: "png" });
    expect(falCost(row.price, input, used)).toEqual({ costUsd: 0.15, units: { images: 1, imagesIn: 2 } });
  });

  it("draft: pixel sizes, no seed, pictures sent in are priced", () => {
    const row = seeded("image_draft");
    const { input, used } = buildFalInput(row.params, { task: "image_draft", prompt: "x", imageUrls: ["https://a/1.png"], aspect: "4:5", seed: 7, extra: { num_images: 2 } });
    expect(input).toMatchObject({ image_size: { width: 1080, height: 1350 }, num_images: 2 });
    expect(input).not.toHaveProperty("seed");
    expect(falCost(row.price, input, used).costUsd).toBeCloseTo(2 * 0.03 + 0.012, 10);
  });

  it("video: one first picture, length as text, nearest length that is not shorter", () => {
    const standard = seeded("video_standard");
    const a = buildFalInput(standard.params, { task: "video_standard", prompt: "Pan", imageUrls: ["https://a/1.png", "https://a/2.png"], durationSeconds: 4.5, extra: { negativePrompt: "text" } });
    expect(a.input).toEqual({ prompt: "Pan", start_image_url: "https://a/1.png", duration: "5", negative_prompt: "text", generate_audio: false });
    expect(falCost(standard.price, a.input, a.used).costUsd).toBeCloseTo(0.42, 10);
    const premium = buildFalInput(seeded("video_premium").params, { task: "video_premium", prompt: "Pan", imageUrls: ["https://a/1.png"], aspect: "4:5", durationSeconds: 5 });
    expect(premium.input).toMatchObject({ image_url: "https://a/1.png", duration: "6s", aspect_ratio: "9:16" });
  });

  it("voice and music: default voice, language, seconds, and whole minutes for the fallback", () => {
    const voice = seeded("voiceover");
    const v = buildFalInput(voice.params, { task: "voiceover", text: "Hello there", extra: { language: "en" } });
    expect(v.input).toEqual({ text: "Hello there", voice: "Sarah", language_code: "en", timestamps: true, output_format: "mp3_44100_128" });
    expect(falCost(voice.price, v.input, v.used).costUsd).toBeCloseTo(0.0011, 10);
    const music = seeded("music");
    const m = buildFalInput(music.params, { task: "music", prompt: "Calm piano", durationSeconds: 11.6 });
    expect(m.input).toEqual({ prompt: "Calm piano", duration: 12, num_samples: 1 });
    expect(falCost(music.price, m.input, m.used).costUsd).toBeCloseTo(0.029, 10);
    const second = music.fallbackParams as { price: typeof music.price };
    const f = buildFalInput(second as never, { task: "music", prompt: "Calm piano", durationSeconds: 20 });
    expect(f.input).toMatchObject({ music_length_ms: 20000, force_instrumental: true });
    expect(falCost(second.price, f.input, f.used)).toEqual({ costUsd: 0.6, units: { minutes: 1 } });
  });

  it("knows a sound file under the other names servers give it", () => {
    const m4a = Uint8Array.from([0, 0, 0, 32, ...Buffer.from("ftypM4A ")]);
    expect([checkMedia(m4a, "audio/x-m4a"), checkMedia(m4a, null), checkMedia(m4a, "audio/mp3")]).toEqual(["audio/mp4", "audio/mp4", "audio/mpeg"]);
  });

  it("says what is missing or not possible", () => {
    const row = seeded("image_final");
    expect(() => buildFalInput(row.params, { task: "image_final", prompt: "x" })).toThrow(/imageUrls/);
    expect(() => buildFalInput(row.params, { task: "image_final", prompt: "x", imageUrls: ["https://a/1.png"], aspect: "3:1" })).toThrow(/3:1/);
    expect(() => buildFalInput(seeded("voiceover").params, { task: "voiceover", text: "a".repeat(5001) })).toThrow(/5001/);
  });

  it("every seeded fal row and its fallback can be built", () => {
    for (const task of ["image_draft", "image_final", "image_scene", "video_standard", "video_premium", "voiceover", "music", "background_remove", "upscale"] as const) {
      const row = seeded(task);
      for (const params of [row.params, row.fallbackParams]) if (params) {
        const { input } = buildFalInput(params, { task, prompt: "p", text: "t", imageUrls: ["https://a/1.png"], aspect: "9:16", durationSeconds: 5, seed: 1 });
        expect(Object.values(input).every((v) => v !== undefined && !Number.isNaN(v))).toBe(true);
      }
    }
  });
});

describe("queue", () => {
  it("submits with the webhook, returns fal's own addresses and logs the estimate", async () => {
    const fal = falWith(() => json({ status: "IN_QUEUE", request_id: "r1", status_url: job.statusUrl, response_url: job.responseUrl, cancel_url: "c", queue_position: 2 }));
    const r = await fal.submit({ task: "image_final", prompt: "x", imageUrls: ["https://a/1.png"], aspect: "1:1", webhookUrl: "https://app.example/api/webhooks/fal", ctx });
    expect(r).toMatchObject({ requestId: "r1", modelId: "fal-ai/nano-banana-pro/edit", statusUrl: job.statusUrl, responseUrl: job.responseUrl, estimatedCostUsd: 0.15, input: { aspect_ratio: "1:1" } });
    expect(requests[0]!.url).toBe("https://queue.fal.run/fal-ai/nano-banana-pro/edit?fal_webhook=https%3A%2F%2Fapp.example%2Fapi%2Fwebhooks%2Ffal");
    expect(requests[0]!.headers.get("authorization")).toBe("Key key-id:secret");
    expect(usage).toEqual([expect.objectContaining({ vendor: "fal", task: "image_final", costUsd: 0.15, ok: true, adId: "a1" })]);
  });

  it("uses the fallback model when asked, or when the main one is gone", async () => {
    const queued = json({ status: "IN_QUEUE", request_id: "r1", status_url: "s", response_url: "r", cancel_url: "c", queue_position: 0 });
    const base = { task: "image_final" as const, prompt: "x", imageUrls: ["https://a/1.png"], ctx };
    const asked = await falWith(() => queued.clone()).submit({ ...base, extra: { useFallback: true } });
    expect(asked).toMatchObject({ modelId: "bytedance/seedream/v5.5/edit", input: { image_size: { width: 1080, height: 1080 } } });
    expect(asked.input).not.toHaveProperty("useFallback");
    expect(asked.estimatedCostUsd).toBeCloseTo(0.042, 10);
    const gone = await falWith((url) => (url.includes("nano-banana") ? json({ detail: "Not found" }, 404) : queued.clone())).submit(base);
    expect(gone.modelId).toBe("bytedance/seedream/v5.5/edit");
  });

  it("reads each state from the given address", async () => {
    const states = [{ status: "IN_QUEUE", queue_position: 3 }, { status: "IN_PROGRESS" }, { status: "COMPLETED" }, { status: "COMPLETED", error: "Runner stopped", error_type: "runner_disconnected" }];
    const fal = falWith(() => json(states.shift()));
    expect(await fal.status(job)).toEqual({ state: "queued", position: 3 });
    expect(await fal.status(job)).toEqual({ state: "running", position: null });
    expect(await fal.status(job)).toEqual({ state: "done", position: null });
    expect(await fal.status(job)).toMatchObject({ state: "failed", error: expect.stringContaining("not responding") });
    expect(requests[0]!.url).toBe(job.statusUrl);
    expect(usage).toHaveLength(0);
  });

  it("never sends the key to another host", async () => {
    const fal = falWith(() => json({}));
    for (const statusUrl of ["https://fal.run.evil.example/x", "http://queue.fal.run/x", "https://evilfal.run/x", "nonsense"]) expect((await errorOf(fal.status({ ...job, statusUrl }))).kind).toBe("invalid_input");
    expect(requests).toHaveLength(0);
  });

  it("turns a policy block into a refusal with a plain message", async () => {
    const detail = [{ loc: ["body", "prompt"], msg: "flagged by a content checker", type: "content_policy_violation", input: "x" }];
    const error = await errorOf(falWith(() => json({ detail }, 422)).result(job));
    expect(error).toMatchObject({ kind: "refused", retryable: false, plain: expect.stringContaining("content rules") });
    expect(() => falWith(() => json({})).parseWebhook("m", { request_id: "r1", status: "ERROR", error: "Invalid status code: 422", payload: { detail } })).toThrow(expect.objectContaining({ kind: "refused" }));
  });

  it("reads an empty balance and a bad request", async () => {
    expect((await errorOf(falWith(() => json({ detail: "User is locked. Reason: Exhausted balance." }, 403)).result(job))).kind).toBe("quota");
    expect((await errorOf(falWith(() => json({ detail: [{ type: "missing", msg: "Field required", loc: ["body", "image_url"] }] }, 422)).result(job)))).toMatchObject({ kind: "invalid_input", message: expect.stringContaining("body.image_url") });
  });
});

describe("output shapes", () => {
  it("reads pictures, one picture, video and sound", () => {
    expect(readFalOutput({ images: [{ url: "https://v3.fal.media/a.png", width: 10, height: 20 }, { url: "https://v3.fal.media/b.jpeg", content_type: "image/jpeg" }], seed: 5 })).toEqual([
      { url: "https://v3.fal.media/a.png", kind: "image", contentType: "image/png", width: 10, height: 20, durationSeconds: null, seed: 5 },
      { url: "https://v3.fal.media/b.jpeg", kind: "image", contentType: "image/jpeg", width: null, height: null, durationSeconds: null, seed: 5 },
    ]);
    expect(readFalOutput({ image: { url: "https://x/a.webp" }, mask_image: { url: "https://x/m.png" } })).toMatchObject([{ kind: "image", contentType: "image/webp" }]);
    expect(readFalOutput({ video: { url: "https://x/out" } })).toMatchObject([{ kind: "video", contentType: "video/mp4" }]);
    expect(readFalOutput({ audio: { url: "https://x/a.mp3", content_type: "application/octet-stream" } })).toMatchObject([{ kind: "audio", contentType: "audio/mpeg" }]);
    expect(() => readFalOutput({ images: [] })).toThrow(/no media/);
  });

  it("reads a whole webhook body, and one that could not be sent", () => {
    const fal = falWith(() => json({}));
    expect(fal.parseWebhook("m", { request_id: "r1", status: "OK", payload: { video: { url: "https://x/a.mp4", duration: 5 } } })).toMatchObject([{ durationSeconds: 5 }]);
    expect(() => fal.parseWebhook("m", { request_id: "r1", status: "OK", payload: null, payload_error: "too big" })).toThrow(/too big/);
  });

  it("builds words from character times and leaves out delivery notes", () => {
    const text = "[warm] Hi you.";
    const chars = [...text];
    const raw = [{ characters: chars, character_start_times_seconds: chars.map((_, i) => i / 10), character_end_times_seconds: chars.map((_, i) => (i + 1) / 10) }];
    expect(readTimestamps(raw)).toEqual([{ text: "Hi", start: 0.7, end: 0.9 }, { text: "you.", start: 1, end: 1.4 }]);
    expect(readTimestamps([{ text: "Hi", start: 0, end: 0.2 }, { word: "you", start: 0.3, end: 0.5 }])).toEqual([{ text: "Hi", start: 0, end: 0.2 }, { text: "you", start: 0.3, end: 0.5 }]);
    expect(readTimestamps(undefined)).toBeUndefined();
  });
});

describe("files", () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
  it("downloads media, working out a vague type from the bytes", async () => {
    const r = await falWith(() => new Response(png, { headers: { "content-type": "application/octet-stream" } })).download("https://v3.fal.media/a");
    expect(r).toEqual({ bytes: png, mediaType: "image/png" });
    expect((await falWith(() => json({})).download(`data:image/png;base64,${Buffer.from(png).toString("base64")}`)).bytes).toEqual(png);
    expect(requests[0]!.headers.get("authorization")).toBeNull();
  });

  it("refuses pages, oversized files and private addresses", async () => {
    expect((await errorOf(falWith(() => new Response("<html>", { headers: { "content-type": "text/html" } })).download("https://v3.fal.media/a"))).kind).toBe("invalid_output");
    expect((await errorOf(falWith(() => new Response(png, { headers: { "content-type": "image/png", "content-length": String(10 ** 10) } })).download("https://v3.fal.media/a"))).kind).toBe("invalid_input");
    for (const url of ["http://v3.fal.media/a", "https://127.0.0.1/a", "https://localhost/a", "https://[::1]/a", "file:///etc/hosts"]) expect((await errorOf(falWith(() => json({})).download(url))).kind).toBe("invalid_input");
  }, 15_000);

  it("uploads through fal storage", async () => {
    const fal = falWith((url) => (url.includes("initiate") ? json({ upload_url: "https://upload.fal.media/put", file_url: "https://v3.fal.media/mine.png" }) : new Response("{}")));
    expect(await fal.upload(png, "image/png")).toBe("https://v3.fal.media/mine.png");
    expect(requests.map((r) => r.method)).toEqual(["POST", "PUT"]);
    expect((await errorOf(fal.upload(png, "text/html"))).kind).toBe("invalid_input");
  });
});

describe("webhook signatures", () => {
  const body = new TextEncoder().encode('{"request_id":"r1","status":"OK"}');
  const jwkOf = (k: KeyObject) => ({ kty: "OKP", crv: "Ed25519", x: (k.export({ format: "jwk" }) as { x: string }).x });
  const signed = (key: KeyObject, over: Partial<Record<"id" | "user" | "time" | "body", string | Uint8Array>> = {}) => {
    const [id, user, time] = [String(over.id ?? "r1"), String(over.user ?? "u1"), String(over.time ?? NOW / 1000)];
    const signature = sign(null, webhookMessage(id, user, time, (over.body as Uint8Array | undefined) ?? body), key).toString("hex");
    return new Headers({ "X-Fal-Webhook-Request-Id": id, "X-Fal-Webhook-User-Id": user, "X-Fal-Webhook-Timestamp": time, "X-Fal-Webhook-Signature": signature });
  };
  const a = generateKeyPairSync("ed25519");
  const b = generateKeyPairSync("ed25519");

  it("signs the id, user, time and body hash on separate lines", () => {
    expect(webhookMessage("r1", "u1", "5", body).toString()).toBe(`r1\nu1\n5\n${createHash("sha256").update(body).digest("hex")}`);
  });

  it("accepts any listed key and fetches the list once a day", async () => {
    const fal = falWith(() => json({ keys: [{ x: "broken" }, jwkOf(b.publicKey), jwkOf(a.publicKey)] }));
    expect(await fal.verifyWebhook(signed(a.privateKey), body)).toBe(true);
    expect(await fal.verifyWebhook(signed(b.privateKey), body)).toBe(true);
    expect(requests.map((r) => r.url)).toEqual(["https://rest.fal.ai/.well-known/jwks.json"]);
    deps.now = () => NOW + 25 * 3600 * 1000;
    expect(await fal.verifyWebhook(signed(a.privateKey, { time: String((NOW + 25 * 3600 * 1000) / 1000) }), body)).toBe(true);
    expect(requests).toHaveLength(2);
  });

  it("rejects a changed body, id or time, a stranger's key, and missing or malformed headers", async () => {
    const fal = falWith(() => json({ keys: [jwkOf(a.publicKey)] }));
    expect(await fal.verifyWebhook(signed(a.privateKey), new TextEncoder().encode("{}"))).toBe(false);
    for (const [header, value] of [["X-Fal-Webhook-Request-Id", "r2"], ["X-Fal-Webhook-User-Id", "u2"], ["X-Fal-Webhook-Timestamp", String(NOW / 1000 + 1)], ["X-Fal-Webhook-Signature", "zz"], ["X-Fal-Webhook-Signature", "ab".repeat(64)]] as const) {
      const headers = signed(a.privateKey);
      headers.set(header, value);
      expect(await fal.verifyWebhook(headers, body)).toBe(false);
    }
    for (const name of ["Request-Id", "User-Id", "Timestamp", "Signature"]) { const headers = signed(a.privateKey); headers.delete(`X-Fal-Webhook-${name}`); expect(await fal.verifyWebhook(headers, body)).toBe(false); }
    expect(await fal.verifyWebhook(signed(b.privateKey), body)).toBe(false);
  });

  it("allows five minutes either way and no more", async () => {
    const fal = falWith(() => json({ keys: [jwkOf(a.publicKey)] }));
    for (const [offset, ok] of [[-300, true], [300, true], [-301, false], [301, false]] as const) expect(await fal.verifyWebhook(signed(a.privateKey, { time: String(NOW / 1000 + offset) }), body)).toBe(ok);
  });

  it("looks again when keys have rotated, but not on every bad signature", async () => {
    let clock = NOW;
    deps.now = () => clock;
    let listed = a.publicKey;
    const fal = falWith(() => json({ keys: [jwkOf(listed)] }));
    expect(await fal.verifyWebhook(signed(a.privateKey), body)).toBe(true);
    listed = b.publicKey;
    expect(await fal.verifyWebhook(signed(b.privateKey), body)).toBe(false);
    expect(requests).toHaveLength(1);
    clock += 6 * 60 * 1000;
    expect(await fal.verifyWebhook(signed(b.privateKey, { time: String(clock / 1000) }), body)).toBe(true);
    expect(requests).toHaveLength(2);
  });
});

describe("double", () => {
  const pixel = (png: Uint8Array, channels: number) => {
    const b = Buffer.from(png);
    const length = b.readUInt32BE(33);
    return { width: b.readUInt32BE(16), height: b.readUInt32BE(20), raw: inflateSync(b.subarray(41, 41 + length)), channels };
  };
  it("makes a real picture in the asked shape, readable from another process", async () => {
    const sent = await createFalDouble(config, deps).submit({ task: "image_final", prompt: "x", imageUrls: ["https://a/1.png"], aspect: "4:5", seed: 3, ctx });
    const other = createFalDouble(config, deps);
    expect(await other.status(sent)).toEqual({ state: "done", position: null });
    const [media] = await other.result(sent);
    expect(media).toMatchObject({ kind: "image", contentType: "image/png", width: 1080, height: 1350, seed: 3 });
    const { bytes, mediaType } = await other.download(media!.url);
    expect(mediaType).toBe("image/png");
    expect(bytes.byteLength).toBeLessThan(200_000);
    const { width, height, raw } = pixel(bytes, 3);
    expect([width, height, raw.length]).toEqual([1080, 1350, (1080 * 3 + 1) * 1350]);
    const second = await other.result(await other.submit({ task: "image_final", prompt: "x", imageUrls: ["https://a/1.png"], aspect: "4:5", seed: 140, ctx }));
    expect(Buffer.compare(Buffer.from((await other.download(second[0]!.url)).bytes), Buffer.from(bytes))).not.toBe(0);
    expect(usage[0]).toMatchObject({ costUsd: 0, ok: true });
  });

  it("makes video and voice with the right length and word times", async () => {
    const fal = createFalDouble(config, deps);
    const [video] = await fal.result(await fal.submit({ task: "video_standard", prompt: "x", imageUrls: ["https://a/1.png"], aspect: "9:16", durationSeconds: 8, ctx }));
    expect(video).toMatchObject({ kind: "video", durationSeconds: 8 });
    const clip = Buffer.from((await fal.download(video!.url)).bytes);
    const at = clip.indexOf("mvhd") + 16;
    expect(clip.readUInt32BE(at + 4) / clip.readUInt32BE(at)).toBe(8);
    const [voice] = await fal.result(await fal.submit({ task: "voiceover", text: "[warm] Boots for wet days", ctx }));
    expect(voice!.timestamps!.map((t) => t.text)).toEqual(["Boots", "for", "wet", "days"]);
    expect(voice!.timestamps!.at(-1)!.end).toBeLessThanOrEqual(voice!.durationSeconds!);
    expect((await fal.download(voice!.url)).mediaType).toBe("audio/mpeg");
  });

  it("posts a webhook that its own check accepts, and can be told to fail", async () => {
    const posted = new Promise<{ headers: Headers; body: Uint8Array }>((resolve) => {
      const fake = (async (_url: unknown, init?: RequestInit) => { resolve({ headers: new Headers(init!.headers), body: new Uint8Array(init!.body as Buffer) }); return new Response("ok"); }) as typeof fetch;
      void createFalDouble(config, deps, { fetch: fake, webhookDelayMs: 1 }).submit({ task: "music", prompt: "calm", webhookUrl: "http://localhost/hook", ctx });
    });
    const { headers, body } = await posted;
    const fal = createFalDouble(config, deps, { failWhen: () => "Made to fail" });
    expect(await fal.verifyWebhook(headers, body)).toBe(true);
    expect(await fal.verifyWebhook(headers, new Uint8Array([1]))).toBe(false);
    expect(fal.parseWebhook("m", JSON.parse(new TextDecoder().decode(body)))).toMatchObject([{ kind: "audio" }]);
    const sent = await fal.submit({ task: "music", prompt: "calm", ctx });
    expect(await fal.status(sent)).toMatchObject({ state: "failed", error: "Made to fail" });
    expect((await errorOf(fal.result(sent))).kind).toBe("unavailable");
  });

  it("gives uploaded files back", async () => {
    const fal = createFalDouble(config, deps);
    const url = await fal.upload(new Uint8Array([1, 2, 3]), "image/png");
    expect(await fal.download(url)).toEqual({ bytes: new Uint8Array([1, 2, 3]), mediaType: "image/png" });
  });
});

describe("createIntegrations", () => {
  const vendors = { llm: "llm", fal: "fal", firecrawl: "firecrawl", pano: "pano", memory: "memory", judge: "brox" } as const;
  const tries = (all: ReturnType<typeof createIntegrations>): Record<keyof typeof vendors, () => Promise<unknown>> => ({
    llm: () => all.llm.text({ task: "chat", promptKey: "p", vars: {}, ctx }),
    fal: () => all.fal.upload(new Uint8Array([1]), "image/png"),
    firecrawl: () => all.firecrawl.batchResult("job"),
    pano: () => all.pano.facets(ctx),
    memory: () => all.memory.embed(["a"]),
    judge: () => all.judge.getStudy("s"),
  });
  const textDeps = (): IntegrationDeps => ({ ...deps, prompts: { get: async () => ({ key: "p", version: 1, task: "chat", system: "s", template: "t" }) }, models: { get: async (t) => (t === "chat" ? { ...seeded("image_final"), task: "chat", provider: "anthropic", modelId: "m", fallbackModelId: null } : seeded(t)) } });

  it("can be created with no keys, and each client names what is missing when used", async () => {
    const all = createIntegrations({ ...config, falKey: undefined }, textDeps());
    for (const [name, run] of Object.entries(tries(all))) expect([name, (await errorOf(run())).kind]).toEqual([name, "not_configured"]);
    expect((await errorOf(tries(all).fal())).message).toContain("FAL_KEY");
    expect((await errorOf(tries(all).llm())).plain).toContain("ANTHROPIC_API_KEY");
  });

  it("uses doubles for all vendors or only those listed", async () => {
    const some = createIntegrations({ ...config, doubles: ["fal", "llm"] }, textDeps());
    expect(await tries(some).fal()).toContain("double.fal.run");
    expect(await tries(some).llm()).toMatchObject({ modelId: "double" });
    expect((await errorOf(tries(some).pano())).kind).toBe("not_configured");
    const all = createIntegrations({ ...config, doubles: true }, textDeps());
    expect(await tries(all).memory()).toHaveLength(1);
    expect(await tries(all).pano()).toHaveProperty("styles");
  });
});
