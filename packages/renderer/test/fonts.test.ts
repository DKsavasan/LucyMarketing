import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanFamilyName, createFontLoader } from "../src/index.ts";
import { bundledFonts } from "../src/fonts/bundled.ts";

let cacheDir: string;
beforeEach(async () => void (cacheDir = await mkdtemp(join(tmpdir(), "marketone-fonts-test-"))));
afterEach(() => rm(cacheDir, { recursive: true, force: true }));

async function fakeGoogle(families: Record<string, number[]>) {
  const bytes = (await bundledFonts())[0]!.data;
  const calls: string[] = [];
  const fetch = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    calls.push(String(input));
    if (url.hostname === "fonts.gstatic.com") return new Response(bytes.slice());
    const [family = "", axis] = (url.searchParams.get("family") ?? "").split(":wght@");
    const has = families[family];
    const weights = axis ? (has ?? []).filter((w) => axis.split(";").includes(String(w))) : (has ?? []).slice(0, 1);
    if (weights.length === 0) return new Response("", { status: 400 });
    return new Response(weights.map((w) => `@font-face { font-family: '${family}'; font-weight: ${w}; src: url(https://fonts.gstatic.com/${encodeURIComponent(family)}-${w}.ttf) format('truetype'); }`).join("\n"));
  }) as typeof globalThis.fetch;
  return { fetch, calls };
}

describe("font loader", () => {
  it("fetches a Google family once, then answers from memory and from disk", async () => {
    const { fetch, calls } = await fakeGoogle({ Lora: [400, 700] });
    const loader = createFontLoader({ fetch, cacheDir });
    const first = await loader.load("Lora", [400, 700]);
    expect(first).toMatchObject({ resolvedFamily: "Lora", exact: true });
    expect(first.files.map((f) => f.weight)).toEqual([400, 700]);
    const used = calls.length;
    await loader.load("Lora", [700, 400]);
    await createFontLoader({ fetch, cacheDir }).load("Lora", [400, 700]);
    expect(calls).toHaveLength(used);
  });

  it("takes the weight a family has when the asked one does not exist", async () => {
    const { fetch } = await fakeGoogle({ Anton: [400] });
    expect((await createFontLoader({ fetch, cacheDir }).load("anton", [800])).files.map((f) => f.weight)).toEqual([400]);
  });

  it("falls back to a relative for a family Google does not have", async () => {
    const { fetch } = await fakeGoogle({ Outfit: [400, 700] });
    expect(await createFontLoader({ fetch, cacheDir }).load("Circular Std", [400, 700])).toMatchObject({ resolvedFamily: "Outfit", exact: false });
  });

  it("uses the bundled family with no network", async () => {
    const loader = createFontLoader({ fetch: () => Promise.reject(new Error("offline")), cacheDir });
    const result = await loader.load("Lora", [400, 800]);
    expect(result).toMatchObject({ resolvedFamily: "Archivo", exact: false });
    expect(result.files.map((f) => f.weight)).toEqual([400, 800]);
    expect(await loader.load("Archivo", [700])).toMatchObject({ exact: true });
  }, 15_000);

  it("hides its cache folder from the bundler, which would otherwise collect the whole web folder", async () => {
    const source = await readFile(new URL("../src/font-loader.ts", import.meta.url), "utf8");
    const calls = [...source.matchAll(/await (readFile|writeFile|mkdir|rename)\((.{0,28})/g)];
    expect(calls.map(([, name]) => name).sort()).toEqual(["mkdir", "readFile", "readFile", "rename", "writeFile"]);
    for (const [call, , start] of calls) expect(start, call).toMatch(/^\/\* turbopackIgnore: true \*\//);
  });

  it("cleans names taken from website code", () => {
    expect(cleanFamilyName("__Inter_a1b2c3")).toBe("Inter");
    expect(cleanFamilyName("\"Satoshi Variable\", sans-serif")).toBe("Satoshi");
  });
});
