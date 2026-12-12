import type { UsageSum } from "@/server/learning/tables.ts";
import type { CostLine } from "./monitor.ts";

/** Adds usage lines that share a key, most expensive first. Waiting times are averaged over the calls that were not answered from the cache. */
export function sumBy(rows: UsageSum[], keyOf: (r: UsageSum) => string): CostLine[] {
  const out = new Map<string, CostLine & { timed: number; ms: number }>();
  for (const r of rows) {
    const key = keyOf(r), line = out.get(key) ?? { key, label: key.replace(/_/g, " "), calls: 0, failed: 0, cached: 0, costUsd: 0, avgMs: null, timed: 0, ms: 0 }, timed = r.avg_latency_ms === null ? 0 : Number(r.calls) - Number(r.cached);
    line.calls += Number(r.calls); line.failed += Number(r.failed); line.cached += Number(r.cached); line.costUsd += Number(r.cost_usd); line.timed += timed; line.ms += timed * Number(r.avg_latency_ms ?? 0);
    out.set(key, line);
  }
  return [...out.values()].map(({ timed, ms, ...l }) => ({ ...l, avgMs: timed ? Math.round(ms / timed) : null })).sort((a, b) => b.costUsd - a.costUsd || b.calls - a.calls);
}
