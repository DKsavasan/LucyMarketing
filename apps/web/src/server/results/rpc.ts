import "server-only";
import { ok, type Db } from "@marketone/core/db";

/** Database functions from the results migration, with their types written here until the generated types include them. */
interface Functions {
  breakdowns_query: { args: Scope & { p_platforms?: string[] | null; p_by_group?: boolean }; returns: BreakdownSum[] };
  hourly_query: { args: Scope & { p_platforms?: string[] | null }; returns: HourSum[] };
  extras_query: { args: Scope & { p_platform: string; p_dims: string[] }; returns: ExtraSum[] };
  site_results_query: { args: Omit<Scope, "p_group" | "p_ad"> & { p_platforms?: string[] | null; p_ads?: string[] | null }; returns: { platform: string; visits: number; results: number }[] };
  latest_pulls: { args: { p_workspace: string; p_source: string }; returns: LatestPull[] };
  billed_spend_query: { args: Scope & { p_dims: string[]; p_platforms?: string[] | null }; returns: { platform: string | null; campaign_id: string | null; group_id: string | null; ad_id: string | null; currency: string; spend: number }[] };
  finalise_metrics: { args: { p_workspace: string; p_platform: string; p_before: string }; returns: number };
  refresh_breakdown_rollups: { args: { p_campaign_ids: string[]; p_since: string; p_until: string }; returns: number };
  campaigns_changed_since: { args: { p_workspace: string; p_since: string }; returns: string[] };
}
interface Scope { p_workspace: string; p_source: string; p_since: string; p_until: string; p_campaigns?: string[] | null; p_group?: string | null; p_ad?: string | null }
export interface BreakdownSum { platform: string; campaign_id: string | null; group_id: string | null; breakdown: string; value: string; spend: number; impressions: number; link_clicks: number; results: number; conversion_value: number }
export interface HourSum { platform: string; date: string; hour: number; spend: number; impressions: number; link_clicks: number; results: number }
export interface ExtraSum { campaign_id: string | null; group_id: string | null; ad_id: string | null; key: string; total: number | null; weighted: number | null; impressions: number | null; latest: string | null }
export interface LatestPull { platform: string; kind: string; status: "done" | "failed"; until: string | null; started_at: string; finished_at: string; error: string | null; attribution: string | null }

type Page<T> = PromiseLike<{ data: T | null; error: { message: string; details?: string | null } | null }>;
type Builder<T> = Page<T> & { range(from: number, to: number): Page<T>; order(column: string): Builder<T> };
/** Pages only line up when the rows come in a fixed order. */
const ORDER: Partial<Record<keyof Functions, string[]>> = {
  breakdowns_query: ["breakdown", "value", "platform", "campaign_id", "group_id"], hourly_query: ["date", "hour", "platform"], extras_query: ["key", "campaign_id", "group_id", "ad_id"], billed_spend_query: ["currency", "platform", "campaign_id", "group_id", "ad_id"],
};
type Rpc = <N extends keyof Functions>(name: N, args: Functions[N]["args"]) => Builder<Functions[N]["returns"]>;

/** The API hands back at most this many rows per request (supabase/config.toml, max_rows). */
export const PAGE = 1000;

export async function resultsRpc<N extends keyof Functions>(db: Db, name: N, args: Functions[N]["args"]): Promise<Functions[N]["returns"]> {
  const call = () => (ORDER[name] ?? []).reduce((q, column) => q.order(column), (db.rpc.bind(db) as unknown as Rpc)(name, args));
  const first = ok(await call());
  if (!Array.isArray(first) || first.length < PAGE) return first as Functions[N]["returns"];
  return (await pages<unknown>((from, to) => call().range(from, to) as unknown as Page<unknown[]>, first)) as unknown as Functions[N]["returns"];
}

/** Reads every page of a list that may be longer than one request allows. The query needs a stable order. */
export async function pages<T>(query: (from: number, to: number) => Page<T[]>, first?: T[]): Promise<T[]> {
  const out: T[] = first ? [...first] : [];
  let last = first ? first.length : PAGE;
  while (last === PAGE) {
    const rows = ok(await query(out.length, out.length + PAGE - 1)) ?? [];
    out.push(...rows);
    last = rows.length;
  }
  return out;
}

const chunk = <T>(rows: readonly T[], size: number): T[][] => Array.from({ length: Math.ceil(rows.length / size) }, (_, i) => rows.slice(i * size, (i + 1) * size));
export { chunk };
