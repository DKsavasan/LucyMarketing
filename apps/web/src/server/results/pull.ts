import "server-only";
import { RetryAfterError } from "inngest";
import { addDays, dateInZone, type EntityLevel, type Goal, type MetricMapRow, type NormalisedRow, type Platform, type ReportRequest } from "@marketone/core";
import type { AdConnector, Connection, RawReport } from "@marketone/connectors";
import type { Insert } from "@marketone/core/db";
import { send } from "@/inngest/client.ts";
import { workspaceNow } from "@/server/clock.ts";
import { connectionsFor, connectorFor, metricMapFor } from "@/server/connectors.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { rateLimit } from "@/server/limits.ts";
import { earlierOf, firstOpenDay, isFinal, laterOf, limitFor, REACH_RANGES, reachWindow, windowsFor, type ReachRange } from "./ranges.ts";
import { breakdownRows, platformRows, rateOn, reportLimits, workspaceRow } from "./reference.ts";
import { chunk, resultsRpc } from "./rpc.ts";
import { pullSiteResults } from "./site.ts";
import { syncStatuses } from "./status.ts";
import { resultsDb } from "./tables.ts";
import { entitiesFor, targetsFor, type EntityRow, type Target } from "./targets.ts";
import { asJson, groupBy } from "./util.ts";

export type PullKind = "daily" | "hourly" | "breakdown" | "reach" | "status" | "backfill";
export interface PullInput { workspaceId: string; campaignId?: string | null; platform?: Platform | null; kind: PullKind; since: string; until: string }
/** One unit of work: small enough to retry on its own, and plain data so a background job can hand it on. */
export interface PullTask {
  workspaceId: string; platform: Platform; connectionId: string; kind: Exclude<PullKind, "backfill">; goal: Goal;
  campaignIds: string[]; campaignId: string | null; firstDay: string; since: string; until: string; breakdown: string | null;
}
export interface PullOutcome { pullId: string | null; rows: number; kind: PullTask["kind"]; campaignIds: string[]; since: string; until: string }

const CALLS_AT_ONCE = 4;
/** The first error stops the batch: a failed piece is retried on its own. */
async function inParallel<T, R>(items: readonly T[], limit: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => { while (next < items.length) { const i = next++; out[i] = await run(items[i]!); } }));
  return out;
}

/** Works out every report call a pull needs, in the sizes each platform accepts. */
export async function planPull(i: PullInput): Promise<PullTask[]> {
  const now = await workspaceNow(i.workspaceId);
  const [targets, limits, breakdowns] = await Promise.all([targetsFor({ ...i, now }), reportLimits(), breakdownRows()]);
  const kinds: PullTask["kind"][] = i.kind === "backfill" ? ["status", "daily", "reach", "breakdown"] : [i.kind];
  return targets.flatMap((t) => kinds.flatMap((kind) => tasksFor(t, kind)));

  function tasksFor(t: Target, kind: PullTask["kind"]): PullTask[] {
    const today = dateInZone(now, t.connection.timezone);
    const campaignId = i.campaignId ?? null;
    const base = { workspaceId: i.workspaceId, platform: t.platform, connectionId: t.connection.id, campaignId, breakdown: null };
    const until = earlierOf(i.until, today);
    if (kind === "status" || kind === "reach") {
      const first = t.campaigns.map((c) => c.firstDay).reduce(earlierOf);
      return [{ ...base, kind, goal: t.campaigns[0]!.goal, campaignIds: t.campaigns.map((c) => c.row.id), firstDay: first, since: first, until: today }];
    }
    // Results are counted differently per goal, so each goal is its own report
    return [...groupBy(t.campaigns, (c) => c.goal)].flatMap(([goal, campaigns]): PullTask[] => {
      const active = campaigns.filter((c) => c.firstDay <= until && (!c.lastDay || addDays(c.lastDay, 1) >= i.since));
      if (active.length === 0) return [];
      const first = active.map((c) => c.firstDay).reduce(earlierOf);
      const last = active.every((c) => c.lastDay) ? earlierOf(until, addDays(active.map((c) => c.lastDay!).reduce(laterOf), 1)) : until;
      const of = { ...base, kind, goal, campaignIds: active.map((c) => c.row.id), firstDay: first };
      const since = laterOf(i.since, first);
      if (kind === "breakdown") {
        const maxDays = limitFor(limits, t.platform, "breakdown")?.maxDays ?? null;
        const pieces = windowsFor(since, last, maxDays);
        // Filling in history only needs the latest stretch: older slices say little and weigh a lot
        return breakdowns.filter((b) => b.platform === t.platform && b.key !== "hour").flatMap((b) => (i.kind === "backfill" ? pieces.slice(0, 1) : pieces).map((w) => ({ ...of, ...w, breakdown: b.key })));
      }
      return windowsFor(since, last, limitFor(limits, t.platform, kind === "hourly" ? "hour" : "day")?.maxDays ?? null).map((w) => ({ ...of, ...w }));
    });
  }
}

