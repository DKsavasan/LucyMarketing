import sharp from "sharp";
import type { VisualSpec } from "@marketone/core";
import { bundledFonts } from "../src/fonts/bundled.ts";
import { createFontLoader } from "../src/font-loader.ts";
import type { BrandKit } from "../src/types.ts";

export const offline = createFontLoader({
  fetch: () => Promise.reject(new Error("no network in tests")),
  cacheDir: "/nonexistent/marketone-fonts",
});

export async function picture(svg: string, width = 900, height = 900): Promise<Uint8Array> {
  return new Uint8Array(await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${svg}</svg>`)).jpeg().toBuffer());
}

export const photos = {
  white: () => picture('<rect width="900" height="900" fill="#fbfbfb"/><circle cx="450" cy="500" r="180" fill="#c33"/>'),
  dark: () => picture('<rect width="900" height="900" fill="#07090c"/><circle cx="600" cy="450" r="250" fill="#2d6"/>'),
  busy: () =>
    picture(Array.from({ length: 300 }, (_, i) => `<circle cx="${(i * 397) % 900}" cy="${(i * 211) % 900}" r="${8 + ((i * 7) % 40)}" fill="hsl(${(i * 47) % 360} 80% ${20 + ((i * 13) % 70)}%)"/>`).join("")),
  grey: () => picture('<rect width="900" height="900" fill="#808080"/><rect x="300" y="300" width="300" height="300" fill="#8a8a8a"/>'),
};

const logo = (color: string) => ({ bytes: new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 60"><rect width="60" height="60" fill="${color}"/><rect x="80" y="20" width="120" height="20" fill="${color}"/></svg>`), mime: "image/svg+xml" });

export async function brand(overrides: Partial<BrandKit> = {}): Promise<BrandKit> {
  const fonts = await bundledFonts();
  return {
    name: "Acme",
    colors: [
      { hex: "#1f3d2b", role: "primary" },
      { hex: "#f5efe3", role: "background" },
      { hex: "#e07a3f", role: "accent" },
      { hex: "#1b1a17", role: "text" },
    ],
    displayFont: fonts,
    bodyFont: fonts,
    logo: logo("#1f3d2b"),
    logoLight: logo("#f5efe3"),
    ...overrides,
  };
}

export const overlay = (template: VisualSpec["overlay"]["template"], more: Partial<VisualSpec["overlay"]> = {}): VisualSpec["overlay"] => ({
  template, textZone: "bottom", textColor: "#ffffff", panelColor: null, headlineScale: "l", ...more,
});

export const text = { headline: "Roasted on Monday, at your door by Thursday", sub: "Small batches from three farms we visit every year.", price: "$14", button: "Order a bag" };
export const TEMPLATES = ["bottom_panel", "top_headline", "side_split", "quiet_corner", "big_number", "quote_card"] as const;
export const ASPECTS = ["9:16", "4:5", "1:1", "1.91:1", "16:9"] as const;
