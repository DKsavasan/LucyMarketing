import { randomUUID } from "node:crypto";
import type { AdCopy, AdFormat, AspectRatio, Platform } from "@marketone/core";
import type { Json } from "@marketone/core/db";
import { ASPECT_PIXELS } from "@marketone/core";
import type { DemoBackend } from "@marketone/connectors";
import { admin } from "../support/db.ts";

const must = <T>(r: { data: T; error: { message: string } | null }): NonNullable<T> => { if (r.error) throw new Error(r.error.message); return r.data as NonNullable<T>; };
export const FORMATS: Record<Platform, AdFormat[]> = { meta: ["image", "carousel"], tiktok: ["video"], snapchat: ["video", "image"], reddit: ["image"], x: ["image"] };
const BUTTON: Record<Platform, string> = { meta: "SHOP_NOW", tiktok: "SHOP_NOW", snapchat: "SHOP_NOW", reddit: "Shop Now", x: "" };
const EXTRA: Record<Platform, Record<string, string>> = {
  meta: { pageId: "102938475610293", instagramId: "17841400000000001", fundingSourceId: "900100200300", applicationId: "1234567890" }, tiktok: { identityType: "BC_AUTH_TT", identityBcId: "7000000000000000001", pixelCode: "C4ABCDEF1234567890", fundingSourceId: "1" },
  snapchat: { fundingSourceId: "2b1ef4c0-0000-4000-8000-000000000001", organizationId: "2b1ef4c0-0000-4000-8000-000000000002" }, reddit: { fundingSourceId: "t2_fund" }, x: { fundingSourceId: "abc12" },
};

export interface Made { workspaceId: string; brandId: string; campaignId: string; groups: string[]; ads: { id: string; name: string; format: AdFormat; groupId: string; status: string }[] }
export interface Options { platforms?: Platform[]; daily?: number; totalBudget?: number; copy?: (n: number) => Partial<Record<Platform, { headline?: string; body?: string; button?: string }>>; categories?: string[] | null; runnerUps?: boolean; /** One audience with one finished picture and nothing in reserve. */ single?: boolean; countries?: string[]; aspects?: Partial<Record<AdFormat, AspectRatio[]>>; age?: [number, number] }

/** A campaign that is ready to publish: two audiences, three ads in each, files in every shape, budgets and demo connections. */
export async function makeCampaign(workspaceId: string, o: Options = {}): Promise<Made> {
  const platforms = o.platforms ?? (Object.keys(FORMATS) as Platform[]);
  const brand = must(await admin.from("brands").insert({ workspace_id: workspaceId, url: "https://shop.example", name: "Corner Pottery", status: "ready", answers: { specialCategories: o.categories === undefined ? [] : o.categories } }).select("id").single());
  const campaign = must(await admin.from("campaigns").insert({ workspace_id: workspaceId, brand_id: brand.id, name: "Spring bowls", goal: "sales", status: "review", currency: "USD", total_budget: o.totalBudget ?? 7000, landing_url: "https://shop.example/bowls?ref=1", starts_on: new Date().toISOString().slice(0, 10), ends_on: new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10) }).select("id").single());
  const base = { workspace_id: workspaceId, brand_id: brand.id, campaign_id: campaign.id };
  const targeting = { countries: o.countries ?? ["US"], cities: [], ageMin: o.age?.[0] ?? 25, ageMax: o.age?.[1] ?? 44, genders: ["all"], languages: ["en"], interests: ["Ceramics"], keywords: [], communities: ["Pottery"], broad: false };
  const groups = must(await admin.from("audience_groups").insert((o.single ? ["Home cooks"] : ["Home cooks", "Gift buyers"]).map((name, position) => ({
    workspace_id: workspaceId, campaign_id: campaign.id, name, description: name, brief: { situation: "", jobToBeDone: "", pains: [], desiredResult: "", objections: [], phrases: [] }, targeting, panel_key: `p${position}`, position, budget_share: o.single ? 1 : 0.5,
  }))).select("id, position").order("position"));
  must(await admin.from("campaign_platforms").insert(platforms.map((platform) => ({ workspace_id: workspaceId, campaign_id: campaign.id, platform, objective: "", formats: FORMATS[platform] }))).select("platform"));
  must(await admin.from("budget_allocations").insert(groups.flatMap((g) => platforms.map((platform) => ({ workspace_id: workspaceId, campaign_id: campaign.id, group_id: g.id, platform, daily_budget: o.daily ?? 50 })))).select("platform"));

  let n = 0;
  const ads: Made["ads"] = [];
  for (const [g, group] of groups.entries()) {
    const list: { format: AdFormat; status: string }[] = o.single ? [{ format: "image", status: "approved" }] : [{ format: "image", status: "approved" }, { format: "video", status: "approved" }, { format: "carousel", status: "approved" }, ...(o.runnerUps === false ? [] : [{ format: "image" as const, status: "runner_up" }, { format: "video" as const, status: "runner_up" }])];
    for (const { format, status } of list) {
      const id = randomUUID(), over = o.copy?.(n) ?? {};
      const copy: AdCopy = {
        platforms: Object.fromEntries(platforms.map((p) => [p, { headline: "A bowl for every day", body: "Thrown by hand, safe in the dishwasher.", button: BUTTON[p], ...over[p] }])),
        overlay: { headline: "A bowl for every day", sub: null, price: "$48", button: "Shop now" },
      };
      ads.push({ id, name: `${group.id.slice(0, 4)} ${format}${status === "runner_up" ? " spare" : ""}`, format, groupId: group.id, status });
      must(await admin.from("ads").insert({ ...base, id, group_id: group.id, name: ads.at(-1)!.name, format, status, copy: copy as unknown as Json, judge_score: 5 - g - n / 100 }).select("id"));
      n++;
      const shapes = o.aspects?.[format] ?? (format === "video" ? ["9:16"] : ["4:5", "1:1", "9:16", "1.91:1"]) as AspectRatio[];
      const file = (kind: string, aspect: AspectRatio, position: number) => {
        const video = kind === "video", size = ASPECT_PIXELS[aspect];
        return { ...base, ad_id: id, kind, aspect, position, status: "ready", request_id: randomUUID(), cache_key: randomUUID(), storage_path: `${workspaceId}/${brand.id}/ads/${id}/${kind}-${aspect.replace(":", "x")}-${position}.${video ? "mp4" : "jpg"}`, mime: video ? "video/mp4" : "image/jpeg", width: size.width, height: size.height, duration_seconds: video ? 15 : null, params: { bytes: 400_000, meta: { stage: "final" } } };
      };
      const files = shapes.flatMap((a) => (format === "carousel" ? [0, 1, 2].map((p) => file("carousel_frame", a, p)) : format === "video" ? [file("video", a, 0), file("poster", a, 0)] : [file("image", a, 0)]));
      must(await admin.from("assets").insert(files).select("id"));
    }
  }
  return { workspaceId, brandId: brand.id, campaignId: campaign.id, groups: groups.map((g) => g.id), ads };
}

