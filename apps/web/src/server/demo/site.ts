import "server-only";
import type { Platform } from "@marketone/core";
import { workspaceNow } from "@/server/clock.ts";
import { groupBy } from "@/server/results/util.ts";
import { simulateCampaign, worldFor } from "./world.ts";

export interface DemoSiteRow { campaignId: string; adId: string; platform: Platform; date: string; visits: number; results: number }
/** What the business's own site counted through the app's link tags, for site_results_daily. Split ads on one platform are added up. */
export async function demoSiteResults(i: { workspaceId: string; campaignIds: string[]; since: string; until: string }): Promise<DemoSiteRow[]> {
  const [world, now] = await Promise.all([worldFor(i.workspaceId), workspaceNow(i.workspaceId)]);
  const rows = (await Promise.all(i.campaignIds.map(async (campaignId) => {
    const run = await simulateCampaign(world, campaignId, now);
    return (run?.sim.siteResults({ since: i.since, until: i.until }) ?? []).flatMap((r): DemoSiteRow[] => { const adId = world.byExternalId.get(r.externalId)?.ad_id; return adId ? [{ campaignId, adId, platform: r.platform, date: r.date, visits: r.visits, results: r.results }] : []; });
  }))).flat();
  return [...groupBy(rows, (r) => `${r.adId}|${r.platform}|${r.date}`).values()].map((same) => same.reduce((a, b) => ({ ...a, visits: a.visits + b.visits, results: a.results + b.results })));
}
