import { GOALS, PLATFORMS, type AdTraits, type AudienceTargeting, type Goal, type Platform, type ReportRequest } from "@marketone/core";
import type { SimRow } from "@marketone/connectors";
import type { BenchmarkRow, SimAdInput, SimGroupInput, SimOptions } from "../src/index.ts";

export const DAY = 86_400_000, HOUR = 3_600_000;
/** Round numbers that multiply out, only for these tests. */
export const COST = { cpm: 8, ctr: 0.011, rate: { sales: 0.03, leads: 0.07, app_installs: 0.09 } };
const row = (platform: Platform, metric: string, mid: number, o: Partial<BenchmarkRow> = {}): BenchmarkRow =>
  ({ platform, industry: "all", goal: null, country: "all", metric, low: mid * 0.7, mid, high: mid * 1.4, unit: "usd", currency: "USD", ...o });
export const ROWS: BenchmarkRow[] = PLATFORMS.flatMap((p) => [
  row(p, "cpm", COST.cpm), row(p, "ctr", COST.ctr, { unit: "fraction", currency: null }), row(p, "hook_rate", 0.3, { unit: "fraction", currency: null }), row(p, "completion_rate", 0.1, { unit: "fraction", currency: null }), row(p, "frequency", 2.2, { unit: "ratio", currency: null }),
  ...(["sales", "leads", "app_installs"] as const).map((goal) => row(p, "conversion_rate", COST.rate[goal], { goal, unit: "fraction", currency: null })),
]);

export const TARGETING: AudienceTargeting = { countries: ["US"], cities: [], ageMin: 18, ageMax: 65, genders: ["all"], languages: [], interests: [], keywords: [], communities: [], broad: true };
export const START = Date.parse("2026-09-01T13:00:00Z");
export const date = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

export const ad = (n: number | string, o: Partial<SimAdInput> = {}): SimAdInput => ({ externalId: `ad-${n}`, key: `a${n}`, appeal: 0, isVideo: false, launchedAt: START, ...o });
export const group = (o: Partial<SimGroupInput> & { id?: string } = {}): SimGroupInput => {
  const { id = "1", ...rest } = o;
  return { externalId: `group-${id}`, campaignExternalId: "campaign-1", key: `g${id}`, campaignKey: "c1", platform: "meta", goal: "sales", budget: [{ at: START, dailyBudget: 200 }], audienceSize: 4_000_000, targeting: TARGETING, ads: [ad(`${id}-1`), ad(`${id}-2`)], ...rest };
};
export const options = (o: Omit<Partial<SimOptions>, "profile"> & { profile?: Partial<SimOptions["profile"]> } = {}): SimOptions => ({
  benchmarks: ROWS, seed: 7, now: START + 40 * DAY, ...o, profile: { age: "established", industry: "retail", country: "US", currency: "USD", timezone: "America/New_York", aov: 60, ...o.profile },
});
export const ask = (o: Partial<ReportRequest> = {}): ReportRequest => ({ level: "ad", since: "2026-08-25", until: "2026-12-31", granularity: "day", goal: "sales", ...o });

export const COUNTS = ["impressions", "clicks", "linkClicks", "results", "resultsFromViews", "videoStarts", "views2s", "views3s", "views5s", "views6s", "p25", "p50", "p75", "p100", "watchSeconds", "likes", "comments", "shares", "saves", "follows", "landingPageViews", "addToCarts"] as const;
export const MONEY = ["spend", "conversionValue"] as const;
export const sum = (rows: SimRow[], key: (typeof COUNTS)[number] | "spend" | "conversionValue" | "reach"): number => rows.reduce((t, r) => t + r[key], 0);
export const groupBy = (rows: SimRow[], key: (r: SimRow) => string): Map<string, SimRow[]> => { const m = new Map<string, SimRow[]>(); for (const r of rows) { const k = key(r); const l = m.get(k); if (l) l.push(r); else m.set(k, [r]); } return m; };
export const mean = (v: number[]): number => v.reduce((a, b) => a + b, 0) / v.length;
export const goals: readonly Goal[] = GOALS;

export const traits = (o: Partial<AdTraits> = {}): AdTraits => ({ hookType: "statement", format: "image", style: "lifestyle", angle: "benefit", framework: "", hasPerson: false, hasPrice: false, hasProof: false, realProductPhoto: true, concreteOffer: false, lengthSeconds: null, wordCount: 30, ...o });
