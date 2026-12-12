import { randomUUID } from "node:crypto";
import { addDays, type Goal, type Platform } from "@marketone/core";
import { ok } from "@marketone/core/db";
import { admin, makePerson, type Person } from "../support/db.ts";

export interface FixtureAd { hook: string; hookType: string; format?: string; hasPrice?: boolean; framework?: string; group?: number; /** Pounds a day. */ spend: number; /** Results a day. */ results: number }
export interface MadeCampaign { person: Person; workspaceId: string; brandId: string; campaignId: string; groups: string[]; ads: string[]; since: string; until: string }

export const traits = (a: FixtureAd) => ({ hookType: a.hookType, format: a.format ?? "image", style: "product_photo", angle: "price", framework: a.framework ?? "problem_agitate_solve", hasPerson: false, hasPrice: a.hasPrice ?? false, hasProof: false, realProductPhoto: true, concreteOffer: true, wordCount: 20 });

/** A campaign with made-up daily totals, so every index can be worked out by hand. */
export async function makeCampaign(o: { label: string; ads: FixtureAd[]; days: number; /** Days between the last day with ads and today. */ endedDaysAgo?: number; person?: Person; brandId?: string; goal?: Goal; platforms?: Platform[]; target?: number | null; status?: string }): Promise<MadeCampaign> {
  const person = o.person ?? (await makePerson(o.label)), workspaceId = person.workspaceId, brandId = o.brandId ?? randomUUID(), campaignId = randomUUID(), platforms = o.platforms ?? ["meta"];
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date()), until = addDays(today, -(o.endedDaysAgo ?? 0) - 1), since = addDays(until, 1 - o.days), status = o.status ?? "ended";
  ok(await admin.from("workspaces").update({ ads_mode: "demo" }).eq("id", workspaceId));
  if (!o.brandId) ok(await admin.from("brands").insert({ id: brandId, workspace_id: workspaceId, name: "Tidewell", url: "https://example.com", status: "ready", card: { name: "Tidewell", industry: "other", sector: "other" }, positioning: { businessModel: "online_shop" } }));
  ok(await admin.from("campaigns").insert({
    id: campaignId, workspace_id: workspaceId, brand_id: brandId, name: `${o.label} campaign`, goal: o.goal ?? "leads", status, currency: "GBP", total_budget: 1000, target_cost: o.target === undefined ? 10 : o.target, starts_on: since, ends_on: until,
    launched_at: `${since}T08:00:00Z`, ended_at: status === "ended" ? `${addDays(until, 1)}T00:30:00Z` : null,
  }));
  const groups = Array.from({ length: Math.max(1, ...o.ads.map((a) => (a.group ?? 0) + 1)) }, () => randomUUID());
  ok(await admin.from("audience_groups").insert(groups.map((id, n) => ({ id, workspace_id: workspaceId, campaign_id: campaignId, name: `Audience ${n + 1}`, description: "People nearby", brief: {}, panel_key: `p${n}`, position: n, budget_share: 1 / groups.length, targeting: { countries: ["GB"] } }))));
  const ads = o.ads.map(() => randomUUID());
  ok(await admin.from("ads").insert(o.ads.map((a, n) => ({ id: ads[n]!, workspace_id: workspaceId, brand_id: brandId, campaign_id: campaignId, group_id: groups[a.group ?? 0]!, name: `Ad ${n + 1}`, format: a.format ?? "image", status: "approved", traits: traits(a), copy: { platforms: {}, overlay: { headline: a.hook } } }))));
  await setDays({ workspaceId, campaignId, groups, ads, since, until }, o.ads, platforms);
  return { person, workspaceId, brandId, campaignId, groups, ads, since, until };
}

export async function setDays(m: Pick<MadeCampaign, "workspaceId" | "campaignId" | "groups" | "ads" | "since" | "until">, ads: FixtureAd[], platforms: Platform[] = ["meta"]): Promise<void> {
  const rows = [];
  for (let date = m.since; date <= m.until; date = addDays(date, 1)) for (const platform of platforms) for (const [n, a] of ads.entries()) rows.push({
    workspace_id: m.workspaceId, source: "demo", date, platform, campaign_id: m.campaignId, group_id: m.groups[a.group ?? 0]!, ad_id: m.ads[n]!, spend: a.spend, impressions: 1000, clicks: 30, link_clicks: 20, results: a.results, conversion_value: 0,
    video_starts: 0, video_views_short: 0, video_views_long: 0, video_p25: 0, video_p50: 0, video_p75: 0, video_p100: 0, watch_seconds: 0, engagement: 0, is_final: false,
  });
  ok(await admin.from("metrics_rollup_daily").upsert(rows, { onConflict: "ad_id,platform,date,source" }));
}

/** Two clear groups: questions that cost 5 a result, statements that cost 20. */
export const QUESTIONS_WIN: FixtureAd[] = [
  { hook: "Still doing it by hand?", hookType: "question", spend: 20, results: 4 }, { hook: "Tired of waiting?", hookType: "question", spend: 20, results: 4 }, { hook: "Why pay twice?", hookType: "question", spend: 20, results: 4 }, { hook: "What if it took a minute?", hookType: "question", spend: 20, results: 4 },
  { hook: "We are open late", hookType: "statement", spend: 20, results: 1 }, { hook: "Made in one place", hookType: "statement", spend: 20, results: 1 }, { hook: "Our new range is here", hookType: "statement", spend: 20, results: 1 },
];
