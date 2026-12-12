import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FontFile } from "../types.ts";

export const BUNDLED_FAMILY = "Archivo";
export const BUNDLED_WEIGHTS = [400, 500, 600, 700, 800];

/** Bundlers may move this module away from the font files, so the package's usual locations are tried too. */
function fontDirectory(): string {
  const candidates = [
    process.env.MARKETONE_FONT_DIR,
    import.meta.url.startsWith("file:") ? dirname(fileURLToPath(import.meta.url)) : undefined,
    join(process.cwd(), "packages/renderer/src/fonts"),
    join(process.cwd(), "../../packages/renderer/src/fonts"),
    join(process.cwd(), "node_modules/@marketone/renderer/src/fonts"),
  ];
  const found = candidates.find((dir) => dir && existsSync(join(dir, `${BUNDLED_FAMILY}-400.ttf`)));
  if (!found) throw new Error("The bundled font files are missing. Set MARKETONE_FONT_DIR to the folder that holds them.");
  return found;
}

let loaded: Promise<FontFile[]> | undefined;

/** Archivo, static weights, SIL Open Font License (see OFL.txt). Works with no network. */
export function bundledFonts(): Promise<FontFile[]> {
  loaded ??= (async () => {
    const dir = fontDirectory();
    return Promise.all(
      BUNDLED_WEIGHTS.map(async (weight) => ({
        family: BUNDLED_FAMILY,
        weight,
        style: "normal" as const,
        data: new Uint8Array(await readFile(join(dir, `${BUNDLED_FAMILY}-${weight}.ttf`))),
      })),
    );
  })().catch((error) => {
    loaded = undefined;
    throw error;
  });
  return loaded;
}

/** For each weight asked for, the closest one a family has. */
export function closestWeights(files: FontFile[], weights: number[]): FontFile[] {
  if (files.length === 0) return [];
  const picked = weights.map((w) => files.reduce((best, f) => (Math.abs(f.weight - w) < Math.abs(best.weight - w) ? f : best)));
  return [...new Set(picked)];
}