export async function connect(workspaceId: string, platforms: Platform[], over: { mode?: "demo" | "live"; status?: string; currency?: string } = {}): Promise<void> {
  const scopes = async (p: Platform) => { const r = must(await admin.from("platform_rules").select("params").eq("platform", p).eq("field", "connection.scopes").limit(1)); return ((r[0]?.params as { values?: string[] } | undefined)?.values ?? []).concat(["ads_management"]); };
  for (const platform of platforms) {
    must(await admin.from("ad_connections").insert({
      workspace_id: workspaceId, platform, mode: over.mode ?? "demo", status: over.status ?? "connected", external_account_id: `${platform}-account-1`, account_name: `Corner Pottery on ${platform}`, currency: over.currency ?? "USD", timezone: "America/New_York",
      pixel_id: "123456789012345", pixel_status: "active", profile_id: "998877665544", profile_name: "cornerpottery", extra: EXTRA[platform], scopes: await scopes(platform),
    }).select("id"));
  }
}

export interface Review { /** Platform and ad the review turns down. */ reject: { platform: Platform; adId: string | null | "every" } | null; looks: Map<string, number> }
export const review: Review = { reject: null, looks: new Map() };
const REASON = "The picture suggests a before and after result.";

/** Stands in for the demo engine: each object moves one phase further every time somebody looks. */
export const testBackend: DemoBackend = {
  now: async () => new Date(),
  async status(workspaceId, platform, externalIds) {
    const rows = must(await admin.from("platform_entities").select("external_id, level, ad_id, plain_status").eq("workspace_id", workspaceId).eq("platform", platform).in("external_id", externalIds));
    if (review.reject?.platform === platform && !review.reject.adId) review.reject.adId = rows.filter((r) => r.level === "ad").map((r) => r.ad_id!).sort()[0] ?? null;
    return rows.map((r) => {
      const key = `${platform}|${r.external_id}`, looks = (review.looks.get(key) ?? 0) + 1;
      review.looks.set(key, looks);
      if (r.plain_status === "created" || r.plain_status === "paused") return { externalId: r.external_id, level: r.level as "ad", phase: "paused" as const, reason: null };
      const refused = r.level === "ad" && review.reject?.platform === platform && (review.reject.adId === "every" || review.reject.adId === r.ad_id);
      const phase = looks === 1 ? "submitted" : looks === 2 ? "in_review" : refused ? "rejected" : "live";
      return { externalId: r.external_id, level: r.level as "ad", phase, reason: phase === "rejected" ? REASON : null };
    });
  },
  performance: async () => [],
};
