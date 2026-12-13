import { describe, expect, it } from "vitest";
import type { AspectRatio } from "@marketone/core";
import { Stage, type Geometry } from "../src/image/stage.ts";
import { TEMPLATES as LAYOUTS, findNumber } from "../src/image/templates.ts";
import { closingGeometry } from "../src/image/closing.ts";
import { lineBoxes, mirror } from "../src/image/paint.ts";
import type { Box } from "../src/image/analyse.ts";
import { resolveBrandType } from "../src/text/typeface.ts";
import type { SafeArea } from "../src/safe-area.ts";
import type { OverlayText } from "../src/types.ts";
import { ASPECTS, TEMPLATES, brand, offline, overlay, text } from "./helpers.ts";

const variants: Record<string, OverlayText> = {
  usual: text,
  short: { headline: "Lift", sub: null, price: null, button: null },
  long: {
    headline: "Feuchtigkeitsspendende Geschwindigkeitsverbesserung für Langstreckenläuferinnen im Winter",
    sub: "Kostenlose Rücksendung innerhalb von 60 Tagen, auch nach dem Laufen im Regen, Schnee und auf Schotter.",
    price: "129,00 € im Monat",
    button: "Jetzt die passende Größe finden",
  },
};

async function stageFor(aspect: AspectRatio, template: (typeof TEMPLATES)[number], t: OverlayText, logoAspect: number | null, safeArea: SafeArea | null = null) {
  const type = await resolveBrandType(await brand(), [t.headline, t.sub, t.price, t.button, "“"], offline);
  return new Stage({ aspect, type, text: t, overlay: overlay(template), logoAspect, name: "Acme", safeZones: true, safeArea, busy: () => 0 });
}

const overlaps = (a: Box, b: Box, slack = 1) => a.x + a.width > b.x + slack && b.x + b.width > a.x + slack && a.y + a.height > b.y + slack && b.y + b.height > a.y + slack;

function contents(g: Geometry) {
  const texts = g.groups.flatMap((group) => group.placed.filter((p) => p.role !== "label").map((p) => ({ name: p.role, boxes: lineBoxes(p) })));
  const buttons = g.groups.flatMap((group) => group.buttons.map((b) => ({ name: "button", boxes: [b.box] })));
  return [...texts, ...buttons, ...(g.logo ? [{ name: "logo", boxes: [g.logo.box] }] : [])];
}

describe.each(ASPECTS)("layouts at %s", (aspect) => {
  describe.each(TEMPLATES)("%s", (template) => {
    it.each(Object.keys(variants))("keeps %s text inside the frame and apart", async (name) => {
      for (const logoAspect of [null, 3.2, 1]) {
        const stage = await stageFor(aspect, template, variants[name] as OverlayText, logoAspect);
        const geometry = LAYOUTS[template](stage);
        const items = contents(geometry);
        for (const item of items) {
          for (const box of item.boxes) {
            expect(box.x, `${item.name} left`).toBeGreaterThanOrEqual(20);
            expect(box.x + box.width, `${item.name} right`).toBeLessThanOrEqual(stage.W - 20);
            expect(box.y, `${item.name} top`).toBeGreaterThanOrEqual(aspect === "9:16" ? stage.H * 0.14 - 6 : 20);
            expect(box.y + box.height, `${item.name} bottom`).toBeLessThanOrEqual(aspect === "9:16" ? stage.H * 0.8 + 26 : stage.H - 12);
            if (aspect === "9:16" && box.y > stage.H * 0.55) expect(box.x + box.width, `${item.name} clear of app buttons`).toBeLessThanOrEqual(stage.W * 0.88 + 1);
          }
        }
        items.forEach((a, i) =>
          items.slice(i + 1).forEach((b) => {
            const hit = a.boxes.some((x) => b.boxes.some((y) => overlaps(x, y)));
            expect(hit, `${a.name} over ${b.name}`).toBe(false);
          }),
        );
      }
    });
  });

  it("leaves room for everything on a closing frame", async () => {
    for (const withPhoto of [true, false]) {
      for (const t of Object.values(variants)) {
        const type = await resolveBrandType(await brand(), [t.headline, t.sub, t.price, t.button], offline);
        const g = closingGeometry({ aspect, overlay: overlay("bottom_panel"), type, logo: null, name: "Acme", safeZones: true }, t, withPhoto);
        const items = contents(g);
        items.forEach((a, i) => items.slice(i + 1).forEach((b) => expect(a.boxes.some((x) => b.boxes.some((y) => overlaps(x, y))), `${a.name} over ${b.name}`).toBe(false)));
      }
    }
  });
});

