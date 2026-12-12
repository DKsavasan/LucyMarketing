import { describe, expect, it } from "vitest";
import { classifyFamily, pickFallbackFamily } from "../src/index.ts";
import { bundledFonts } from "../src/fonts/bundled.ts";
import { fallbackFontsFor, isRtl, tokenize } from "../src/text/scripts.ts";
import { resolveBrandType } from "../src/text/typeface.ts";
import { fitText } from "../src/text/typeset.ts";
import { brand, offline } from "./helpers.ts";

describe("fallback families", () => {
  it.each([
    ["Circular Std", "geometric", "Outfit"],
    ["Helvetica Neue", "grotesk", "Archivo"],
    ["Canela", "serif", "Cormorant"],
    ["SF Pro Rounded", "rounded", "Nunito"],
    ["Rockwell", "slab", "Roboto Slab"],
    ["SF Mono", "mono", "JetBrains Mono"],
    ["Druk Wide", "display", "Anton"],
    ["Something Nobody Knows", "grotesk", "Archivo"],
  ])("%s is %s and falls back to %s", (family, fontClass, fallback) => {
    expect(classifyFamily(family)).toBe(fontClass);
    expect(pickFallbackFamily(family)).toBe(fallback);
  });
});

describe("line breaking", () => {
  const set = async (text: string, width: number, maxLines = 4) => {
    const { display } = await resolveBrandType(await brand(), [text], offline);
    return fitText(text, { typeface: display, weight: 800, width, maxSize: 100, minSize: 40, maxLines });
  };

  it("leaves no lonely last word", async () => {
    for (const width of [500, 600, 700, 800, 900]) {
      const { lines } = await set("The quiet kettle that boils in under two minutes a day", width);
      if (lines.length > 1) expect(lines.at(-1)!.text.split(" ").length).toBeGreaterThan(1);
    }
  });

  it("keeps a number with its unit", async () => {
    for (const width of [420, 520, 620, 720]) {
      for (const line of (await set("Runs for 40 hours on one charge", width)).lines) expect(line.text).not.toMatch(/40$/);
    }
  });

  it("never loses a word and never overflows", async () => {
    const text = "You have tried the app, the plan and the smart watch, now try a coach who texts you back within an hour";
    const { lines, width } = await set(text, 620);
    expect(lines.map((l) => l.text).join(" ")).toBe(text);
    expect(width).toBeLessThanOrEqual(620);
  });

  it("breaks scripts without spaces and keeps closing marks off the start of a line", () => {
    const tokens = tokenize("乾燥肌が落ち着く。無香料です。");
    expect(tokens.length).toBeGreaterThan(3);
    for (const token of tokens) expect(token.text).not.toMatch(/^[。、]/);
  });
});

describe("scripts", () => {
  it("sets Turkish in the brand's own font", async () => {
    const { display } = await resolveBrandType(await brand(), ["Çiğ köfte, ığdır şöleni İĞŞ"], offline);
    expect(display.facesFor("İĞŞ", 800)).toHaveLength(1);
  });

  it("names a fallback for each script present", () => {
    const names = (t: string) => fallbackFontsFor(t, t).map((f) => f.sans);
    expect(names("خصم")).toEqual(["Noto Sans Arabic"]);
    expect(names("新しい靴")).toEqual(["Noto Sans JP"]);
    expect(names("新鞋")).toEqual(["Noto Sans SC"]);
    expect(names("할인")).toEqual(["Noto Sans KR"]);
    expect(names("Скидка")).toEqual(["Noto Sans"]);
  });

  it("uses a loaded fallback for what the brand font lacks and survives without one", async () => {
    const [file] = await bundledFonts();
    const asked: string[] = [];
    const loader = { ...offline, load: async (family: string) => (asked.push(family), { files: [{ ...file!, family }], resolvedFamily: family, exact: true }) };
    await resolveBrandType(await brand(), ["خصم اليوم"], loader);
    expect(asked).toContain("Noto Sans Arabic");
    await expect(resolveBrandType(await brand(), ["新しい靴"], offline)).resolves.toBeDefined();
  });

  it("reads direction from the first letter", () => {
    expect(isRtl("٦٠ يومًا")).toBe(true);
    expect(isRtl("60 days خصم")).toBe(false);
  });
});

it("keeps Japanese particles with the word they follow", () => {
  for (const { text } of tokenize("乾燥肌が三日目の朝に落ち着く")) expect(text).not.toMatch(/^[がのにをは]/);
});
