import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ffmpegPath from "ffmpeg-static";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createVideoRenderer } from "../src/index.ts";
import { spreadCaption, toPhrases, type Word } from "../src/video/captions.ts";
import { createFfmpeg } from "../src/video/ffmpeg.ts";
import { duckExpression } from "../src/video/renderer.ts";
import { brand, offline, text } from "./helpers.ts";

const binary = ffmpegPath as unknown as string;
const make = (folder: string, name: string, args: string[]) => {
  const file = join(folder, name);
  execFileSync(binary, ["-y", "-loglevel", "error", ...args, file]);
  return new Uint8Array(readFileSync(file));
};
const spoken = (line: string, pace = 0.3): Word[] => line.split(" ").map((w, i) => ({ text: w, start: i * pace, end: i * pace + pace * 0.9 }));

let folder: string;
beforeAll(() => void (folder = mkdtempSync(join(tmpdir(), "renderer-test-"))));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

describe("captions", () => {
  it("makes short phrases that end with the sentence", () => {
    const phrases = toPhrases(spoken("Your coffee was roasted in March. Ours was roasted on Monday."), 10);
    expect(phrases.every((p) => p.words.length <= 6)).toBe(true);
    expect(phrases.some((p) => p.words.at(-1)?.text === "March.")).toBe(true);
    phrases.slice(1).forEach((p, i) => expect(p.start).toBeGreaterThanOrEqual(phrases[i]!.end - 1e-6));
  });
  it("keeps a figure with its unit", () => {
    const said = ["This", "pair", "weighs", "340", "grams", "or", "so."].map((text, n) => ({ text, start: n * 0.3, end: n * 0.3 + 0.28 }));
    const shown = toPhrases(said, 10).map((p) => p.words.map((w) => w.text).join(" "));
    expect(shown.find((x) => x.includes("340"))).toContain("340 grams");
    expect(shown.join(" ")).toBe(said.map((w) => w.text).join(" "));
  });

  it("spreads a written caption inside its shot", () => {
    const words = spreadCaption("Cancel any day you like", 2, 3);
    expect(words[0]!.start).toBeGreaterThanOrEqual(2);
    expect(words.at(-1)!.end).toBeLessThanOrEqual(5);
  });
});

describe("assemble", () => {
  it("builds a finished video with ducked music and an end card", async () => {
    const wide = make(folder, "wide.mp4", ["-f", "lavfi", "-i", "testsrc2=s=640x360:r=24:d=2", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p"]);
    const tall = make(folder, "tall.mp4", ["-f", "lavfi", "-i", "testsrc2=s=360x640:r=25:d=1", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p"]);
    const voice = make(folder, "voice.mp3", ["-f", "lavfi", "-i", "sine=f=400:d=2.4", "-c:a", "libmp3lame"]);
    const music = make(folder, "music.mp3", ["-f", "lavfi", "-i", "sine=f=150:d=1.5", "-c:a", "libmp3lame"]);
    const before = readdirSync(tmpdir()).filter((f) => f.startsWith("marketone-video-")).length;
    const renderer = createVideoRenderer({ ffmpegPath: binary, fonts: offline });
    const shot = { seconds: 2, visual: "", motion: "", voiceover: "", caption: "" };
    const out = await renderer.assemble({
      shots: [{ video: wide, seconds: 2 }, { video: tall, seconds: 2 }],
      aspect: "1:1",
      script: { hookFrame: "", musicMood: "", voice: "", shots: [shot, shot] },
      voice: { bytes: voice, words: spoken("Three farms one bag at your door", 0.34) },
      music,
      endCard: text,
      brand: await brand(),
    });
    expect([out.width, out.height]).toEqual([1080, 1080]);
    expect(out.durationSeconds).toBeGreaterThan(5.6);
    expect(out.durationSeconds).toBeLessThan(6);
    expect((await sharp(out.poster).metadata()).width).toBe(1080);

    const file = join(folder, "out.mp4");
    writeFileSync(file, out.bytes);
    const ffmpeg = createFfmpeg(binary);
    const log = await ffmpeg.run(["-i", file, "-map", "0:v", "-f", "null", "-"]);
    expect(log).toMatch(/h264 \(High\).*yuv420p\(tv, bt709.*1080x1080.*30 fps/);
    expect(Buffer.from(out.bytes).indexOf("moov")).toBeLessThan(Buffer.from(out.bytes).indexOf("mdat"));
    const loud = await ffmpeg.loudness(file);
    expect(Math.abs((loud?.integrated ?? 0) + 14)).toBeLessThan(1);

    const musicLevel = async (from: number, seconds: number) => {
      const l = await ffmpeg.run(["-ss", String(from), "-t", String(seconds), "-i", file, "-af", "lowpass=f=200,lowpass=f=200,lowpass=f=200,lowpass=f=200,volumedetect", "-f", "null", "-"]);
      return Number(/mean_volume: (-?[\d.]+)/.exec(l)?.[1]);
    };
    const drop = (await musicLevel(3.4, 1)) - (await musicLevel(0.6, 1.2));
    expect(drop).toBeGreaterThan(8);
    expect(drop).toBeLessThan(15);

    const frames = await renderer.keyFrames(out.bytes, 3);
    expect(frames).toHaveLength(3);
    const last = (await renderer.keyFrames(out.bytes, 12)).at(-1)!;
    const px = await sharp(last).extract({ left: 1040, top: 520, width: 1, height: 1 }).removeAlpha().raw().toBuffer();
    [0x1f, 0x3d, 0x2b].forEach((want, c) => expect(Math.abs((px[c] ?? 0) - want)).toBeLessThan(6));
    expect(readdirSync(tmpdir()).filter((f) => f.startsWith("marketone-video-")).length).toBe(before);
  }, 120_000);

  it("says which shot is broken", async () => {
    const renderer = createVideoRenderer({ ffmpegPath: binary, fonts: offline });
    const script = { hookFrame: "", musicMood: "", voice: "", shots: [] };
    await expect(renderer.assemble({ shots: [{ video: new Uint8Array([1, 2, 3]), seconds: 2 }], aspect: "1:1", script, voice: null, music: null, endCard: text, brand: await brand() })).rejects.toThrow(/Shot 1/);
  }, 20_000);
});

it("leaves music alone when nobody speaks", () => {
  expect(duckExpression([])).toBe("1");
  expect(duckExpression([{ start: 1, end: 2 }])).toContain("12/20");
});
