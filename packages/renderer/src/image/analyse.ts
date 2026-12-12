import sharp from "sharp";
import { luminance } from "./color.ts";

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const GRID = 160;

/** Where a picture's subject is, on a coarse grid. Sums over any rectangle are constant time. */
export class AttentionMap {
  readonly width: number;
  readonly height: number;
  readonly #sums: Float64Array;
  readonly center: { x: number; y: number };

  constructor(width: number, height: number, cells: Float64Array) {
    this.width = width;
    this.height = height;
    this.#sums = new Float64Array((width + 1) * (height + 1));
    let total = 0;
    let mx = 0;
    let my = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const v = cells[y * width + x] ?? 0;
        total += v;
        mx += v * (x + 0.5);
        my += v * (y + 0.5);
      }
    }
    const scale = total > 0 ? 1 / total : 0;
    for (let y = 0; y < height; y++) {
      let row = 0;
      for (let x = 0; x < width; x++) {
        row += (cells[y * width + x] ?? 0) * scale;
        this.#sums[(y + 1) * (width + 1) + x + 1] = (this.#sums[y * (width + 1) + x + 1] ?? 0) + row;
      }
    }
    this.center = total > 0 ? { x: (mx * scale) / width, y: (my * scale) / height } : { x: 0.5, y: 0.5 };
  }

  /** Share of all attention that falls inside a box given in 0..1 picture coordinates. */
  share(box: Box): number {
    const clampX = (v: number) => Math.min(this.width, Math.max(0, Math.round(v * this.width)));
    const clampY = (v: number) => Math.min(this.height, Math.max(0, Math.round(v * this.height)));
    const [x0, x1] = [clampX(box.x), clampX(box.x + box.width)];
    const [y0, y1] = [clampY(box.y), clampY(box.y + box.height)];
    const at = (x: number, y: number) => this.#sums[y * (this.width + 1) + x] ?? 0;
    return at(x1, y1) - at(x0, y1) - at(x1, y0) + at(x0, y0);
  }
}

export interface Edges {
  top: boolean;
  bottom: boolean;
  left: boolean;
  right: boolean;
}

export interface Analysis {
  /** Where a viewer looks. */
  attention: AttentionMap;
  /** Raw detail, whether or not it matters. Type reads badly on it. */
  texture: AttentionMap;
  /** Sides where the picture is so even that it can be continued past its frame. */
  calm: Edges;
}

/**
 * Gradient energy weighted by how far each spot's colour is from the picture's edges and average.
 * Texture alone (grass, carpet) scores low, an object that stands out scores high.
 */
export async function analyse(image: Buffer): Promise<Analysis> {
  const { data, info } = await sharp(image)
    .flatten({ background: "#ffffff" })
    .resize({ width: GRID, height: GRID, fit: "inside" })
    .blur(0.8)
    .removeAlpha()
    .toColourspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const n = width * height;
  const lum = new Float64Array(n);
  const ch = [new Float64Array(n), new Float64Array(n), new Float64Array(n)] as const;
  const warmth = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const r = data[i * channels] ?? 0;
    const g = data[i * channels + 1] ?? r;
    const b = data[i * channels + 2] ?? r;
    lum[i] = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    ch[0][i] = (r - g) / 255;
    ch[1][i] = (0.5 * (r + g) - b) / 255;
    ch[2][i] = lum[i] ?? 0;
    warmth[i] = skinLikeness(r, g, b);
  }
  const border = [0, 0, 0];
  let borderCount = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x > width * 0.06 && x < width * 0.94 && y > height * 0.06 && y < height * 0.94) continue;
      ch.forEach((c, k) => (border[k] = (border[k] ?? 0) + (c[y * width + x] ?? 0)));
      borderCount++;
    }
  }
  const edgeColor = border.map((v) => v / Math.max(1, borderCount));
  const energy = new Float64Array(n);
  const contrastToEdge = new Float64Array(n);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const px = (dx: number, dy: number) => lum[Math.min(height - 1, Math.max(0, y + dy)) * width + Math.min(width - 1, Math.max(0, x + dx))] ?? 0;
      const gx = px(1, -1) + 2 * px(1, 0) + px(1, 1) - px(-1, -1) - 2 * px(-1, 0) - px(-1, 1);
      const gy = px(-1, 1) + 2 * px(0, 1) + px(1, 1) - px(-1, -1) - 2 * px(0, -1) - px(1, -1);
      energy[i] = Math.hypot(gx, gy);
      const d = ch.map((c, k) => (c[i] ?? 0) - (edgeColor[k] ?? 0));
      contrastToEdge[i] = Math.hypot((d[0] ?? 0) * 1.4, (d[1] ?? 0) * 1.4, (d[2] ?? 0) * 0.8);
    }
  }
  const soft = boxBlur(energy, width, height, Math.max(2, Math.round(Math.min(width, height) * 0.05)));
  const distinct = boxBlur(contrastToEdge, width, height, Math.max(1, Math.round(Math.min(width, height) * 0.03)));
  const people = boxBlur(warmth, width, height, 2);
  const peak = (a: Float64Array) => a.reduce((m, v) => Math.max(m, v), 1e-6);
  const [pe, pd] = [peak(soft), peak(distinct)];
  const cells = new Float64Array(n);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const e = (soft[i] ?? 0) / pe;
      const d = (distinct[i] ?? 0) / pd;
      const cx = (x + 0.5) / width - 0.5;
      const cy = (y + 0.5) / height - 0.5;
      const centred = 1 - 0.55 * Math.min(1, Math.hypot(cx, cy) / 0.6);
      cells[i] = (0.12 * e + e * d + 0.25 * d * d) * centred * (1 + 2 * (people[i] ?? 0));
    }
  }
  return { attention: new AttentionMap(width, height, cells), texture: new AttentionMap(width, height, energy), calm: calmEdges(data, width, height, channels) };
}

