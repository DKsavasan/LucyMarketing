/** @jsxRuntime automatic */
/** @jsxImportSource react */
import { Resvg } from "@resvg/resvg-js";
import type { ReactElement } from "react";
import satori from "satori";
import type { Box } from "./analyse.ts";
import type { Placed } from "./stage.ts";

export interface PaintedShape {
  box: Box;
  color: string;
  radius: number;
  lift?: boolean;
}

export interface PaintedText {
  placed: Placed;
  color: string;
}

/** Where a line's ink starts, and its baseline. */
export function lineOrigin(placed: Placed, index: number): { x: number; baseline: number; box: Box } {
  const line = placed.set.lines[index];
  if (!line) throw new Error("There is no such line");
  const ink = line.inkRight - line.inkLeft;
  const free = placed.width - ink;
  const x = placed.x + (placed.align === "center" ? free / 2 : placed.align === "end" ? free : 0);
  const baseline = placed.y + placed.set.capHeight + index * placed.set.lineHeight;
  return { x, baseline, box: { x, y: baseline - line.ascent, width: ink, height: line.ascent + line.descent } };
}

async function rasterize(element: ReactElement, width: number, height: number, texts: PaintedText[]): Promise<Buffer> {
  const faces = new Map(texts.flatMap((t) => t.placed.set.typeface.all()).map((f) => [f.id, f]));
  const svg = await satori(element, {
    width,
    height,
    pointScaleFactor: 0,
    fonts: [...faces.values()].map((f) => ({ name: f.id, data: Buffer.from(f.data), weight: 400 as const, style: "normal" as const })),
  });
  return new Resvg(svg, { font: { loadSystemFonts: false }, shapeRendering: 2, textRendering: 2 }).render().asPng();
}

export function drawShapes(shapes: PaintedShape[], width: number, height: number, anyText: PaintedText[]): Promise<Buffer> {
  const short = Math.min(width, height);
  return rasterize(
    <div style={{ display: "flex", position: "relative", width, height }}>
      {shapes.map(({ box, color, radius, lift }, i) => (
        <div
          key={i}
          style={{
            position: "absolute",
            left: box.x,
            top: box.y,
            width: box.width,
            height: box.height,
            backgroundColor: color,
            borderRadius: radius,
            ...(lift ? { boxShadow: `0 ${short * 0.012}px ${short * 0.05}px rgba(0,0,0,0.22)` } : {}),
          }}
        />
      ))}
    </div>,
    width,
    height,
    anyText,
  );
}

export function drawTexts(texts: PaintedText[], width: number, height: number): Promise<Buffer> {
  return rasterize(
    <div style={{ display: "flex", position: "relative", width, height }}>
      {texts.flatMap(({ placed, color }, t) =>
        placed.set.lines.map((line, i) => {
          const { set } = placed;
          const origin = lineOrigin(placed, i);
          const lineHeight = set.size * 1.4;
          return (
            <div
              key={`${t}-${i}`}
              style={{
                position: "absolute",
                left: origin.x - line.inkLeft,
                top: origin.baseline - set.typeface.baseline(line.text, set.weight, set.size, lineHeight),
                display: "flex",
                whiteSpace: "pre",
                direction: set.rtl ? "rtl" : "ltr",
                fontFamily: set.typeface.facesFor(line.text, set.weight).map((f) => f.id).join(", "),
                fontSize: set.size,
                lineHeight: `${lineHeight}px`,
                letterSpacing: set.tracking * set.size,
                color,
              }}
            >
              {line.text}
            </div>
          );
        }),
      )}
    </div>,
    width,
    height,
    texts,
  );
}
