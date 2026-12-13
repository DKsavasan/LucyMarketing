export interface Change<R> { eventType: "INSERT" | "UPDATE" | "DELETE"; new: R; old: Partial<R> }
export interface RowOrder<R> { column: keyof R & string; ascending?: boolean }

/** A deleted row arrives with only its key columns, and a change can arrive twice or before the first read, so every case is an upsert by key. */
export function applyChange<R extends object>(rows: R[], change: Change<R>, keyOf: (row: R) => string): R[] {
  if (change.eventType === "DELETE") {
    const gone = keyOf(change.old as R);
    return rows.filter((r) => keyOf(r) !== gone);
  }
  const key = keyOf(change.new);
  const at = rows.findIndex((r) => keyOf(r) === key);
  if (at === -1) return [...rows, change.new];
  // Large unchanged values are left out of an update, so the old ones stay
  const next = [...rows];
  next[at] = { ...rows[at]!, ...change.new };
  return next;
}

export function sortRows<R extends object>(rows: R[], order?: RowOrder<R>): R[] {
  if (!order) return rows;
  const { column, ascending = true } = order;
  const sign = ascending ? 1 : -1;
  return [...rows].sort((a, b) => {
    const [x, y] = [a[column], b[column]];
    if (x === y) return 0;
    if (x === null || x === undefined) return 1;
    if (y === null || y === undefined) return -1;
    return (x < y ? -1 : 1) * sign;
  });
}

/**
 * Rows the server just rendered, with the lines that arrived here while that page was on its way. Only for tables that are written once and
 * never changed, where a line this page already has cannot have gone away.
 */
export function keepNewer<R extends object>(current: R[], rendered: R[], keyOf: (row: R) => string): R[] {
  const known = new Set(rendered.map(keyOf)), newest = Math.max(0, ...rendered.map((r) => Number(keyOf(r))));
  const missed = current.filter((r) => !known.has(keyOf(r)) && Number(keyOf(r)) > newest);
  return missed.length ? [...rendered, ...missed] : rendered;
}