/** Runs one task: logs the call, keeps the answer as it came, and saves the normalised rows. Safe to run again. */
export async function runPull(task: PullTask): Promise<PullOutcome> {
  const db = serviceDb();
  const connection = (await connectionsFor(task.workspaceId)).find((c) => c.id === task.connectionId);
  const outcome = { kind: task.kind, campaignIds: task.campaignIds, since: task.since, until: task.until };
  if (!connection) return { ...outcome, pullId: null, rows: 0 };
  const { workspaceId: _w, connectionId: _c, ...request } = task;
  const log = must(await db.from("metric_pulls").insert({
    workspace_id: task.workspaceId, connection_id: connection.id, campaign_id: task.campaignId, platform: task.platform, kind: task.kind,
    request: asJson(request), since: task.since, until: task.until, source: connection.mode,
  }).select("id").single());
  const finish = async (patch: { status: "done" | "failed"; rows?: number; error?: string }) => void ok(await db.from("metric_pulls").update({ ...patch, finished_at: new Date().toISOString() }).eq("id", log.id));
  try {
    const connector = await connectorFor(task.workspaceId, task.platform);
    const rows = task.kind === "status" ? await syncStatuses({ task, connection, connector }) : await pullReports({ task, connection, connector, pullId: log.id });
    await finish({ status: "done", rows });
    return { ...outcome, pullId: log.id, rows };
  } catch (e) {
    await finish({ status: "failed", error: (e instanceof Error ? e.message : String(e)).slice(0, 500) });
    throw e;
  }
}

interface Job { task: PullTask; connection: Connection; connector: AdConnector; pullId: string }

async function pullReports(job: Job): Promise<number> {
  const { task, connection, connector } = job;
  const granularity = task.kind === "hourly" ? "hour" : task.kind === "reach" ? "total" : "day";
  const levels: EntityLevel[] = task.kind === "reach" ? ["campaign", "group", "ad"] : ["ad"];
  const [entities, limits, map, workspace, platforms, now] = await Promise.all([
    entitiesFor({ connectionId: connection.id, campaignIds: task.campaignIds, levels }), reportLimits(), metricMapFor(task.platform), workspaceRow(serviceDb(), task.workspaceId), platformRows(), workspaceNow(task.workspaceId),
  ]);
  if (entities.length === 0) return 0;
  const limit = limitFor(limits, task.platform, task.kind === "breakdown" ? "breakdown" : granularity);
  const platform = platforms.find((p) => p.key === task.platform);
  const ctx: SaveContext = {
    job, map, now, workspaceCurrency: workspace.currency, correctionWindowDays: platform?.correction_window_days ?? 0, entities: new Map(entities.map((e) => [e.external_id, e])),
  };

  const today = dateInZone(now, connection.timezone);
  // Several reach ranges cover the same days while a campaign is young, so each period is only asked for once
  const periods = new Map<string, { since: string; until: string; ranges: ReachRange[] }>();
  if (task.kind === "reach") for (const range of REACH_RANGES) {
    const w = reachWindow(range, today, task.firstDay);
    const since = laterOf(w.since, task.firstDay);
    if (since > w.until) continue;
    const key = `${since}|${w.until}`;
    periods.set(key, { since, until: w.until, ranges: [...(periods.get(key)?.ranges ?? []), range] });
  } else periods.set("all", { since: task.since, until: task.until, ranges: [] });

  const calls = levels.flatMap((level) => chunk(entities.filter((e) => e.level === level), limit?.maxIds ?? 1000).flatMap((part) => [...periods.values()].map((p) => ({ ...p, level, ids: part.map((e) => e.external_id) }))));
  const saved = await inParallel(calls, CALLS_AT_ONCE, async (call) => {
    if (connection.mode === "live" && limit) {
      const turn = await rateLimit(`report:${task.platform}:${connection.accountId}`, limit.calls, limit.perSeconds);
      if (!turn.allowed) throw new RetryAfterError(`${platform?.name ?? task.platform} is limiting report calls`, turn.retryAfter * 1000);
    }
    const req: ReportRequest = { level: call.level, externalIds: call.ids, since: call.since, until: call.until, granularity, breakdown: task.breakdown, goal: task.goal };
    const raw = await connector.report(connection, req);
    return save(ctx, raw, call.ranges);
  });
  return saved.reduce((a, b) => a + b, 0);
}

interface SaveContext { job: Job; map: MetricMapRow[]; now: Date; workspaceCurrency: string; correctionWindowDays: number; entities: Map<string, EntityRow> }

