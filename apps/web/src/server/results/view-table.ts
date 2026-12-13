import type { Platform } from "@marketone/core";
import type { ResultsState, ResultsTable, StatusFilter } from "@/lib/results-params.ts";
import type { CatalogEntry, GoalRow } from "./reference.ts";
import type { Column, TableRow, TableView } from "./types.ts";

/** More rows than anyone reads. The CSV export has all of them. */
export const MAX_ROWS = 200;
const LABEL_ORDER = ["Winner", "Best", "Fine", null, "Learning", "Tiring", "Weak", "Rejected"];
const FROM_LABEL: Partial<Record<StatusFilter, string>> = { winner: "Winner", learning: "Learning", tiring: "Tiring", weak: "Weak", rejected: "Rejected" };

/** Catalogue entries as columns. Results and cost per result carry the goal's own words: "Sign-ups", "Cost per sign-up". */
export function columnsFor(catalogue: CatalogEntry[], goal: GoalRow, platform: Platform | null): Column[] {
  const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  // A platform's own cost per result and return on spend come as one figure a day and only on days with results, so no average of them is right.
  // The app's own columns divide the real totals and stay
  const addsUp = (c: CatalogEntry) => c.format !== "money" && c.format !== "ratio";
  return catalogue.filter((c) => c.kind !== "platform" || (c.platform === platform && addsUp(c))).map((c) => ({
    key: c.key, meaning: c.meaning, format: c.format, better: c.better, platform: c.platform, label: c.key === "results" ? upper(goal.result_plural) : c.key === "cost_per_result" ? upper(goal.cost_label) : c.label,
  }));
}
export function shownColumns(catalogue: CatalogEntry[], columns: Column[], cols: string[] | null, totals: (key: string) => unknown): Column[] {
  const picked = cols?.filter((k) => columns.some((c) => c.key === k)) ?? [];
  if (picked.length) return picked.map((k) => columns.find((c) => c.key === k)!);
  const usual = new Set(catalogue.filter((c) => c.defaultVisible).map((c) => c.key));
  // A column nobody has numbers for, such as return on spend without order values, only takes up room
  return columns.filter((c) => usual.has(c.key) && totals(c.key) !== null && totals(c.key) !== undefined);
}

const matches = (row: TableRow, status: StatusFilter) => (FROM_LABEL[status] ? row.label?.label === FROM_LABEL[status] : false) || row.status === status;

export function tableView(i: { state: ResultsState; kind: ResultsTable; kinds: ResultsTable[]; rows: TableRow[]; total: TableRow["numbers"]; columns: Column[]; limit?: number }): TableView {
  const q = i.state.q?.trim().toLowerCase() || null, limit = i.limit ?? MAX_ROWS;
  const rows = i.rows.filter((r) => (!i.state.status || matches(r, i.state.status)) && (!q || r.name.toLowerCase().includes(q) || (r.context ?? "").toLowerCase().includes(q)));
  const sorted = [...rows].sort(i.state.sort ? bySort(i.state.sort) : leaderboard);
  return { kind: i.kind, kinds: i.kinds, rows: sorted.slice(0, limit), total: i.total, hidden: Math.max(0, sorted.length - limit), sort: i.state.sort ?? "label", columns: i.columns };
}

const place = (r: TableRow) => { const n = LABEL_ORDER.indexOf(r.label?.label ?? null); return n < 0 ? LABEL_ORDER.length : n; };
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
/** Winners first, then the cheapest results. Rows without a result yet come last, the ones that spent most on top. */
export function leaderboard(a: TableRow, b: TableRow): number {
  return place(a) - place(b) || (num(a.numbers.cost_per_result) ?? Infinity) - (num(b.numbers.cost_per_result) ?? Infinity) || (num(b.numbers.spend) ?? 0) - (num(a.numbers.spend) ?? 0) || a.name.localeCompare(b.name);
}
function bySort(sort: string) {
  const down = sort.startsWith("-"), key = down ? sort.slice(1) : sort, flip = down ? -1 : 1;
  return (a: TableRow, b: TableRow): number => {
    if (key === "name") return flip * a.name.localeCompare(b.name);
    if (key === "status") return flip * (place(a) - place(b)) || a.name.localeCompare(b.name);
    const x = a.numbers[key], y = b.numbers[key];
    // Empty cells stay at the bottom either way
    if (x === null || x === undefined) return y === null || y === undefined ? a.name.localeCompare(b.name) : 1;
    if (y === null || y === undefined) return -1;
    return flip * (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) || a.name.localeCompare(b.name);
  };
}
