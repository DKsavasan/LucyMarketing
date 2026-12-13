import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { ASPECT_PIXELS, type VisualSpec } from "@marketone/core";
import { createFontLoader, type SubsetFontLoader } from "../font-loader.ts";
import { analyse } from "../image/analyse.ts";
import { closingGeometry } from "../image/closing.ts";
import { cropWindow } from "../image/crop.ts";
import { readLogos } from "../image/logo.ts";
import { paint } from "../image/paint.ts";
import { buildPalette } from "../image/palette.ts";
import { resolveBrandType } from "../text/typeface.ts";
import type { PlacedVideoRenderer } from "../safe-area.ts";
import { drawCaptions, spreadCaption, toPhrases, type CaptionTrack, type Phrase, type Word } from "./captions.ts";
import { createFfmpeg, inTempFolder, parseLoudness, type Ffmpeg } from "./ffmpeg.ts";
import { strongestFrame } from "./poster.ts";

export interface VideoRendererOptions {
  ffmpegPath?: string;
  /** Used only for characters the brand's own fonts lack. */
  fonts?: SubsetFontLoader;
}

const FPS = 30;
const END_CARD_SECONDS = 1.8;
const WIPE_SECONDS = 0.3;
const SAMPLE_RATE = 48_000;
/** A shot can be slowed this much before it looks slowed. */
const MOST_STRETCH = 1.15;
const VOICE_LUFS = -16;
const MUSIC_LUFS = -18;
const DUCK_DB = 12;
const MIX_LUFS = -14;
const PEAK_DB = -1.5;

const PLAIN_OVERLAY: VisualSpec["overlay"] = { template: "bottom_panel", textZone: "bottom", textColor: "#ffffff", panelColor: null, headlineScale: "l" };

const onFrame = (seconds: number) => Math.max(1, Math.round(seconds * FPS)) / FPS;
const n = (value: number) => value.toFixed(4).replace(/\.?0+$/, "");

interface PreparedShot {
  file: string;
  seconds: number;
  filter: string;
}

async function prepareShot(ffmpeg: Ffmpeg, folder: string, index: number, shot: { video: Uint8Array; seconds: number }, size: { width: number; height: number }, stretch: number): Promise<PreparedShot> {
  const file = join(folder, `shot-${index}.mp4`);
  await writeFile(file, shot.video);
  const probe = await ffmpeg.probe(file);
  if (!probe.hasVideo || probe.seconds <= 0) throw new Error(`Shot ${index + 1} is not a video that can be read`);
  const still = join(folder, `shot-${index}.png`);
  await ffmpeg.run(["-y", "-ss", n(Math.min(probe.seconds, shot.seconds) * 0.45), "-i", file, "-frames:v", "1", "-update", "1", still]);
  const bytes = await readFile(still);
  const { width = size.width, height = size.height } = await sharp(bytes).metadata();
  const window = cropWindow({ width, height }, size.width / size.height, await analyse(bytes));
  const even = (v: number) => Math.max(2, Math.floor(v / 2) * 2);
  const [w, h] = [even(window.width), even(window.height)];
  const [x, y] = [Math.max(0, Math.min(width - w, Math.round(window.x))), Math.max(0, Math.min(height - h, Math.round(window.y)))];
  const seconds = onFrame(shot.seconds * stretch);
  // A clip that came back shorter than planned is slowed a little, then holds its last frame.
  const slow = Math.min(MOST_STRETCH, Math.max(1, seconds / probe.seconds));
  return {
    file,
    seconds,
    filter: [
      `crop=${w}:${h}:${x}:${y}`,
      `scale=${size.width}:${size.height}:flags=lanczos:in_color_matrix=${probe.legacyColour ? "bt601" : "bt709"}:out_color_matrix=bt709:out_range=tv`,
      "setsar=1",
      `setpts=${n(slow)}*(PTS-STARTPTS)`,
      `fps=${FPS}`,
      `tpad=stop_mode=clone:stop_duration=${n(seconds)}`,
      `trim=duration=${n(seconds)}`,
      "setpts=PTS-STARTPTS",
      "format=yuv420p",
    ].join(","),
  };
}

