import type { AudienceTargeting, Goal, Platform } from "@marketone/core";
import { nothingChosen, type PlanDraft, type PlanGroup, type PlanInputs, type PlatformInputs } from "../../src/server/plan/types.ts";

const NAMES: Record<Platform, string> = { meta: "Meta", tiktok: "TikTok", snapchat: "Snapchat", reddit: "Reddit", x: "X" };
const WEIGHT: Record<Platform, number> = { meta: 1, tiktok: 0.8, snapchat: 0.5, reddit: 0.6, x: 0.4 };
/** Minimums in US dollars, close to the real ones. */
export const MINIMUM: Record<Platform, number> = { meta: 1, tiktok: 20, snapchat: 5, reddit: 5, x: 5 };
const GOALS: Record<Goal, [singular: string, plural: string]> = { awareness: ["person reached", "people reached"], traffic: ["site visit", "site visits"], sales: ["sale", "sales"], leads: ["lead", "leads"], app_installs: ["install", "installs"] };

export function platform(p: Platform, o: { connected?: boolean; pixel?: boolean; rate?: number } & Partial<PlatformInputs> = {}): PlatformInputs {
  const { connected = true, pixel = true, rate = 1, ...rest } = o;
  return {
    platform: p, name: NAMES[p], color: "#000000", character: `${NAMES[p]} people`, accepts: p === "tiktok" ? { formats: ["video", "carousel"], message: "TikTok only shows videos and carousels." } : null,
    goals: Object.fromEntries((Object.keys(GOALS) as Goal[]).map((g) => [g, {
      objective: g.toUpperCase(), reason: `${NAMES[p]} suits ${g}.`, weight: WEIGHT[p], formats: p === "tiktok" ? ["video"] : ["image", "video"], needsPixel: g === "sales" || g === "leads", needsApp: g === "app_installs",
      pixelMayBeSilent: false, minPerGroup: MINIMUM[p] * rate, minPerCampaign: null,
    }])),
    connection: connected ? { id: `conn-${p}`, status: "connected", accountName: `${NAMES[p]} account`, pixelId: pixel ? "px" : null, pixelStatus: pixel ? "active" : null } : null,
    minimumUnchecked: false, historyIndex: null, ...rest,
  };
}

export function inputs(o: Partial<PlanInputs> = {}): PlanInputs {
  const cost = (mid: number) => ({ low: mid / 2, mid, high: mid * 2, published: null });
  return {
    today: "2026-12-12", currency: "USD", learningResultsPerWeek: 50, hasApp: false, monthlyBudget: null, specialCategories: [], history: {},
    goals: Object.fromEntries((Object.keys(GOALS) as Goal[]).map((key) => [key, { key, label: key, description: key, singular: GOALS[key][0], plural: GOALS[key][1], verb: "get", costLabel: "Cost per result" }])) as PlanInputs["goals"],
    platforms: (["meta", "tiktok", "snapchat", "reddit", "x"] as const).map((p) => platform(p)),
    costs: { sales: { meta: cost(20), tiktok: cost(25), snapchat: cost(30), reddit: cost(40), x: cost(50) }, traffic: { meta: cost(1), tiktok: cost(1.2) }, awareness: { meta: cost(8), tiktok: cost(6), reddit: cost(10) }, leads: { meta: cost(15) } }, ...o,
  };
}

const targeting: AudienceTargeting = { countries: ["GB"], cities: [], ageMin: 25, ageMax: 45, genders: ["all"], languages: [], interests: ["coffee"], keywords: [], communities: [], broad: true };
export const group = (n: number, o: Partial<PlanGroup> = {}): PlanGroup => ({
  id: `00000000-0000-4000-8000-00000000000${n}`, personaId: null, name: `Audience ${n}`, description: `People number ${n}`, isTest: false, targeting,
  brief: { situation: `Situation ${n}`, jobToBeDone: "Make coffee", pains: [], desiredResult: "Good coffee", objections: [], phrases: [] }, ...o,
});
export const draft = (o: Partial<PlanDraft> = {}): PlanDraft => ({
  name: "Saturday brunch", goal: "sales", promoted: { kind: "product", title: "Grinder", productId: null, detail: null }, landingUrl: "https://example.com/grinder", groups: [group(1)],
  platforms: [], totalBudget: 3000, startsOn: "2026-12-12", endsOn: "2027-01-10", learned: [], chosen: nothingChosen(), notes: [], ...o,
});
export const pick = (platform: Platform, keep = false): PlanDraft["platforms"][number] => ({ platform, reason: `Because ${platform}`, formats: ["image", "video"], keep });
