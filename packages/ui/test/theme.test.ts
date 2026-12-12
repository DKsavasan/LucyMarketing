import { describe, expect, it } from "vitest";
import { contrast, oklchToHex, oklchToRgb, parseHex, rgbToOklch } from "../src/lib/color.ts";
import { brandTheme, brandThemeVars, DEFAULT_BRAND, SURFACES, type Scheme } from "../src/theme.ts";

const named = {
  black: "#000000", white: "#ffffff", yellow: "#ffd500", lemon: "#fffc00", neonGreen: "#39ff14", neonPink: "#ff10f0", cyan: "#00ffff",
  red: "#e4002b", orange: "#ff6b00", navy: "#001f5b", grey: "#808080", cream: "#fff8e7", petrol: DEFAULT_BRAND, brown: "#4b2e1e", mint: "#b8f2e6", lilac: "#c8b6ff",
};
const wheel = Array.from({ length: 36 }, (_, i) => i * 10).flatMap((h) =>
  [0.25, 0.45, 0.62, 0.78, 0.92].flatMap((l) => [0.04, 0.12, 0.3].map((c) => oklchToHex({ l, c, h }))),
);
const all = [...Object.values(named), ...wheel];
const rgb = (hex: string) => parseHex(hex)!;

describe("accent contrast", () => {
  for (const scheme of ["light", "dark"] as Scheme[]) {
    const s = SURFACES[scheme];
    it(`keeps text on the accent readable in ${scheme}`, () => {
      for (const hex of all) {
        const set = brandTheme(hex)[scheme];
        expect(contrast(rgb(set.accent), rgb(set.onAccent)), `${hex} accent ${set.accent}`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(rgb(set.accentHover), rgb(set.onAccent)), `${hex} hover ${set.accentHover}`).toBeGreaterThanOrEqual(4.5);
      }
    });
    it(`keeps accent text readable on every ${scheme} surface`, () => {
      for (const hex of all) {
        const theme = brandTheme(hex);
        for (const l of [s.ground, s.surface, s.sunken]) {
          const bg = oklchToRgb({ l, c: 0.01, h: theme.hue });
          expect(contrast(rgb(theme[scheme].accentInk), bg), `${hex} ink ${theme[scheme].accentInk}`).toBeGreaterThanOrEqual(4.5);
        }
        const soft = oklchToRgb({ l: s.soft, c: Math.min(theme.chroma * 0.4, 0.05), h: theme.hue });
        expect(contrast(rgb(theme[scheme].accentInk), soft), `${hex} ink on soft`).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
  it("lifts the fill off a dark ground", () => {
    for (const hex of all) {
      const theme = brandTheme(hex);
      expect(contrast(rgb(theme.dark.accent), oklchToRgb({ l: SURFACES.dark.ground, c: 0.01, h: theme.hue })), hex).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("brand reading", () => {
  it("keeps the brand's own hue", () => {
    for (const hex of ["#e4002b", "#ff6b00", "#1a73e8", "#7b2ff7", "#0a7d4b"]) {
      const want = rgbToOklch(rgb(hex)).h;
      expect(Math.abs(rgbToOklch(rgb(brandTheme(hex).light.accent)).h - want)).toBeLessThan(6);
    }
  });
  it("leaves a usable brand colour almost untouched in light", () => {
    expect(brandTheme(DEFAULT_BRAND).light.accent.toLowerCase()).toBe(DEFAULT_BRAND.toLowerCase());
    expect(rgbToOklch(rgb(brandTheme("#ffd500").light.accent)).l).toBeGreaterThan(0.8);
  });
  it("falls back to ink for black and white, and to petrol for nothing or nonsense", () => {
    expect(brandTheme("#000000").chroma).toBe(0);
    expect(brandTheme("#ffffff").chroma).toBe(0);
    expect(brandTheme("#ffffff").light.accent).toBe(brandTheme("#000000").light.accent);
    expect(brandThemeVars(null)).toEqual(brandThemeVars(DEFAULT_BRAND));
    expect(brandThemeVars("not a colour")).toEqual(brandThemeVars(DEFAULT_BRAND));
  });
  it("accepts short and upper-case hex", () => {
    expect(brandThemeVars("#F00")).toEqual(brandThemeVars("#ff0000"));
  });
});

describe("fixed inks", () => {
  // Mirrors the neutral and status steps in styles.css, over a range of hues.
  const inks = { light: { ink: 0.215, ink2: 0.43, ink3: 0.515 }, dark: { ink: 0.955, ink2: 0.79, ink3: 0.69 } };
  const status = {
    light: { good: [0.44, 0.11, 152], warn: [0.47, 0.1, 65], bad: [0.48, 0.18, 27] },
    dark: { good: [0.8, 0.14, 155], warn: [0.84, 0.13, 80], bad: [0.76, 0.13, 25] },
  } as const;
  for (const scheme of ["light", "dark"] as Scheme[]) {
    it(`reads as AA text on every ${scheme} surface`, () => {
      const s = SURFACES[scheme];
      for (let h = 0; h < 360; h += 15) {
        for (const l of [s.ground, s.surface, s.sunken]) {
          const bg = oklchToRgb({ l, c: 0.01, h });
          for (const [name, value] of Object.entries(inks[scheme])) expect(contrast(oklchToRgb({ l: value, c: 0.014, h }), bg), `${name} on ${l}`).toBeGreaterThanOrEqual(4.5);
          for (const [name, [sl, sc, sh]] of Object.entries(status[scheme])) expect(contrast(oklchToRgb({ l: sl, c: sc, h: sh }), bg), `${name} on ${l}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    });
  }
});