/** Stretches of speech, joined when the breath between them is too short for music to swell and fall again. */
function speechSpans(words: Word[], voiceSeconds: number): { start: number; end: number }[] {
  if (words.length === 0) return voiceSeconds > 0 ? [{ start: 0, end: voiceSeconds }] : [];
  const spans: { start: number; end: number }[] = [];
  for (const { start, end } of [...words].sort((a, b) => a.start - b.start)) {
    const last = spans[spans.length - 1];
    if (last && start - last.end < 0.9) last.end = Math.max(last.end, end);
    else spans.push({ start, end });
  }
  return spans;
}

/** Music level over time: full, easing down just before speech and back up after it. */
export function duckExpression(spans: { start: number; end: number }[]): string {
  if (spans.length === 0) return "1";
  const [down, up] = [0.18, 0.45];
  const depth = spans.map(({ start, end }) => `clip((t-${n(start - down)})/${down}\\,0\\,1)*clip((${n(end + up)}-t)/${up}\\,0\\,1)`).reduce((a, b) => `max(${a}\\,${b})`);
  return `pow(10\\,-${DUCK_DB}/20*(${depth}))`;
}

async function mixAudio(ffmpeg: Ffmpeg, folder: string, i: { voice: Uint8Array | null; music: Uint8Array | null; spans: { start: number; end: number }[]; seconds: number }): Promise<string | null> {
  const inputs: string[] = [];
  const chains: string[] = [];
  const format = `aresample=${SAMPLE_RATE},aformat=sample_fmts=fltp:channel_layouts=stereo`;
  const level = async (file: string, target: number) => {
    const measured = await ffmpeg.loudness(file);
    return measured ? Math.min(24, Math.max(-24, target - measured.integrated)) : 0;
  };
  if (i.voice) {
    const file = join(folder, "voice.audio");
    await writeFile(file, i.voice);
    inputs.push("-i", file);
    chains.push(`[0:a:0]${format},highpass=f=70,volume=${n(await level(file, VOICE_LUFS))}dB,apad,atrim=duration=${n(i.seconds)}[voice]`);
  }
  if (i.music) {
    const file = join(folder, "music.audio");
    await writeFile(file, i.music);
    const index = i.voice ? 1 : 0;
    inputs.push("-stream_loop", "-1", "-i", file);
    const fade = Math.min(0.9, i.seconds / 4);
    chains.push(
      `[${index}:a:0]${format},atrim=duration=${n(i.seconds)},asetpts=PTS-STARTPTS,volume=${n(await level(file, MUSIC_LUFS))}dB,asetnsamples=n=512,volume=eval=frame:volume=${duckExpression(i.spans)},afade=t=in:d=0.04,afade=t=out:st=${n(i.seconds - fade)}:d=${n(fade)}[music]`,
    );
  }
  if (chains.length === 0) return null;
  const mix = i.voice && i.music ? "[voice][music]amix=inputs=2:duration=first:normalize=0[mix]" : `[${i.voice ? "voice" : "music"}]anull[mix]`;
  const raw = join(folder, "mix.wav");
  await ffmpeg.run(["-y", ...inputs, "-filter_complex", [...chains, mix].join(";"), "-map", "[mix]", "-c:a", "pcm_f32le", raw]);
  const target = `loudnorm=I=${MIX_LUFS}:TP=${PEAK_DB}:LRA=11`;
  const measured = parseLoudness(await ffmpeg.run(["-i", raw, "-af", `${target}:print_format=json`, "-f", "null", "-"]));
  if (!measured) return raw;
  const finished = join(folder, "sound.wav");
  const gain = MIX_LUFS - measured.integrated;
  // A plain gain into a limiter keeps the balance between voice and music, which a level rider would undo.
  await ffmpeg.run(["-y", "-i", raw, "-af", `volume=${n(gain)}dB,aresample=${SAMPLE_RATE * 4},alimiter=limit=${n(10 ** (PEAK_DB / 20))}:attack=2:release=60:level=disabled,aresample=${SAMPLE_RATE}`, "-c:a", "pcm_s24le", finished]);
  return finished;
}

