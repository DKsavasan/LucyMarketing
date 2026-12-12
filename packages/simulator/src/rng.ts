/** Seeded randomness. Every entity and hour gets its own stream, so any hour can be drawn without drawing the ones before it. */

const mix = (h: number): number => {
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
};

export function hashText(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return mix(h);
}

/** Stable 32-bit hash of any mix of numbers and strings. Large seeds keep their high bits. */
export function hash(...parts: (number | string)[]): number {
  let h = 0x9e3779b9;
  for (const p of parts) {
    const n = typeof p === "string" ? hashText(p) : Number.isSafeInteger(p) ? (p | 0) ^ mix(Math.floor(p / 4294967296) | 0) : hashText(String(p));
    h = mix(Math.imul(h ^ n, 0xcc9e2d51) + 0x6d2b79f5);
  }
  return h;
}

export class Rng {
  private s = 0;
  constructor(seed = 0) { this.s = seed | 0; }
  static of(...parts: (number | string)[]): Rng { return new Rng(hash(...parts)); }
  /** Points this instance at the stream of one entity and one hour; avoids a new object per draw. */
  at(entity: number, slot: number): this { this.s = mix(Math.imul(entity ^ mix(slot | 0), 0xcc9e2d51) + 0x6d2b79f5) | 0; return this; }
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  between(lo: number, hi: number): number { return lo + (hi - lo) * this.next(); }
  int(lo: number, hi: number): number { return Math.floor(this.between(lo, hi + 1)); }
  chance(p: number): boolean { return this.next() < p; }
  pick<T>(items: readonly T[]): T { return items[Math.min(items.length - 1, Math.floor(this.next() * items.length))]!; }
  shuffle<T>(items: readonly T[]): T[] {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(this.next() * (i + 1)); [out[i], out[j]] = [out[j]!, out[i]!]; }
    return out;
  }
  normal(): number { return Math.sqrt(-2 * Math.log(1 - this.next())) * Math.cos(6.283185307179586 * this.next()); }
  /** Multiplier with mean 1. */
  lognormal(sd: number): number { return Math.exp(sd * this.normal() - (sd * sd) / 2); }
  poisson(mean: number): number {
    if (!(mean > 0)) return 0;
    if (mean < 30) {
      const u = this.next();
      let p = Math.exp(-mean), cdf = p, k = 0;
      while (u > cdf && k < 200) { k++; p *= mean / k; cdf += p; }
      return k;
    }
    const z = this.normal();
    return Math.max(0, Math.round(mean + Math.sqrt(mean) * z + (z * z - 1) / 6));
  }
  binomial(n: number, p: number): number {
    if (n <= 0 || !(p > 0)) return 0;
    if (p >= 1) return n;
    if (p > 0.5) return n - this.binomial(n, 1 - p);
    const mean = n * p;
    if (mean < 20) {
      const u = this.next(), odds = p / (1 - p);
      let q = Math.exp(n * Math.log1p(-p)), cdf = q, k = 0;
      while (u > cdf && k < n) { k++; q *= (odds * (n - k + 1)) / k; cdf += q; if (q < 1e-15 && k > mean) break; }
      return k;
    }
    const x = Math.round(mean + Math.sqrt(mean * (1 - p)) * this.normal());
    return x < 0 ? 0 : x > n ? n : x;
  }
}

/**
 * Splits a whole number over slices by weight, never giving a slice more than its cap.
 * The parts always add up to the total as long as the caps have room for it.
 */
export function splitCount(total: number, weights: ArrayLike<number>, caps: ArrayLike<number> | null, rng: Rng, out: Float64Array): void {
  const n = weights.length;
  out.fill(0, 0, n);
  if (total <= 0) return;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += weights[i]!;
  let left = total, rest = sum, last = -1;
  for (let i = 0; i < n && left > 0; i++) {
    const w = weights[i]!;
    if (w <= 0) continue;
    last = i;
    const k = rest - w <= 1e-12 * sum ? left : rng.binomial(left, w / rest);
    out[i] = k; left -= k; rest -= w;
  }
  if (left > 0) out[last < 0 ? 0 : last] = (out[last < 0 ? 0 : last] ?? 0) + left;
  if (!caps) return;
  let over = 0;
  for (let i = 0; i < n; i++) { const extra = out[i]! - caps[i]!; if (extra > 0) { out[i] = caps[i]!; over += extra; } }
  for (let i = 0; i < n && over > 0; i++) { const take = Math.min(over, caps[i]! - out[i]!); if (take > 0) { out[i] = out[i]! + take; over -= take; } }
}

/** Splits a whole number in proportion to the weights with no randomness (largest remainder). */
export function splitEvenly(total: number, weights: ArrayLike<number>, out: Float64Array): void {
  const n = weights.length;
  out.fill(0, 0, n);
  let sum = 0;
  for (let i = 0; i < n; i++) sum += weights[i]!;
  if (total <= 0) return;
  if (!(sum > 0)) { out[0] = total; return; }
  let used = 0;
  const rest: [number, number][] = [];
  for (let i = 0; i < n; i++) { const exact = (total * weights[i]!) / sum, whole = Math.floor(exact + 1e-9); out[i] = whole; used += whole; if (weights[i]! > 0) rest.push([exact - whole, i]); }
  rest.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; used < total && rest.length > 0; k = (k + 1) % rest.length) { const i = rest[k]![1]; out[i] = out[i]! + 1; used++; }
}

/** Standard normal cumulative distribution. */
export function normalCdf(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2), a = Math.abs(x) / Math.SQRT2;
  const erf = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a);
  return x >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}
