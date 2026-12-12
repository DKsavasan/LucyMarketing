/** How far a cost may run past the target before its bar is cut, so one bad ad does not flatten all the others. */
const CUT_AT = 2.6;

/** The cost at the far end of the scale. */
export function scaleFor(values: (number | null)[], target: number | null): number {
  const known = values.filter((v): v is number => v !== null && v > 0);
  const top = Math.max(0, ...known);
  if (!target) return top > 0 ? top * 1.04 : 1;
  return Math.max(target * 1.45, Math.min(top * 1.04, target * CUT_AT));
}

/** The share of the scale up to the target, the share past it, and whether the bar is longer than there is room for. */
export function segments(value: number | null, max: number, target: number | null): { within: number; over: number; cut: boolean } | null {
  if (value === null || value <= 0 || max <= 0) return null;
  const shown = Math.min(value, max), line = target ?? Infinity;
  return { within: Math.max(0.8, (Math.min(shown, line) / max) * 100), over: shown > line ? ((shown - line) / max) * 100 : 0, cut: value > max * 1.001 };
}
