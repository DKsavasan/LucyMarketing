import { createLoader, createParser, createSerializer, parseAsArrayOf, parseAsBoolean, parseAsString, parseAsStringLiteral, type inferParserType } from "nuqs/server";
import { AdFormat, GOALS, METRIC_KEYS, PLATFORMS, RANGE_PRESETS, RATIO_KEYS } from "@marketone/core";

/** The whole results view lives in the address, so a link always opens the same numbers. Safe to import in the browser. */
export const TABLES = ["campaigns", "groups", "ads", "platforms"] as const;
export type ResultsTable = (typeof TABLES)[number];
export const GRAINS = ["day", "hour"] as const;
/** What the leaderboard status filter offers: the app's own labels, then the platform states worth finding. */
export const STATUS_FILTERS = ["winner", "learning", "tiring", "weak", "rejected", "live", "paused", "in_review", "ended"] as const;
export type StatusFilter = (typeof STATUS_FILTERS)[number];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const parseAsUuid = createParser<string>({ parse: (v) => (UUID.test(v) ? v.toLowerCase() : null), serialize: (v) => v });
const parseAsDay = createParser<string>({
  parse: (v) => (DATE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v) ? v : null), serialize: (v) => v,
});
const METRICS = [...METRIC_KEYS, ...RATIO_KEYS] as const;
export type ResultsMetric = (typeof METRICS)[number];
/** Sort key: "name", "status", or a metric_catalog key; a leading minus means largest first. */
const SORT = /^-?(name|status|[a-z0-9_]{1,60})$/;
const parseAsSort = createParser<string>({ parse: (v) => (SORT.test(v) ? v : null), serialize: (v) => v });
const COLUMN = /^[a-z0-9_]{1,60}$/;
const parseAsColumn = createParser<string>({ parse: (v) => (COLUMN.test(v) ? v : null), serialize: (v) => v });

export const resultsParsers = {
  /** Scope: one platform, or null for all of them. */
  platform: parseAsStringLiteral(PLATFORMS),
  /** Level: workspace, then campaign, group, ad. */
  campaign: parseAsUuid, group: parseAsUuid, ad: parseAsUuid,
  range: parseAsStringLiteral(RANGE_PRESETS).withDefault("last_30"),
  from: parseAsDay, to: parseAsDay,
  compare: parseAsBoolean.withDefault(false),
  grain: parseAsStringLiteral(GRAINS),
  /** Which table is open under the chart. Null lets the level decide. */
  table: parseAsStringLiteral(TABLES),
  /** Which line the trend chart draws. */
  metric: parseAsStringLiteral(METRICS).withDefault("results"),
  goal: parseAsStringLiteral(GOALS), format: parseAsStringLiteral(AdFormat.options), status: parseAsStringLiteral(STATUS_FILTERS),
  sort: parseAsSort, cols: parseAsArrayOf(parseAsColumn),
  /** Closed by default: the drawer with every raw metric. */
  all: parseAsBoolean.withDefault(false),
  /** Set by the link in an Autopilot notice, so the change it describes opens ready to undo. */
  change: parseAsUuid, q: parseAsString,
};
export type ResultsState = inferParserType<typeof resultsParsers>;

const load = createLoader(resultsParsers);
const serialize = createSerializer(resultsParsers);

export type ResultsLevel = "workspace" | "campaign" | "group" | "ad";
export function levelOf(s: Pick<ResultsState, "campaign" | "group" | "ad">): ResultsLevel {
  return s.ad ? "ad" : s.group ? "group" : s.campaign ? "campaign" : "workspace";
}
export function defaultTable(level: ResultsLevel): ResultsTable {
  return level === "workspace" ? "campaigns" : level === "campaign" ? "groups" : level === "group" ? "ads" : "platforms";
}

/** Reads any mix of search params into a valid state. Anything malformed falls back to its default. */
export function parseResults(input: URL | URLSearchParams | Record<string, string | string[] | undefined>): ResultsState {
  const s = load(input);
  if (s.range === "custom") {
    if (!s.from || !s.to) return { ...s, range: "last_30", from: null, to: null };
    if (s.from > s.to) return { ...s, from: s.to, to: s.from };
    return s;
  }
  return { ...s, from: null, to: null };
}

/** The address for a view. Pass a patch to change part of the current one. */
export function resultsHref(state: Partial<ResultsState>, patch: Partial<ResultsState> = {}, base = "/results"): string {
  return serialize(base, { ...state, ...patch });
}

export type Crumb = { level: ResultsLevel; id: string | null; name: string; href: string };
/** Moving down or up a level drops whatever no longer applies. */
export function zoomTo(state: ResultsState, to: { campaign?: string | null; group?: string | null; ad?: string | null }): ResultsState {
  return { ...state, campaign: to.campaign ?? null, group: to.group ?? null, ad: to.ad ?? null, table: null, sort: null, status: null, change: null };
}
