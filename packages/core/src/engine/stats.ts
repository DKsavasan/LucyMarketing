export function lnGamma(x: number): number {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  const t = x + 5.5 - (x + 0.5) * Math.log(x + 5.5);
  let series = 1.000000000190015;
  c.forEach((v, i) => { series += v / (x + 1 + i); });
  return -t + Math.log((2.5066282746310005 * series) / x);
}

/** Regularised incomplete beta: the chance a Beta(a, b) draw is at or below x. */
export function betaCdf(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? (front * fraction(x, a, b)) / a : 1 - (front * fraction(1 - x, b, a)) / b;
}
function fraction(x: number, a: number, b: number): number {
  const tiny = 1e-300;
  let c = 1, d = 1 - ((a + b) * x) / (a + 1);
  d = 1 / (Math.abs(d) < tiny ? tiny : d);
  let h = d;
  for (let m = 1; m <= 500; m++) {
    const even = (m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m));
    d = 1 + even * d; c = 1 + even / c;
    d = 1 / (Math.abs(d) < tiny ? tiny : d); c = Math.abs(c) < tiny ? tiny : c;
    h *= d * c;
    const odd = (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1));
    d = 1 + odd * d; c = 1 + odd / c;
    d = 1 / (Math.abs(d) < tiny ? tiny : d); c = Math.abs(c) < tiny ? tiny : c;
    const step = d * c;
    h *= step;
    if (Math.abs(step - 1) < 1e-12) break;
  }
  return h;
}

export interface GammaBelief { shape: number; rate: number }
/** Chance that one rate really is higher than another, worked out exactly. */
export const chanceHigher = (a: GammaBelief, b: GammaBelief): number => 1 - betaCdf(a.rate / (a.rate + b.rate), a.shape, b.shape);

export function normalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const tail = 0.3989422804014327 * Math.exp((-z * z) / 2) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? 1 - tail : tail;
}

/**
 * Two groups with counts x1, x2 over exposures e1, e2 (spend, clicks or impressions). Two-sided chance of a gap this big by luck alone,
 * from the exact conditional test: given the total count, x1 is binomial.
 */
export function rateRatioPValue(x1: number, e1: number, x2: number, e2: number): number {
  const a = Math.max(0, Math.round(x1)), b = Math.max(0, Math.round(x2)), n = a + b;
  if (n === 0 || !(e1 > 0) || !(e2 > 0)) return 1;
  const p = e1 / (e1 + e2);
  const atMost = a >= n ? 1 : 1 - betaCdf(p, a + 1, n - a);
  const atLeast = a <= 0 ? 1 : betaCdf(p, a, n - a + 1);
  return Math.min(1, 2 * Math.min(atMost, atLeast));
}

/** Two-proportion z test, for shares such as click-through rate where successes cannot exceed trials. */
export function twoProportionPValue(x1: number, n1: number, x2: number, n2: number): number {
  if (!(n1 > 0) || !(n2 > 0)) return 1;
  const pooled = (x1 + x2) / (n1 + n2), se = Math.sqrt(pooled * (1 - pooled) * (1 / n1 + 1 / n2));
  if (!(se > 0)) return 1;
  return 2 * (1 - normalCdf(Math.abs((x1 / n1 - x2 / n2) / se)));
}
