import "server-only";
import type { InsightRuleRow, MetricFormat, Platform } from "@marketone/core";
import type { Db, Row } from "@marketone/core/db";
import type { BenchmarkRow } from "@marketone/simulator";
import { must, ok, serviceDb } from "@/server/db.ts";
import { cached } from "@/server/reference.ts";
import { convert, usdRates, type UsdRates } from "@/server/plan/fx.ts";
import { pages } from "./rpc.ts";
import { resultsDb } from "./tables.ts";

export type PlatformRow = Row<"platforms">;
export type GoalRow = Row<"goals">;
export interface CatalogEntry { key: string; label: string; meaning: string; why: string | null; format: MetricFormat; better: "higher" | "lower" | "none"; kind: "base" | "ratio" | "platform"; platform: Platform | null; defaultVisible: boolean; sort: number }
export interface ReportLimit { platform: Platform; granularity: "day" | "hour" | "total" | "breakdown"; maxDays: number | null; maxIds: number | null; calls: number; perSeconds: number }

export const platformRows = () => cached("results:platforms", async () => must(await serviceDb().from("platforms").select("*").order("launch_order")));
export const goalRows = () => cached("results:goals", async () => must(await serviceDb().from("goals").select("*").order("sort")));
export const breakdownRows = () => cached("results:breakdowns", async () => must(await serviceDb().from("platform_breakdowns").select("*").order("key")));
export const industryRows = () => cached("results:industries", async () => must(await serviceDb().from("industries").select("key, benchmark_key")));
export const insightRuleRows = () => cached("results:insight-rules", async (): Promise<InsightRuleRow[]> => must(await serviceDb().from("insight_rules").select("kind, params, enabled, label, sort").order("sort")));

/** metric_catalog: what each number is called, what it means and how it is written. */
export const metricCatalog = () => cached("results:catalog", async (): Promise<CatalogEntry[]> => {
  const rows = must(await serviceDb().from("metric_catalog").select("*").order("sort"));
  return rows.map((r) => ({
    key: r.key, label: r.label, meaning: r.meaning, why: r.why, format: r.format as MetricFormat, better: r.better as CatalogEntry["better"], kind: r.kind as CatalogEntry["kind"],
    platform: r.platform as Platform | null, defaultVisible: r.default_visible, sort: r.sort,
  }));
});

export const reportLimits = () => cached("results:report-limits", async (): Promise<ReportLimit[]> => must(await resultsDb(serviceDb()).from("report_limits").select("*")).map((r) => ({
  platform: r.platform as Platform, granularity: r.granularity as ReportLimit["granularity"], maxDays: r.max_days, maxIds: r.max_ids, calls: r.calls, perSeconds: r.per_seconds,
})));

/** Published figures, used for what is normal and as a starting belief before there is enough data. */
export const benchmarkRows = () => cached("results:benchmarks", (): Promise<BenchmarkRow[]> => pages((from, to) => serviceDb().from("benchmarks").select("platform, industry, goal, country, metric, low, mid, high, unit, currency, derived, source").order("id").range(from, to)));

const fxRows = () => cached("results:fx", () => pages((from, to) => serviceDb().from("fx_rates").select("base, quote, date, rate").order("date").order("base").order("quote").range(from, to)));

/**
 * The rate that turns one currency into another on a given day: the latest one published by then, or the earliest there is.
 * Pulling an old day again therefore gives the same money as before. Null when there is no rate at all.
 */
export async function rateOn(from: string, to: string, date: string): Promise<number | null> {
  if (from === to) return 1;
  const { known, all } = await ratesOn(date);
  return convert(1, from, to, known) ?? convert(1, from, to, all);
}
/** Every rate published by a day, and every rate there is for when none was known yet. */
export async function ratesOn(date: string): Promise<{ known: UsdRates; all: UsdRates }> {
  const rows = await fxRows();
  return { known: usdRates(rows.filter((r) => r.date <= date)), all: usdRates(rows) };
}

export async function workspaceRow(db: Db, workspaceId: string): Promise<Row<"workspaces">> {
  const row = ok(await db.from("workspaces").select("*").eq("id", workspaceId).maybeSingle());
  if (!row) throw new Error(`Workspace ${workspaceId} not found`);
  return row;
}
