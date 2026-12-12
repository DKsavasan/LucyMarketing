import { asObject } from "./value.ts";

/**
 * Reads metric_map source fields:
 *   spend                                         a field
 *   metrics.spend                                 a dot path
 *   actions[action_type=purchase].value           the array entry whose key has that value
 *   results[0].values[0].value                    an array entry by position
 *   a | b                                         the first one that is there
 *   a + b                                         a sum; parts that are missing are skipped
 *   a * b                                         a product; missing if either part is
 */
export type Expression = Path[][][];
type Segment = { key: string } | { index: number } | { where: string; is: string };
type Path = { root: string; segments: Segment[] } | { number: number };

const cache = new Map<string, Expression>();

export function parseField(source: string): Expression {
  const hit = cache.get(source);
  if (hit) return hit;
  const parsed = splitOutside(source, "+").map((sum) => splitOutside(sum, "*").map((factor) => splitOutside(factor, "|").map(parsePath)));
  cache.set(source, parsed);
  return parsed;
}

/** Splits on an operator, but not inside [brackets]. */
function splitOutside(source: string, operator: string): string[] {
  const out: string[] = [];
  let depth = 0, from = 0;
  for (let i = 0; i < source.length; i++) {
    if (source[i] === "[") depth++;
    else if (source[i] === "]") depth--;
    else if (source[i] === operator && depth === 0) { out.push(source.slice(from, i)); from = i + 1; }
  }
  return [...out, source.slice(from)].map((s) => s.trim());
}

function parsePath(source: string): Path {
  if (/^\d+(\.\d+)?$/.test(source)) return { number: Number(source) };
  const segments: Segment[] = [];
  const token = /\.?([^.[\]]+)|\[([^\]]*)\]/gy;
  let end = 0;
  for (const m of source.matchAll(token)) {
    end = m.index + m[0].length;
    if (m[1] !== undefined) segments.push({ key: m[1].trim() });
    else if (/^\d+$/.test(m[2] ?? "")) segments.push({ index: Number(m[2]) });
    else {
      const [where, ...is] = (m[2] ?? "").split("=");
      if (!where || is.length === 0) throw new Error(`Cannot read the report field "${source}"`);
      segments.push({ where: where.trim(), is: is.join("=").trim().replace(/^["']|["']$/g, "") });
    }
  }
  const first = segments[0];
  if (end !== source.length || !first || !("key" in first)) throw new Error(`Cannot read the report field "${source}"`);
  return { root: first.key, segments };
}

function lookup(path: Path, fields: unknown, zeroWhenAbsent: readonly string[]): unknown {
  if ("number" in path) return path.number;
  let value: unknown = fields;
  for (const s of path.segments) {
    if ("key" in s) value = asObject(value)[s.key];
    else if (!Array.isArray(value)) { value = undefined; break; }
    else if ("index" in s) value = value[s.index];
    else value = value.find((x) => String(asObject(x)[s.where]) === s.is);
  }
  if (value === undefined || value === null || value === "" || value === "-") return zeroWhenAbsent.includes(path.root) ? 0 : null;
  return value;
}

export const toNumber = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "" || typeof v === "object") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
/** Clears the tail left by float arithmetic, keeping more detail than any currency uses. */
export const tidy = (n: number): number => Math.round(n * 1e6) / 1e6;

/** The value of a source field. Text stays text (rankings, reasons); anything computed is a number. */
export function readField(source: string, fields: unknown, zeroWhenAbsent: readonly string[] = []): number | string | null {
  const sums = parseField(source);
  const first = (alternatives: Path[]): unknown => { for (const p of alternatives) { const v = lookup(p, fields, zeroWhenAbsent); if (v !== null) return v; } return null; };
  if (sums.length === 1 && sums[0]?.length === 1) {
    const v = first(sums[0][0] ?? []);
    if (v === null || typeof v === "object") return null;
    return toNumber(v) ?? String(v);
  }
  let total: number | null = null;
  for (const factors of sums) {
    let product: number | null = 1;
    for (const alternatives of factors) { const n = toNumber(first(alternatives)); product = n === null || product === null ? null : product * n; }
    if (product !== null) total = (total ?? 0) + product;
  }
  return total === null ? null : tidy(total);
}
