import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { AspectRatio, Goal, MetricMapRow, Platform, ReportRequest } from "@marketone/core";
import { ASPECT_PIXELS } from "@marketone/core";
import type { AdConnector, Connection, ConnectorOptions, DemoBackend, GoalMapping, LaunchAd, LaunchSpec, MediaFile, PlannedRequest, SimRow, StepResult } from "../src/index.ts";
import { createConnector, refsIn } from "../src/index.ts";

const seedFile = (name: string): string | null => {
  const path = fileURLToPath(new URL(`../../../supabase/seeds/${name}`, import.meta.url));
  return existsSync(path) ? readFileSync(path, "utf8") : null;
};

interface GoalRow { goal: Goal; platform: Platform; objective: string; optimization: string; billing_event: string | null; result_event: string | null; needs_pixel?: boolean; needs_app?: boolean; params?: Record<string, unknown> }
/** The goal_platforms rows as seeded, so the bodies under test are the ones the app will build. */
const goalRows = ((): GoalRow[] => {
  const sql = seedFile("10_platforms.sql") ?? "";
  const from = sql.indexOf("jsonb_to_recordset($j$", sql.indexOf("insert into public.goal_platforms"));
  return JSON.parse(sql.slice(sql.indexOf("[", from), sql.indexOf("$j$)", from))) as GoalRow[];
})();
export function seededMapping(goal: Goal, platform: Platform): GoalMapping {
  const r = goalRows.find((x) => x.goal === goal && x.platform === platform);
  if (!r) throw new Error(`No goal_platforms row for ${goal} on ${platform}`);
  return { objective: r.objective, optimization: r.optimization, billingEvent: r.billing_event, resultEvent: r.result_event, needsPixel: r.needs_pixel ?? false, needsApp: r.needs_app ?? false, params: r.params ?? {} };
}

export const NOW = new Date("2026-12-20T09:30:00Z");
export const silent = { sleep: async () => undefined, latency: null } satisfies ConnectorOptions;

export function backend(over: Partial<DemoBackend> = {}): DemoBackend {
  return { now: async () => NOW, status: async () => [], performance: async () => [], ...over };
}

export async function connection(platform: Platform, over: Partial<Connection> = {}): Promise<Connection> {
  const { token: _, tokenExpiresAt: __, ...draft } = await createConnector(platform, "demo", { backend: backend(), ...silent }).connect({ workspaceName: "Harbor", brandName: "Harbor Candles", currency: "USD", timezone: "America/New_York", seed: 7 });
  return { id: "00000000-0000-4000-8000-0000000000c1", workspaceId: "00000000-0000-4000-8000-0000000000f1", ...draft, connectionExpiresAt: null, ...over };
}

export function media(kind: MediaFile["kind"], aspect: AspectRatio, over: Partial<MediaFile> = {}): MediaFile {
  const shape = aspect.replace(":", "x"), video = kind === "video";
  return {
    assetId: `asset-${kind}-${shape}`, kind, aspect, url: `https://media.example.com/${kind}-${shape}.${video ? "mp4" : "jpg"}`, ...ASPECT_PIXELS[aspect],
    durationSeconds: video ? 12 : null, mime: video ? "video/mp4" : "image/jpeg", bytes: 900_000, ...over,
  };
}
const words = { headline: "Candles that burn for 60 hours", body: "Poured by hand from soy wax. Free delivery over $40 this week.", button: "Shop now" };
export function ad(adId: string, over: Partial<LaunchAd> = {}): LaunchAd {
  return {
    adId, name: "Slow burn, 60 hours", format: "image", copy: { platforms: { meta: words, tiktok: words, snapchat: words, reddit: words, x: words }, overlay: { headline: "60 hours" } },
    media: [media("image", "4:5"), media("image", "9:16"), media("image", "1:1")], link: "https://shop.harborcandles.com/soy?ref=home", aiGenerated: true, ...over,
  };
}
export const videoAd = (adId: string, over: Partial<LaunchAd> = {}): LaunchAd => ad(adId, { name: "Pouring a candle", format: "video", media: [media("video", "9:16"), media("poster", "9:16")], ...over });

export async function launch(platform: Platform, goal: Goal, over: Partial<LaunchSpec> = {}): Promise<LaunchSpec> {
  return {
    campaignId: "00000000-0000-4000-8000-00000000ca01", runId: "00000000-0000-4000-8000-00000000ab01", platform, name: "Winter candles", goal, mapping: seededMapping(goal, platform), connection: await connection(platform),
    brandName: "Harbor Candles", startsAt: "2026-12-14T14:00:00.000Z", endsAt: "2027-01-13T14:00:00.000Z", specialCategories: [], specialCategoryLimits: {}, advanced: {}, advertiserLegalName: "Harbor Candles LLC",
    appIds: goal === "app_installs" ? { ios: "1234567890", android: null } : { ios: null, android: null },
    groups: [{
      groupId: "g-1", name: "Home scent lovers", dailyBudget: 25.5,
      targeting: { countries: ["US"], cities: [], ageMin: 25, ageMax: 54, genders: ["female"], languages: [], interests: ["Candles", "Home decor"], keywords: [], communities: [], broad: false },
      ads: [ad("ad-1"), videoAd("ad-2")],
    }],
    ...over,
  };
}

/** Sends every planned step the way the publish job does, filling refs from earlier answers. */
export async function publish(connector: AdConnector, spec: LaunchSpec): Promise<{ steps: PlannedRequest[]; results: Map<string, StepResult>; refs: Record<string, string> }> {
  const steps = connector.buildRequests(spec);
  const refs: Record<string, string> = {};
  const results = new Map<string, StepResult>();
  for (const step of steps) {
    for (const key of [...step.dependsOn, ...refsIn(step)]) if (!results.get(key)?.ok) throw new Error(`${step.key} runs before ${key}`);
    const result = await connector.create(step, refs, spec);
    results.set(step.key, result);
    if (result.externalId) refs[step.key] = result.externalId;
  }
  return { steps, results, refs };
}

export function simRow(over: Partial<SimRow> = {}): SimRow {
  return {
    externalId: "1", level: "ad", date: "2026-12-18", hour: null, breakdownValue: null, spend: 24.87, impressions: 3120, reach: 2650, clicks: 61, linkClicks: 44, results: 5, resultsFromViews: 1, conversionValue: 212.5,
    videoStarts: 2400, views2s: 1300, views3s: 1010, views5s: 700, views6s: 610, p25: 900, p50: 520, p75: 310, p100: 190, watchSeconds: 9120,
    likes: 20, comments: 3, shares: 4, saves: 6, follows: 2, landingPageViews: 36, addToCarts: 11, isVideo: true, ...over,
  };
}
export const request = (over: Partial<ReportRequest> = {}): ReportRequest => ({ level: "ad", externalIds: ["1"], since: "2026-12-18", until: "2026-12-19", granularity: "day", goal: "sales", ...over });

export const mapRow = (platform: Platform, apiVersion: string, sourceField: string, targetField: string, over: Partial<MetricMapRow> = {}): MetricMapRow =>
  ({ platform, apiVersion, goal: null, sourceField, targetField, divisor: 1, verified: true, ...over });