describe("vertical pictures in different apps", () => {
  const light: SafeArea = { top: 0.08, bottom: 0.18, left: 0.06, right: 0.06, buttons: { width: 0.06, height: 0 } };
  const heavy: SafeArea = { top: 0.12, bottom: 0.35, left: 0.11, right: 0.11, buttons: { width: 0.17, height: 0.56 } };
  describe.each([["light", light], ["heavy", heavy]] as const)("with a %s interface", (_name, area) => {
    it.each(TEMPLATES)("%s keeps every word and the logo where the app draws nothing", async (template) => {
      for (const t of Object.values(variants)) {
        for (const logoAspect of [null, 3.2, 1]) {
          const stage = await stageFor("9:16", template, t, logoAspect, area);
          const items = contents(LAYOUTS[template](stage));
          for (const item of items) {
            for (const box of item.boxes) {
              expect(box.y, `${item.name} top`).toBeGreaterThanOrEqual(stage.H * area.top - 2);
              expect(box.y + box.height, `${item.name} bottom`).toBeLessThanOrEqual(stage.H * (1 - area.bottom) + 26);
              expect(box.x, `${item.name} left`).toBeGreaterThanOrEqual(stage.W * area.left - 2);
              const right = box.y + box.height > stage.safe.buttons + 26 ? stage.safe.lowerRight : stage.safe.right;
              expect(box.x + box.width, `${item.name} right`).toBeLessThanOrEqual(right + 2);
            }
          }
          items.forEach((a, i) => items.slice(i + 1).forEach((b) => expect(a.boxes.some((x) => b.boxes.some((y) => overlaps(x, y))), `${a.name} over ${b.name}`).toBe(false)));
        }
      }
    });
    it.each(["bottom_panel", "side_split", "big_number"] as const)("%s never lays its panel over the photo", async (template) => {
      for (const t of Object.values(variants)) {
        const g = LAYOUTS[template](await stageFor("9:16", template, t, 3.2, area));
        for (const shape of g.shapes) expect(overlaps(shape.box, g.photo, 2)).toBe(false);
        expect(g.photo.height).toBeGreaterThan(1920 * 0.36);
      }
    });
  });
});

it("mirrors a layout for right-to-left text", async () => {
  const stage = await stageFor("16:9", "side_split", text, 3);
  const g = LAYOUTS.side_split(stage);
  const m = mirror(g, stage.W);
  expect(m.shapes[0]?.box.x).toBe(stage.W - (g.shapes[0]?.box.width ?? 0));
  const back = mirror(m, stage.W);
  expect(back.photo).toEqual(g.photo);
  expect(back.logo?.box.x).toBeCloseTo(g.logo?.box.x ?? 0);
  expect(m.groups[0]?.placed[0]?.align).toBe("end");
});

describe("findNumber", () => {
  it.each([
    ["$14", "$14", null, null],
    ["от 12 990 ₽ за пару", "12 990 ₽", "от", "за пару"],
    ["2 for $30", "$30", "2 for", null],
    ["$1,299.00", "$1,299.00", null, null],
    ["129,00 €", "129,00 €", null, null],
    ["$19-$29", "$19-$29", null, null],
    ["30% off", "30%", null, "off"],
  ])("never cuts %s in half", (price, number, before, after) => {
    expect(findNumber({ headline: "x", price })).toEqual({ headline: "x", number, before, after });
  });
  it("uses the headline's own figure when there is no price", () => {
    expect(findNumber({ headline: "4.9 stars from 3,200 brewers", price: null })).toMatchObject({ number: "4.9", headline: "stars from 3,200 brewers" });
    expect(findNumber({ headline: "Open 24/7 for you", price: null })).toMatchObject({ number: "24/7", headline: "Open 24/7 for you" });
    expect(findNumber({ headline: "No figures here", price: null })).toBeNull();
  });
});