/** Skin of any depth shares a narrow band of hue, which is enough to keep faces and hands in a crop. */
function skinLikeness(r: number, g: number, b: number): number {
  const most = Math.max(r, g, b);
  const least = Math.min(r, g, b);
  if (r !== most || most < 50 || most === least) return 0;
  const hue = (60 * (g - b)) / (most - least);
  const saturation = (most - least) / most;
  return hue >= 6 && hue <= 38 && saturation >= 0.18 && saturation <= 0.68 ? 1 : 0;
}

function calmEdges(data: Buffer, width: number, height: number, channels: number): Edges {
  const depth = Math.max(2, Math.round(Math.min(width, height) * 0.035));
  const calm = (length: number, at: (along: number, deep: number) => number) => {
    let rough = 0;
    for (let c = 0; c < 3; c++) {
      const value = (along: number, deep: number) => data[at(Math.min(length - 1, Math.max(0, along)), deep) * channels + c] ?? 0;
      const line = Array.from({ length }, (_, i) => {
        let sum = 0;
        for (let d = 0; d < depth; d++) sum += value(i, d);
        return sum / depth;
      });
      const steps = line.slice(3).map((v, i) => Math.abs(v - (line[i] ?? 0)));
      const across = line.map((_, i) => Math.abs(value(i, 0) - value(i, depth - 1)));
      rough = Math.max(rough, percentile(steps, 0.98), percentile(across, 0.95) * 0.7);
    }
    return rough < 9;
  };
  return {
    top: calm(width, (a, d) => d * width + a),
    bottom: calm(width, (a, d) => (height - 1 - d) * width + a),
    left: calm(height, (a, d) => a * width + d),
    right: calm(height, (a, d) => a * width + width - 1 - d),
  };
}

function boxBlur(source: Float64Array, width: number, height: number, radius: number): Float64Array {
  const pass = (input: Float64Array, horizontal: boolean) => {
    const out = new Float64Array(input.length);
    const [outer, inner] = horizontal ? [height, width] : [width, height];
    const at = (o: number, i: number) => (horizontal ? o * width + i : i * width + o);
    for (let o = 0; o < outer; o++) {
      let sum = 0;
      for (let i = -radius; i <= radius; i++) sum += input[at(o, Math.min(inner - 1, Math.max(0, i)))] ?? 0;
      for (let i = 0; i < inner; i++) {
        out[at(o, i)] = sum / (radius * 2 + 1);
        sum += (input[at(o, Math.min(inner - 1, i + radius + 1))] ?? 0) - (input[at(o, Math.max(0, i - radius))] ?? 0);
      }
    }
    return out;
  };
  let result = source;
  for (let k = 0; k < 2; k++) result = pass(pass(result, true), false);
  return result;
}

/** A finished picture reduced to block averages, so contrast is judged at the size of a letter stroke, not a pixel of grain. */
export interface PixelGrid {
  data: Buffer;
  width: number;
  height: number;
  scale: number;
}

const BLOCK = 4;

export async function pixelGrid(raw: Buffer, width: number, height: number, channels: 3 | 4): Promise<PixelGrid> {
  const { data, info } = await sharp(raw, { raw: { width, height, channels } })
    .removeAlpha()
    .resize({ width: Math.max(1, Math.round(width / BLOCK)), height: Math.max(1, Math.round(height / BLOCK)), fit: "fill", kernel: "cubic" })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, scale: info.width / width };
}

export interface Sample {
  x: number;
  y: number;
  r: number;
  g: number;
  b: number;
  l: number;
}

/** Block averages under a box given in picture pixels. */
export function samplesIn(grid: PixelGrid, box: Box): Sample[] {
  const samples: Sample[] = [];
  const x0 = Math.max(0, Math.floor(box.x * grid.scale));
  const y0 = Math.max(0, Math.floor(box.y * grid.scale));
  const x1 = Math.min(grid.width, Math.max(x0 + 1, Math.ceil((box.x + box.width) * grid.scale)));
  const y1 = Math.min(grid.height, Math.max(y0 + 1, Math.ceil((box.y + box.height) * grid.scale)));
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * grid.width + x) * 3;
      const [r, g, b] = [grid.data[i] ?? 0, grid.data[i + 1] ?? 0, grid.data[i + 2] ?? 0];
      samples.push({ x: (x + 0.5) / grid.scale, y: (y + 0.5) / grid.scale, r, g, b, l: luminance(r, g, b) });
    }
  }
  return samples;
}

export function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))))] ?? 0;
}

export function meanColor(samples: Sample[]): { r: number; g: number; b: number } {
  const n = Math.max(1, samples.length);
  const sum = samples.reduce((a, s) => ({ r: a.r + s.r, g: a.g + s.g, b: a.b + s.b }), { r: 0, g: 0, b: 0 });
  return { r: sum.r / n, g: sum.g / n, b: sum.b / n };
}