/** Stores the answer untouched first, then the normalised rows. Every write replaces the row it describes, so a day pulled twice counts once. */
async function save(ctx: SaveContext, raw: RawReport[], ranges: ReachRange[]): Promise<number> {
  const { task, connection, connector, pullId } = ctx.job;
  const db = serviceDb(), source = connection.mode, workspace_id = task.workspaceId;
  if (raw.length) ok(await db.from("metrics_raw").insert(raw.map((r) => ({ workspace_id, pull_id: pullId, platform: task.platform, api_version: r.apiVersion, response: asJson(r.response), source }))));
  const parts = raw.map((r) => connector.normalise(r, ctx.map, task.goal));
  const updated_at = new Date().toISOString();
  const of = (externalId: string) => ctx.entities.get(externalId);

  if (task.kind === "reach") {
    const rows = parts.flatMap((p) => p.reach).flatMap((r) => {
      const e = of(r.externalId);
      return e ? ranges.map((range_key) => ({ entity_id: e.id, range_key, ...reachWindow(range_key, dateInZone(ctx.now, connection.timezone), task.firstDay), workspace_id, platform: task.platform, campaign_id: e.campaign_id, reach: Math.round(r.reach), impressions: Math.round(r.impressions), source, updated_at })) : [];
    });
    for (const part of chunk(unique(rows, (r) => `${r.entity_id}|${r.range_key}`), 1000)) ok(await db.from("metric_reach").upsert(part, { onConflict: "entity_id,range_key" }));
    return rows.length;
  }

  const normalised = parts.flatMap((p) => (task.kind === "breakdown" ? p.breakdowns : p.rows));
  const rates = new Map<string, number>();
  for (const key of new Set(normalised.map((r) => `${r.currency}|${r.date}`))) {
    const [currency, date] = key.split("|") as [string, string];
    const rate = await rateOn(currency, ctx.workspaceCurrency, date);
    if (rate === null) throw new Error(`No exchange rate from ${currency} to ${ctx.workspaceCurrency}`);
    rates.set(key, rate);
  }
  const rateOf = (r: NormalisedRow) => rates.get(`${r.currency}|${r.date}`)!;
  const where = (e: EntityRow) => ({ workspace_id, entity_id: e.id, platform: task.platform, campaign_id: e.campaign_id, group_id: e.group_id, ad_id: e.ad_id });

  if (task.kind === "breakdown") {
    const rows = parts.flatMap((p) => p.breakdowns).flatMap((r): Insert<"metric_breakdowns_daily">[] => {
      const e = of(r.externalId), m = r.metrics;
      return e ? [{
        ...where(e), date: r.date, breakdown: r.breakdown, value: r.value, spend_ws: money(m.spend, rateOf(r)) ?? 0, impressions: whole(m.impressions) ?? 0, link_clicks: whole(m.link_clicks),
        results: m.results ?? null, conversion_value_ws: money(m.conversion_value, rateOf(r)), source, updated_at,
      }] : [];
    });
    for (const part of chunk(unique(rows, (r) => `${r.entity_id}|${r.date}|${r.breakdown}|${r.value}`), 1000)) ok(await db.from("metric_breakdowns_daily").upsert(part, { onConflict: "entity_id,date,breakdown,value" }));
    return rows.length;
  }

  if (task.kind === "hourly") {
    const rows = normalised.flatMap((r): Insert<"metrics_hourly">[] => {
      const e = of(r.externalId), m = r.metrics;
      return e && r.hour !== null && r.hour !== undefined ? [{ ...where(e), date: r.date, hour: r.hour, spend_ws: money(m.spend, rateOf(r)) ?? 0, impressions: whole(m.impressions) ?? 0, link_clicks: whole(m.link_clicks), results: m.results ?? null, source, updated_at }] : [];
    });
    for (const part of chunk(unique(rows, (r) => `${r.entity_id}|${r.date}|${r.hour}`), 1000)) ok(await db.from("metrics_hourly").upsert(part, { onConflict: "entity_id,date,hour" }));
    return rows.length;
  }

  const rows = normalised.flatMap((r): Insert<"metrics_daily">[] => {
    const e = of(r.externalId), m = r.metrics, rate = rateOf(r);
    return e ? [{
      ...where(e), connection_id: connection.id, level: r.level, date: r.date, attribution: r.attribution, currency: r.currency, fx_rate: rate,
      spend: m.spend ?? 0, spend_ws: money(m.spend, rate) ?? 0, impressions: whole(m.impressions) ?? 0, reach: whole(m.reach), clicks: whole(m.clicks), link_clicks: whole(m.link_clicks), results: m.results ?? null,
      conversion_value: m.conversion_value ?? null, conversion_value_ws: money(m.conversion_value, rate),
      video_starts: whole(m.video_starts), video_views_short: whole(m.video_views_short), video_views_long: whole(m.video_views_long), video_p25: whole(m.video_p25), video_p50: whole(m.video_p50), video_p75: whole(m.video_p75), video_p100: whole(m.video_p100),
      watch_seconds: m.watch_seconds ?? null, engagement: whole(m.engagement), extras: asJson(r.extras), is_final: isFinal(r.date, ctx.now, connection.timezone, ctx.correctionWindowDays), source, updated_at,
    }] : [];
  });
  const fresh = unique(rows, (r) => `${r.entity_id}|${r.date}|${r.attribution}`);
  for (const part of chunk(fresh, 1000)) ok(await db.from("metrics_daily").upsert(part, { onConflict: "entity_id,date,attribution" }));
  // A day counted under a different attribution setting before would otherwise be added on top of this one
  for (const [attribution, group] of groupBy(fresh, (r) => r.attribution)) {
    const dates = group.map((r) => r.date);
    for (const ids of chunk([...new Set(group.map((r) => r.entity_id))], 100))
      ok(await db.from("metrics_daily").delete().in("entity_id", ids).gte("date", dates.reduce(earlierOf)).lte("date", dates.reduce(laterOf)).neq("attribution", attribution));
  }
  return rows.length;
}

