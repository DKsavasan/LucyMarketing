import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { ASPECT_PIXELS } from "@marketone/core";
import { createImageRenderer } from "../src/index.ts";
import { ASPECTS, TEMPLATES, brand, offline, overlay, photos, picture, text } from "./helpers.ts";

const renderer = createImageRenderer({ fonts: offline });

describe("ad", () => {
  it.each(TEMPLATES)("%s reaches readable contrast on every kind of photo and ratio", async (template) => {
    const kit = await brand();
    const kinds = Object.values(photos);
    for (const [n, aspect] of ASPECTS.entries()) {
      for (const photo of [kinds[n % kinds.length], kinds[(n + 1) % kinds.length]]) {
        const image = await renderer.ad({ photo: await photo!(), aspect, overlay: overlay(template), text, brand: kit });
        const meta = await sharp(image.bytes).metadata();
        expect([meta.width, meta.height]).toEqual([ASPECT_PIXELS[aspect].width, ASPECT_PIXELS[aspect].height]);
        expect(image.contrast).toBeGreaterThanOrEqual(4.5);
        expect(image.textZone!.x + image.textZone!.width).toBeLessThanOrEqual(image.width);
      }
    }
  }, 60_000);

  it("stays readable with awkward brand colours", async () => {
    for (const hex of ["#ffe600", "#7f7f7f", "#ff4d23", "#ffffff", "#000000", "#00a3ff"]) {
      const kit = await brand({ colors: [{ hex, role: "primary" }], logo: null, logoLight: null });
      for (const template of ["bottom_panel", "big_number", "quote_card"] as const) {
        const image = await renderer.ad({ photo: await photos.grey(), aspect: "1:1", overlay: overlay(template, { textColor: hex, panelColor: hex }), text, brand: kit });
        expect(image.contrast, `${template} on ${hex}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  }, 60_000);

  it("works with no colours, fonts or logo", async () => {
    const image = await renderer.ad({ photo: await photos.busy(), aspect: "4:5", overlay: overlay("top_headline"), text, brand: { name: "Acme", colors: [], displayFont: [], bodyFont: [], logo: null, logoLight: null } });
    expect(image.contrast).toBeGreaterThanOrEqual(4.5);
  });

  it("explains a file that is not a photo and a missing headline", async () => {
    const kit = await brand();
    const base = { aspect: "1:1" as const, overlay: overlay("bottom_panel"), brand: kit };
    await expect(renderer.ad({ ...base, photo: new Uint8Array([1, 2, 3]), text })).rejects.toThrow(/could not be read/);
    await expect(renderer.ad({ ...base, photo: await photos.white(), text: { ...text, headline: " " } })).rejects.toThrow(/headline/);
  });
});

describe("carousel", () => {
  it("adds a closing frame and holds the panel still", async () => {
    const frames = [{ headline: "Roasted on Monday", sub: null }, { headline: "From three farms we visit every single year of the decade", sub: "All of them small." }];
    const images = await renderer.carousel({ photos: [await photos.white(), await photos.dark()], aspect: "1:1", overlay: overlay("bottom_panel"), frames, closing: text, brand: await brand() });
    expect(images).toHaveLength(3);
    const panelTop = async (bytes: Uint8Array) => {
      const { data, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
      let y = info.height - 1;
      while (y > 0 && Math.abs((data[(y * info.width + 8) * 3] ?? 0) - 0x1f) < 6 && Math.abs((data[(y * info.width + 8) * 3 + 1] ?? 0) - 0x3d) < 6) y--;
      return y;
    };
    expect(await panelTop(images[0]!.bytes)).toBe(await panelTop(images[1]!.bytes));
    for (const image of images) expect(image.contrast).toBeGreaterThanOrEqual(4.5);
  });
});

describe("crop", () => {
  const offCentre = () => picture('<rect width="1600" height="600" fill="#e9e9e9"/><circle cx="1300" cy="300" r="140" fill="#c22"/>', 1600, 600);
  const redShare = async (bytes: Uint8Array) => {
    const { data, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
    let red = 0;
    for (let i = 0; i < info.width * info.height; i++) if ((data[i * 3] ?? 0) > 150 && (data[i * 3 + 1] ?? 0) < 90) red++;
    return red / (info.width * info.height);
  };

  it("finds a subject that is off to one side", async () => {
    const image = await renderer.crop({ image: await offCentre(), aspect: "1:1" });
    expect([image.width, image.height, image.textZone]).toEqual([1080, 1080, null]);
    expect(await redShare(image.bytes)).toBeGreaterThan(0.15);
  });

  it("follows a given focus instead", async () => {
    expect(await redShare((await renderer.crop({ image: await offCentre(), aspect: "1:1", focus: { x: 0.1, y: 0.5 } })).bytes)).toBe(0);
  });
});
