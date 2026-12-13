import type { ActionPayload, AdFormat, DateRange, Funnel, Goal, InsightKind, Labelled, PlainStatus, Platform, PlatformLabel, SuccessTarget, Verdict } from "@marketone/core";
import type { Crumb, ResultsLevel, ResultsMetric, ResultsState, ResultsTable } from "@/lib/results-params.ts";
import type { AdCard } from "@/server/generation/views.ts";
import type { CatalogEntry } from "./reference.ts";

/** Numbers by metric key, in the workspace currency. Null means unknown or not counted, never zero. One-platform views also hold that platform's own keys. */
export type Numbers = { [K in ResultsMetric]?: number | null } & { [key: string]: number | string | null | undefined };
/** Spend as the ad account is billed, only when that is another currency. */
export interface Billed { currency: string; spend: number }

export interface ActionCard {
  insightId: string; actionId: string | null; kind: InsightKind; severity: "good" | "info" | "warn" | "urgent";
  what: string; why: string; actionLabel: string | null; evidence: { label: string; value: string }[]; moneyAtStake: number | null;
  /** "open" cards lead to `href`; the rest are applied in place. */
  does: "apply" | "open" | "nothing"; href: string | null; movesMoney: boolean; payload: ActionPayload | null;
  status: "proposed" | "applying" | "failed"; error: string | null;
  platform: Platform | null; campaignId: string | null; campaignName: string | null; groupId: string | null; adId: string | null; createdAt: string;
}
export interface Change {
  actionId: string; label: string; type: ActionPayload["type"] | null; /** The name of the ad it changed, if it changed one. */ about: string | null; reason: string | null; by: "user" | "autopilot"; status: "applied" | "undone"; appliedAt: string | null; undoneAt: string | null;
  canUndo: boolean; href: string | null; campaignId: string | null; campaignName: string | null; highlighted: boolean;
}
export interface PlatformRow {
  platform: Platform; name: string; color: string; href: string; numbers: Numbers; previous: Numbers | null; billed: Billed | null; label: Labelled<PlatformLabel>; status: PlainStatus | null;
  /** The last 7 days, ending today. A day without a result has a null cost. */
  trend: { date: string; results: number; spend: number; costPerResult: number | null }[];
  siteResults: number | null;
}
export interface TableRow {
  id: string; name: string; href: string; thumbnail: string | null; format: AdFormat | null; context: string | null;
  label: { label: string; why: string } | null; status: PlainStatus | string | null; statusWord: string; platformWord: string | null; reason: string | null; platforms: Platform[];
  judgeScore: number | null; numbers: Numbers; previous: Numbers | null; billed: Billed | null; isFinal: boolean;
}
export interface TableView { kind: ResultsTable; kinds: ResultsTable[]; rows: TableRow[]; total: Numbers; hidden: number; sort: string; columns: Column[] }
export interface Column { key: string; label: string; meaning: string; format: CatalogEntry["format"]; better: CatalogEntry["better"]; platform: Platform | null }
export interface TrendPoint { date: string; hour: number | null; numbers: Numbers; previous: Numbers | null; isFinal: boolean }
export interface TrendView { grain: "day" | "hour"; canHour: boolean; metric: ResultsMetric; metrics: ResultsMetric[]; points: TrendPoint[]; firstOpenDay: string | null }
export interface SliceView {
  breakdown: string; label: string; /** Who reports it. Several platforms can have their own idea of, say, an interest. */ platforms: Platform[]; note: string | null; rows: { value: string; label: string; numbers: Numbers; share: number; standsOut: "cheaper" | "dearer" | null }[];
  /** The one thing worth saying about it. Null in views that list every breakdown. */
  finding: string | null;
}
export interface Freshness { platform: Platform; name: string; updatedAt: string | null; minutesAgo: number | null; canStillChange: boolean; attribution: string | null; problem: string | null; text: string }
export interface SiteCheck { visits: number; results: number; platformResults: number; rows: { platform: Platform; name: string; visits: number; results: number; platformResults: number }[]; sentence: string }
export interface AdResultView {
  card: AdCard; recipeHref: string; groupName: string;
  statuses: { platform: Platform; name: string; status: PlainStatus; statusWord: string; platformWord: string | null; reason: string | null }[];
  label: { label: string; why: string } | null;
  judge: { score: number; rank: number | null } | null;
  /** Place among the ads of the same audience by real cost per result. Null until it has results. */
  real: { costPerResult: number | null; rank: number | null; of: number };
}
export interface Filters { goals: { key: Goal; label: string }[]; campaigns: { id: string; name: string; status: string; isExample: boolean }[]; groups: { id: string; name: string }[]; formats: AdFormat[]; platforms: { key: Platform; name: string }[] }

export interface ResultsView {
  state: ResultsState; level: ResultsLevel; source: "demo" | "live"; now: string; timeZone: string; currency: string;
  range: DateRange; previousRange: DateRange | null; crumbs: Crumb[]; title: string;
  /** Why there is nothing to show, if so. "not_found": the link points at something that is gone. */
  empty: "no_campaigns" | "no_numbers" | "not_found" | null;
  /** The first day, while it is still to come for everything in view. */
  startsOn: string | null;
  goal: { key: Goal; label: string; singular: string; plural: string; costLabel: string };
  /** The line to beat, in the workspace currency (or times, for return on spend), and how much has to be spent before anything is judged. */
  target: { metric: SuccessTarget["metric"]; value: number } | null; judgeAfter: number | null;
  /** Everything in view is made up, so every part that shows it says so. */ examples: boolean; /** Nothing in view can be changed any more. */ ended: boolean; /** Nothing in view runs, but some of it can be started again. */ paused: boolean;
  verdict: Verdict; totals: Numbers; previousTotals: Numbers | null; billed: Billed | null;
  actions: ActionCard[]; moreActions: ActionCard[]; /** The ads those suggestions are about, as pictures by ad id. */ pictures: Record<string, string>; changes: Change[]; autopilot: { enabled: boolean; maxDailyMovePerPlatform: number };
  platforms: PlatformRow[]; table: TableView; trend: TrendView; funnel: Funnel | null; slices: SliceView[];
  /** Only in a one-platform view. */
  extras: { column: Column; value: number | string | null }[] | null;
  freshness: Freshness[]; siteCheck: SiteCheck | null; ad: AdResultView | null; filters: Filters;
  /** Every column the picker can offer in this view. */
  catalogue: Column[];
}
