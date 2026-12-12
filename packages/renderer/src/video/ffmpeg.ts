import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const TIMEOUT_MS = 8 * 60_000;

export interface Probe {
  seconds: number;
  hasVideo: boolean;
  hasAudio: boolean;
  /** Older SD colour maths. Everything else, tagged or not, is treated as HD. */
  legacyColour: boolean;
}

export interface Ffmpeg {
  run(args: string[]): Promise<string>;
  probe(file: string): Promise<Probe>;
  /** Integrated loudness in LUFS and true peak in dB, or null for silence. */
  loudness(file: string): Promise<Loudness | null>;
}

export interface Loudness {
  integrated: number;
  peak: number;
  range: number;
  threshold: number;
}

async function findBinary(path: string | undefined): Promise<string> {
  if (path) return path;
  const { default: bundled } = await import("ffmpeg-static");
  const found = bundled as unknown as string | null;
  if (!found) throw new Error("ffmpeg has no build for this machine. Pass ffmpegPath.");
  return found;
}

export function createFfmpeg(path?: string): Ffmpeg {
  const launch = async (args: string[], mayFail = false): Promise<string> => {
    const binary = await findBinary(path);
    return new Promise((resolve, reject) => {
      const child = spawn(binary, ["-hide_banner", "-nostdin", ...args], { stdio: ["ignore", "ignore", "pipe"], timeout: TIMEOUT_MS, killSignal: "SIGKILL" });
      let log = "";
      child.stderr.setEncoding("utf8").on("data", (chunk: string) => (log = (log + chunk).slice(-60_000)));
      child.on("error", reject);
      child.on("close", (code, signal) => {
        if (code === 0 || (mayFail && !signal)) return resolve(log);
        const reason = log.split("\n").filter((l) => /error|invalid|no such|unable|failed/i.test(l)).slice(-4).join(" | ") || log.slice(-400);
        reject(new Error(signal ? "ffmpeg took too long and was stopped" : `ffmpeg failed: ${reason}`));
      });
    });
  };

  return {
    run: (args) => launch(args),
    async probe(file) {
      const log = await launch(["-i", file], true);
      const time = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(log);
      const video = /Stream #.*Video: (?!.*attached pic).*/.exec(log)?.[0];
      return {
        seconds: time ? Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3]) : 0,
        hasVideo: video !== undefined,
        hasAudio: /Stream #.*Audio:/.test(log),
        legacyColour: /smpte170m|bt470bg/.test(video ?? ""),
      };
    },
    async loudness(file) {
      return parseLoudness(await launch(["-i", file, "-map", "0:a:0", "-af", "loudnorm=print_format=json", "-f", "null", "-"]));
    },
  };
}

export function parseLoudness(log: string): Loudness | null {
  const block = log.slice(log.lastIndexOf("{"));
  const read = (name: string) => Number(new RegExp(`"${name}"\\s*:\\s*"(-?(?:[\\d.]+|inf))"`).exec(block)?.[1]);
  const result = { integrated: read("input_i"), peak: read("input_tp"), range: read("input_lra"), threshold: read("input_thresh") };
  return Object.values(result).every(Number.isFinite) && result.integrated > -69 ? result : null;
}

/** A private folder that is gone when the work ends, however it ends. */
export async function inTempFolder<T>(work: (folder: string) => Promise<T>): Promise<T> {
  const folder = await mkdtemp(join(tmpdir(), "marketone-video-"));
  try {
    return await work(folder);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
