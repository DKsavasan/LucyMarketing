import "server-only";
import { AudienceTargeting, type Goal, type Platform } from "@marketone/core";
import type { Row } from "@marketone/core/db";
import { must, serviceDb } from "@/server/db.ts";
import { answersOf } from "./context.ts";
import { positioningOf } from "./corrections.ts";
import { goalPlatformRows, platformRows } from "./budgets.ts";

export interface Recommendation { platform: Platform; name: string; rank: number; score: number; startHere: boolean; reason: string }

/** Two platforms are enough to learn from. More can follow once the first results are in. */
const START_WITH = 2;
const YOUNG = 34;
const SHORT_VIDEO = new Set(["vertical_video", "story"]);

export const goalOf = (brand: Row<"brands"> | null): Goal => (brand && (answersOf(brand).win ?? positioningOf(brand)?.likelyGoals[0])) || "sales";

/** Which platforms fit this business: how well each suits the goal, then who the buyers are and where they already talk. */
export function rankPlatforms(i: {
  platforms: { key: string; name: string; feed_style: string }[]; fits: { platform: string; base_weight: number; needs_app: boolean; reason: string }[];
  audiences: Pick<AudienceTargeting, "ageMin" | "ageMax" | "communities">[]; hasApp: boolean;
}): Recommendation[] {
  const communities = [...new Set(i.audiences.flatMap((a) => a.communities))];
  const young = i.audiences.filter((a) => a.ageMax <= YOUNG).length / Math.max(1, i.audiences.length);
  const older = i.audiences.filter((a) => a.ageMin > YOUNG).length / Math.max(1, i.audiences.length);
  return i.platforms.map((p) => {
    const fit = i.fits.find((f) => f.platform === p.key);
    let score = Number(fit?.base_weight ?? 0), reason = fit?.reason ?? "";
    if (fit?.needs_app && !i.hasApp) score *= 0.2;
    if (p.feed_style === "thread" && communities.length >= 2) {
      score *= 1.35;
      reason = `Your buyers talk in ${communities.slice(0, 2).map((c) => `r/${c}`).join(" and ")}.`;
    }
    if (SHORT_VIDEO.has(p.feed_style) && young >= 0.5) { score *= 1.4; reason = `Most of the buyers you want are under 35, and they spend their time here.`; }
    if (SHORT_VIDEO.has(p.feed_style) && older >= 0.5) score *= 0.6;
    return { platform: p.key as Platform, name: p.name, score: Math.round(score * 100) / 100, reason };
  }).sort((a, b) => b.score - a.score).map((p, n) => ({ ...p, rank: n + 1, startHere: n < START_WITH }));
}

export async function recommendPlatforms(brand: Row<"brands"> | null): Promise<Recommendation[]> {
  const goal = goalOf(brand);
  const [platforms, fits, personas] = await Promise.all([
    platformRows(), goalPlatformRows(), brand ? serviceDb().from("personas").select("targeting").eq("brand_id", brand.id).eq("active", true).then(must) : [],
  ]);
  const audiences = personas.flatMap((p) => AudienceTargeting.safeParse(p.targeting).data ?? []);
  return rankPlatforms({ platforms, fits: fits.filter((f) => f.goal === goal), audiences, hasApp: brand ? answersOf(brand).has?.app === true : false });
}
