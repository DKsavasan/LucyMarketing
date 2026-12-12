import sharp from "sharp";

/** Scores a frame on sharpness, use of the tonal range and colour. Blurred, dark and washed-out frames lose. */
async function strength(frame: Buffer): Promise<number> {
  const { data, info } = await sharp(frame).resize({ width: 240 }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const lum = new Float64Array(width * height);
  let mean = 0;
  let colour = 0;
  for (let i = 0; i < lum.length; i++) {
    const [r, g, b] = [data[i * 3] ?? 0, data[i * 3 + 1] ?? 0, data[i * 3 + 2] ?? 0];
    lum[i] = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    mean += lum[i] ?? 0;
    colour += (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
  }
  mean /= lum.length;
  colour /= lum.length;
  let spread = 0;
  let detail = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const v = lum[i] ?? 0;
      spread += (v - mean) ** 2;
      detail += Math.abs(4 * v - (lum[i - 1] ?? 0) - (lum[i + 1] ?? 0) - (lum[i - width] ?? 0) - (lum[i + width] ?? 0));
    }
  }
  spread = Math.sqrt(spread / lum.length);
  detail /= lum.length;
  const exposure = 1 - Math.min(1, Math.abs(mean - 0.48) * 1.8);
  return Math.min(1, detail * 6) + Math.min(1, spread * 4) * 0.8 + exposure * 0.5 + Math.min(1, colour * 2) * 0.4;
}

export async function strongestFrame(frames: Buffer[]): Promise<Buffer> {
  let best: { frame: Buffer; score: number } | null = null;
  for (const [index, frame] of frames.entries()) {
    // Earlier frames win ties, because the poster should match what plays first.
    const score = (await strength(frame)) - index * 0.015;
    if (!best || score > best.score) best = { frame, score };
  }
  if (!best) throw new Error("There are no frames to choose from");
  return best.frame;
}
