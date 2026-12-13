/** What was paid and what it brought. */
export interface Paid { spend: number; results: number }

/** From this many results a brand's own figure stands alone. Before that the published one still counts, as if it were a few results of its own. */
export const ENOUGH_RESULTS = 20;
export const PUBLISHED_WORTH = 5;
/** How far the same ads drift from one campaign to the next, on top of chance. */
export const DRIFT = 0.15;

/** How much the published figure still counts next to this many results of the brand's own. */
export const publishedWorth = (results: number, enough = ENOUGH_RESULTS): number => PUBLISHED_WORTH * Math.max(0, 1 - results / enough);

/**
 * What one result costs this brand: its own spend and results together with the published price, so the first few results already move it a little
 * and money that brought nothing counts as well. `own` is how much of the answer is the brand's own, 0 to 1.
 */
export function ownCost(paid: Paid | null | undefined, published: number | null, enough = ENOUGH_RESULTS): { cost: number | null; own: number } {
  const spend = Math.max(0, paid?.spend ?? 0), results = Math.max(0, paid?.results ?? 0);
  if (spend === 0) return { cost: published, own: 0 };
  if (!published) return { cost: results > 0 ? spend / results : null, own: 1 };
  const prior = publishedWorth(results, enough);
  return { cost: (spend + prior * published) / (results + prior), own: spend / (spend + prior * published) };
}

/** How `a` compares with `b`: `log` above 0 when a result costs less in `a`, and `sure` is that gap in standard errors. Null when either spent nothing. */
export function costGap(a: Paid, b: Paid): { log: number; variance: number; sure: number } | null {
  if (!(a.spend > 0) || !(b.spend > 0)) return null;
  // Half a result on each side, so none at all is still something to compare
  const x = Math.max(0, a.results) + 0.5, y = Math.max(0, b.results) + 0.5;
  const log = Math.log(x / a.spend / (y / b.spend)), variance = 1 / x + 1 / y + 2 * DRIFT ** 2;
  return { log, variance, sure: log / Math.sqrt(variance) };
}