async function writeCaptionTrack(folder: string, track: CaptionTrack, width: number): Promise<string> {
  const blank = join(folder, "caption-blank.png");
  await writeFile(blank, await sharp({ create: { width, height: track.height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer());
  const lines = ["ffconcat version 1.0"];
  let last = blank;
  for (const [index, step] of track.steps.entries()) {
    let file = blank;
    if (step.image) {
      file = join(folder, `caption-${index}.png`);
      await writeFile(file, step.image);
    }
    lines.push(`file '${file}'`, `duration ${step.seconds.toFixed(4)}`);
    last = file;
  }
  // The last image of a list loses its duration unless it is named again.
  lines.push(`file '${last}'`);
  const list = join(folder, "captions.txt");
  await writeFile(list, lines.join("\n"));
  return list;
}

async function grabFrame(ffmpeg: Ffmpeg, video: string, at: number, output: string): Promise<Buffer> {
  await ffmpeg.run(["-y", "-ss", n(Math.max(0, at)), "-i", video, "-frames:v", "1", "-update", "1", "-vf", "scale=in_color_matrix=bt709:out_range=pc", output]);
  return readFile(output);
}

export function createVideoRenderer(options: VideoRendererOptions = {}): PlacedVideoRenderer {
  const ffmpeg = createFfmpeg(options.ffmpegPath);
  const fonts = options.fonts ?? createFontLoader();

  return {
    assemble: (i) =>
      inTempFolder(async (folder) => {
        if (i.shots.length === 0) throw new Error("A video needs at least one shot");
        const size = ASPECT_PIXELS[i.aspect];
        const { width, height } = size;

        const voiceFile = join(folder, "voice-length.audio");
        if (i.voice) await writeFile(voiceFile, i.voice.bytes);
        const words = i.voice?.words ?? [];
        const voiceSeconds = i.voice ? (words.length > 0 ? Math.max(...words.map((w) => w.end)) : (await ffmpeg.probe(voiceFile)).seconds) : 0;

        // The voice is never cut off: shots slow down a little, then the last one holds.
        const planned = i.shots.reduce((sum, s) => sum + s.seconds, 0);
        const needed = voiceSeconds > 0 ? voiceSeconds + 0.25 : 0;
        const stretch = Math.min(MOST_STRETCH, Math.max(1, needed / planned));
        const shots: PreparedShot[] = [];
        for (const [index, shot] of i.shots.entries()) shots.push(await prepareShot(ffmpeg, folder, index, shot, size, stretch));
        const footage = shots.reduce((sum, s) => sum + s.seconds, 0);
        const body = onFrame(Math.max(footage, needed));
        const total = onFrame(body + END_CARD_SECONDS);

        const phrases = i.voice && words.length > 0 ? toPhrases(words, body) : scriptPhrases(i.script.shots, shots);
        const [type, logo] = await Promise.all([
          resolveBrandType(i.brand, [i.endCard.headline, i.endCard.sub, i.endCard.price, i.endCard.button, ...phrases.flatMap((p) => p.words.map((w) => w.text))], fonts),
          readLogos(i.brand),
        ]);
        const palette = buildPalette(i.brand, PLAIN_OVERLAY);
        const track = await drawCaptions({ phrases, seconds: total, aspect: i.aspect, width, height, type, palette, safeArea: i.safeArea ?? null });

        const geometry = closingGeometry({ aspect: i.aspect, overlay: PLAIN_OVERLAY, type, logo, name: i.brand.name, safeZones: true, safeArea: i.safeArea ?? null }, i.endCard, false);
        const card = join(folder, "card.png");
        await writeFile(card, (await paint({ geometry, width, height, photo: null, palette, overlay: PLAIN_OVERLAY, logo, lossless: true })).bytes);

        const sound = await mixAudio(ffmpeg, folder, { voice: i.voice?.bytes ?? null, music: i.music, spans: i.voice ? speechSpans(words, voiceSeconds) : [], seconds: total });

        const args = ["-y"];
        for (const shot of shots) args.push("-i", shot.file);
        const cardInput = shots.length;
        const cardSeconds = total - body;
        args.push("-loop", "1", "-framerate", String(FPS), "-t", n(cardSeconds), "-i", card);
        let next = cardInput + 1;
        const toVideo = "scale=in_range=pc:out_color_matrix=bt709:out_range=tv";
        const graph = shots.map((shot, index) => `[${index}:v:0]${shot.filter}[s${index}]`);
        graph.push(`${shots.map((_, index) => `[s${index}]`).join("")}concat=n=${shots.length}:v=1:a=0,tpad=stop_mode=clone:stop_duration=${n(body - footage + WIPE_SECONDS + 0.2)},trim=duration=${n(body + WIPE_SECONDS)},setpts=PTS-STARTPTS[cut]`);
        let picture = "cut";
        if (track) {
          const list = await writeCaptionTrack(folder, track, width);
          args.push("-f", "concat", "-safe", "0", "-i", list);
          graph.push(`[${next}:v:0]fps=${FPS},${toVideo},format=yuva420p[captions]`, `[${picture}][captions]overlay=0:${track.top}:eof_action=pass:format=yuv420[told]`);
          picture = "told";
          next++;
        }
        // The card slides its contents up over a plain field of the same colour, so only the type seems to move.
        const rise = `${n(height * 0.035)}*pow(1-clip((t-0.16)/0.5\\,0\\,1)\\,3)`;
        graph.push(
          `color=c=${palette.panel.replace("#", "0x")}:s=${width}x${height}:r=${FPS}:d=${n(cardSeconds)},format=rgb24,${toVideo},format=yuv420p[field]`,
          `[${cardInput}:v:0]${toVideo},format=yuva420p,fade=t=in:st=0.14:d=0.26:alpha=1[ink]`,
          `[field][ink]overlay=x=0:y='${rise}':format=yuv420:shortest=1,format=yuv420p,setsar=1,fps=${FPS},settb=AVTB[end]`,
          `[${picture}]format=yuv420p,setsar=1,fps=${FPS},settb=AVTB[story]`,
          `[story][end]xfade=transition=slideup:duration=${WIPE_SECONDS}:offset=${n(body)},setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709[out]`,
        );
        if (sound) args.push("-i", sound);
        else args.push("-f", "lavfi", "-i", `anullsrc=r=${SAMPLE_RATE}:cl=stereo`);

        const output = join(folder, "ad.mp4");
        await ffmpeg.run([
          ...args,
          "-filter_complex", graph.join(";"),
          "-map", "[out]", "-map", `${next}:a:0`,
          "-c:v", "libx264", "-profile:v", "high", "-preset", "medium", "-crf", "18", "-maxrate", "14M", "-bufsize", "28M", "-pix_fmt", "yuv420p",
          "-g", String(FPS * 2), "-threads", "4", "-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
          "-c:a", "aac", "-b:a", "192k", "-ar", String(SAMPLE_RATE), "-ac", "2",
          "-t", n(total), "-movflags", "+faststart", output,
        ]);

        const early = Math.min(body, 2.6);
        const frames: Buffer[] = [];
        for (let k = 0; k < 6; k++) frames.push(await grabFrame(ffmpeg, output, 0.15 + ((early - 0.3) * k) / 5, join(folder, `early-${k}.png`)));
        const poster = await sharp(await strongestFrame(frames)).jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toBuffer();
        const { seconds } = await ffmpeg.probe(output);
        return { bytes: new Uint8Array(await readFile(output)), mime: "video/mp4" as const, width, height, durationSeconds: Math.round((seconds || total) * 100) / 100, poster: new Uint8Array(poster) };
      }),

    keyFrames: (video, count) =>
      inTempFolder(async (folder) => {
        const file = join(folder, "video.mp4");
        await writeFile(file, video);
        const { seconds, hasVideo } = await ffmpeg.probe(file);
        if (!hasVideo || seconds <= 0) throw new Error("This is not a video that can be read");
        const frames: Uint8Array[] = [];
        for (let k = 0; k < Math.max(1, Math.floor(count)); k++) {
          const png = await grabFrame(ffmpeg, file, (seconds * (k + 0.5)) / Math.max(1, Math.floor(count)), join(folder, `frame-${k}.png`));
          frames.push(new Uint8Array(await sharp(png).jpeg({ quality: 90 }).toBuffer()));
        }
        return frames;
      }),
  };
}

/** Each shot's caption stays inside its own shot. */
function scriptPhrases(script: { caption: string }[], shots: PreparedShot[]): Phrase[] {
  let clock = 0;
  return shots.flatMap(({ seconds }, index) => {
    const start = clock;
    clock += seconds;
    const phrases = toPhrases(spreadCaption(script[index]?.caption ?? "", start, seconds), start + seconds);
    const last = phrases[phrases.length - 1];
    if (last) last.end = start + seconds;
    return phrases;
  });
}
