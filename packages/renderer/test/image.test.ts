import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { ASPECT_PIXELS } from "@marketone/core";
import { createImageRenderer } from "../src/index.ts";
import { readLogos } from "../src/image/logo.ts";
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

describe("what the words may cover", () => {
  const red = async (bytes: Uint8Array) => {
    const { data, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
    let n = 0;
    for (let i = 0; i < info.width * info.height; i++) if ((data[i * 3] ?? 0) > 190 && (data[i * 3 + 1] ?? 0) < 70 && (data[i * 3 + 2] ?? 0) < 70) n++;
    return n / (info.width * info.height);
  };
  // The product fills most of the frame and has a colour nothing else in the picture uses
  const product = () => picture('<rect width="900" height="1600" fill="#e8e4dc"/><rect x="170" y="330" width="560" height="900" fill="#e01010"/>', 900, 1600);

  it.each(["quote_card", "top_headline"] as const)("%s gives way to a layout beside the photo when it would hide the product", async (template) => {
    const kit = await brand();
    const asked = await renderer.ad({ photo: await product(), aspect: "9:16", overlay: overlay(template), text, brand: kit });
    const panel = await renderer.ad({ photo: await product(), aspect: "9:16", overlay: overlay("bottom_panel"), text, brand: kit });
    expect(await red(asked.bytes)).toBeCloseTo(await red(panel.bytes), 2);
  });

  it.each(["1:1", "4:5", "9:16"] as const)("never sets the small line across the product at %s", async (aspect) => {
    const { width, height } = ASPECT_PIXELS[aspect];
    // A busy edge keeps the picture from being pushed down, so the line would land on the red
    const stripes = Array.from({ length: 12 }, (_, i) => `<rect x="${(i * width) / 12}" width="${width / 24}" height="${height}" fill="#8a8f99"/>`).join("");
    const photo = await picture(`<rect width="${width}" height="${height}" fill="#b9bec8"/>${stripes}<rect x="${width * 0.2}" y="${height * 0.2}" width="${width * 0.6}" height="${height * 0.6}" fill="#e01010"/>`, width, height);
    const kit = await brand(), words = { headline: "Two lines about the thing we sell", sub: "And a small one under it.", price: null, button: null };
    const asked = await renderer.ad({ photo, aspect, overlay: overlay("top_headline"), text: words, brand: kit });
    const panel = await renderer.ad({ photo, aspect, overlay: overlay("bottom_panel"), text: words, brand: kit });
    expect(Buffer.from(asked.bytes).equals(Buffer.from(panel.bytes))).toBe(true);
  });

  it("shows a product on a plain ground whole", async () => {
    const photo = await picture('<rect width="900" height="900" fill="#fbfbfb"/><rect x="90" y="110" width="720" height="690" fill="#e01010"/>');
    const image = await renderer.ad({ photo, aspect: "1:1", overlay: overlay("bottom_panel"), text, brand: await brand() });
    const { data, info } = await sharp(image.bytes).raw().toBuffer({ resolveWithObject: true });
    const rows = new Set<number>(), columns = new Set<number>();
    for (let i = 0; i < info.width * info.height; i++) if ((data[i * 3] ?? 0) > 190 && (data[i * 3 + 1] ?? 0) < 70) { rows.add(Math.floor(i / info.width)); columns.add(i % info.width); }
    // Nothing is cut when the product keeps its proportions
    expect(columns.size / rows.size).toBeCloseTo(720 / 690, 1);
  });
});

describe("logo", () => {
  const draw = async (fill: string, ink: string) => new Uint8Array(await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200" fill="${fill}"/><ellipse cx="200" cy="100" rx="150" ry="60" fill="${ink}"/></svg>`)).png().toBuffer());
  it("keeps the coloured ground a logo stands on, whole", async () => {
    const set = await readLogos(await brand({ logo: { bytes: await draw("#0058a3", "#ffdb00"), mime: "image/png" }, logoLight: null }));
    expect(set?.aspect).toBeCloseTo(2, 2);
    expect(set?.marks.normal?.tile).toBe("#0058a3");
  });
  it("still takes away the white paper around a one-colour mark", async () => {
    const set = await readLogos(await brand({ logo: { bytes: await draw("#ffffff", "#114422"), mime: "image/png" }, logoLight: null }));
    expect(set?.aspect).toBeCloseTo(2.5, 1);
    expect(set?.marks.normal?.tile).toBeNull();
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