const whole = (v: number | null | undefined): number | null => (v === null || v === undefined ? null : Math.round(v));
const money = (v: number | null | undefined, rate: number): number | null => (v === null || v === undefined ? null : Math.round(v * rate * 1e6) / 1e6);
/** One statement may not touch the same row twice; the last answer wins. */
function unique<T>(rows: T[], key: (row: T) => string): T[] {
  return [...new Map(rows.map((r) => [key(r), r])).values()];
}

/** Rebuilds the dashboard totals for what was pulled and tells the rest of the app. Run once after the tasks of a pull. */
export async function afterPull(workspaceId: string, outcomes: PullOutcome[]): Promise<{ campaignIds: string[]; since: string; until: string } | null> {
  const slices = outcomes.filter((o) => o.kind === "breakdown" && o.rows > 0);
  if (slices.length) await resultsRpc(serviceDb(), "refresh_breakdown_rollups", { p_campaign_ids: [...new Set(slices.flatMap((o) => o.campaignIds))].sort(), p_since: slices.map((o) => o.since).reduce(earlierOf), p_until: slices.map((o) => o.until).reduce(laterOf) });
  const daily = outcomes.filter((o) => o.kind === "daily" && o.rows > 0);
  const campaignIds = [...new Set(daily.flatMap((o) => o.campaignIds))].sort();
  const range = daily.length ? { since: daily.map((o) => o.since).reduce(earlierOf), until: daily.map((o) => o.until).reduce(laterOf) } : null;
  if (range) {
    ok(await serviceDb().rpc("refresh_rollups", { p_campaign_ids: campaignIds, p_since: range.since, p_until: range.until }));
    await pullSiteResults({ workspaceId, campaignIds, ...range });
  }
  // Open dashboards listen for this and read the totals again
  const shown = outcomes.flatMap((o) => (o.rows > 0 && o.pullId ? [o.pullId] : []));
  for (const ids of chunk(shown, 100)) ok(await resultsDb(serviceDb()).from("metric_pulls").update({ shown_at: new Date().toISOString() }).in("id", ids));
  return range && { campaignIds, ...range };
}

/** The whole write path for results in one call: report, raw answer, normalised rows, dashboard totals, then "metrics/updated". */
export async function pullMetrics(i: PullInput): Promise<{ rows: number }> {
  const tasks = await planPull(i);
  const outcomes = (await Promise.all([...groupBy(tasks, (t) => t.platform).values()].map((own) => inParallel(own, 2, runPull)))).flat();
  const updated = await afterPull(i.workspaceId, outcomes);
  if (updated) await send("metrics/updated", { workspaceId: i.workspaceId, ...updated });
  return { rows: outcomes.reduce((n, o) => n + o.rows, 0) };
}

/** Marks every day past each platform's correction window as final, including days that were never pulled again after it closed. */
export async function finaliseDays(workspaceId: string): Promise<number> {
  const [now, connections, platforms] = await Promise.all([workspaceNow(workspaceId), connectionsFor(workspaceId), platformRows()]);
  let rows = 0;
  for (const c of connections) {
    const window = platforms.find((p) => p.key === c.platform)?.correction_window_days;
    if (window !== undefined) rows += await resultsRpc(serviceDb(), "finalise_metrics", { p_workspace: workspaceId, p_platform: c.platform, p_before: firstOpenDay(now, c.timezone, window) });
  }
  return rows;
}
