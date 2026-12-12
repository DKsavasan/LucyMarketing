import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { BUNDLED_FAMILY, bundledFonts, closestWeights } from "./fonts/bundled.ts";
import { pickFallbackFamily } from "./font-match.ts";
import type { FontFile, FontLoader } from "./types.ts";

const CSS_ENDPOINT = "https://fonts.googleapis.com/css2";
/** Google serves complete static TTF files, not split WOFF2, to clients it does not recognise as a modern browser. */
const USER_AGENT = "curl/8.0";
const TIMEOUT_MS = 15_000;
const RETRIES = 2;

export interface FontLoaderOptions {
  fetch?: typeof globalThis.fetch;
  cacheDir?: string;
}

export interface SubsetFontLoader extends FontLoader {
  /** Only the glyphs needed for some text. Used for scripts whose full fonts weigh several megabytes. */
  loadSubset(family: string, weights: number[], characters: string): Promise<FontFile[]>;
}

const CachedIndex = z.object({ found: z.boolean(), files: z.array(z.object({ weight: z.number(), file: z.string() })) });

class NotOnGoogle extends Error {}

/** Site CSS often carries build-time names such as "__Inter_a1b2c3" or a whole font stack. */
export function cleanFamilyName(family: string): string {
  const first = (family.split(",")[0] ?? "").trim().replace(/^["']|["']$/g, "");
  return first
    .replace(/^__(.+?)_(?:Fallback_)?[0-9a-f]{5,}$/i, "$1")
    .replace(/_/g, " ")
    .replace(/[\s-]+(variable|var|vf|web|webfont)$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function titleCase(name: string): string {
  return name.replace(/-/g, " ").replace(/(^|\s)(\p{Ll})/gu, (_, space: string, letter: string) => space + letter.toUpperCase());
}

function parseFaces(css: string): { weight: number; url: string }[] {
  return [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].flatMap(([, body = ""]) => {
    const url = /url\((https:\/\/[^)]+)\)/.exec(body)?.[1];
    return url ? [{ weight: Number(/font-weight:\s*(\d+)/.exec(body)?.[1] ?? 400), url }] : [];
  });
}

export function createFontLoader(options: FontLoaderOptions = {}): SubsetFontLoader {
  const doFetch = options.fetch ?? globalThis.fetch;
  const cacheDir = options.cacheDir ?? join(tmpdir(), "marketone-fonts");
  const memory = new Map<string, Promise<FontFile[]>>();
  // The folder is only known at run time. Unmarked, these paths make `next build` collect the whole web folder
  const cached = (name: string) => join(/* turbopackIgnore: true */ cacheDir, name);

  async function request(url: string): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      try {
        const response = await doFetch(url, { headers: { "user-agent": USER_AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (response.status < 500 && response.status !== 429) return response;
        throw new Error(`Google Fonts answered ${response.status}`);
      } catch (error) {
        if (attempt >= RETRIES) throw error;
        await new Promise((resolve) => setTimeout(resolve, 300 * 2 ** attempt));
      }
    }
  }

  async function readCache(id: string, family: string): Promise<FontFile[]> {
    const index = CachedIndex.parse(JSON.parse(await readFile(/* turbopackIgnore: true */ cached(`${id}.json`), "utf8")));
    if (!index.found) throw new NotOnGoogle(family);
    return Promise.all(
      index.files.map(async ({ weight, file }) => ({ family, weight, style: "normal" as const, data: new Uint8Array(await readFile(/* turbopackIgnore: true */ cached(file))) })),
    );
  }

  async function writeCache(id: string, files: FontFile[] | null): Promise<void> {
    await mkdir(/* turbopackIgnore: true */ cacheDir, { recursive: true });
    const save = async (name: string, data: Uint8Array | string) => {
      const temporary = cached(`${name}.${process.pid}.${Math.random().toString(36).slice(2)}`);
      await writeFile(/* turbopackIgnore: true */ temporary, data);
      await rename(/* turbopackIgnore: true */ temporary, cached(name));
    };
    for (const f of files ?? []) await save(`${id}-${f.weight}.ttf`, f.data);
    const index: z.infer<typeof CachedIndex> = { found: files !== null, files: (files ?? []).map((f) => ({ weight: f.weight, file: `${id}-${f.weight}.ttf` })) };
    await save(`${id}.json`, JSON.stringify(index));
  }

  async function download(family: string, weights: number[], characters?: string): Promise<FontFile[]> {
    const name = encodeURIComponent(family).replace(/%20/g, "+");
    const text = characters ? `&text=${encodeURIComponent(characters)}` : "";
    const axis = `:wght@${weights.join(";")}`;
    let response = await request(`${CSS_ENDPOINT}?family=${name}${axis}${text}`);
    // A family with none of the asked weights answers 400, the same as an unknown family.
    if (response.status === 400) response = await request(`${CSS_ENDPOINT}?family=${name}${text}`);
    if (response.status === 400 || response.status === 404) throw new NotOnGoogle(family);
    if (!response.ok) throw new Error(`Google Fonts answered ${response.status}`);
    const faces = parseFaces(await response.text());
    if (faces.length === 0) throw new NotOnGoogle(family);
    return Promise.all(
      faces.map(async ({ weight, url }) => {
        const file = await request(url);
        if (!file.ok) throw new Error(`Google Fonts answered ${file.status} for a font file`);
        return { family, weight, style: "normal" as const, data: new Uint8Array(await file.arrayBuffer()) };
      }),
    );
  }

  function fetchFamily(family: string, weights: number[], characters?: string): Promise<FontFile[]> {
    const sorted = [...new Set(weights)].sort((a, b) => a - b);
    const glyphs = characters ? [...new Set(characters)].sort().join("") : undefined;
    const id = createHash("sha256").update(JSON.stringify([family, sorted, glyphs ?? null])).digest("hex").slice(0, 32);
    const known = memory.get(id);
    if (known) return known;
    const pending = readCache(id, family).catch(async (error: unknown) => {
      if (error instanceof NotOnGoogle) throw error;
      try {
        const files = await download(family, sorted, glyphs);
        await writeCache(id, files).catch(() => undefined);
        return files;
      } catch (failure) {
        if (failure instanceof NotOnGoogle) await writeCache(id, null).catch(() => undefined);
        throw failure;
      }
    });
    memory.set(id, pending);
    pending.catch((error: unknown) => {
      if (!(error instanceof NotOnGoogle)) memory.delete(id);
    });
    return pending;
  }

  async function firstAvailable(names: string[], weights: number[]): Promise<FontFile[] | null> {
    for (const name of new Set(names)) {
      try {
        return await fetchFamily(name, weights);
      } catch (error) {
        if (!(error instanceof NotOnGoogle)) throw error;
      }
    }
    return null;
  }

  return {
    async load(family, weights) {
      const wanted = weights.length > 0 ? weights : [400, 700];
      const name = cleanFamilyName(family);
      const bundled = async (exact: boolean) => ({ files: closestWeights(await bundledFonts(), wanted), resolvedFamily: BUNDLED_FAMILY, exact });
      if (name.toLowerCase() === BUNDLED_FAMILY.toLowerCase()) return bundled(true);
      try {
        const own = name ? await firstAvailable([name, titleCase(name)], wanted) : null;
        if (own) return { files: own, resolvedFamily: own[0]?.family ?? name, exact: true };
        const substitute = pickFallbackFamily(name);
        if (substitute === BUNDLED_FAMILY) return bundled(false);
        const files = await firstAvailable([substitute], wanted);
        return files ? { files, resolvedFamily: substitute, exact: false } : bundled(false);
      } catch {
        // No network: an ad in the bundled family beats no ad.
        return bundled(false);
      }
    },
    loadSubset: (family, weights, characters) => fetchFamily(family, weights, characters),
  };
}
