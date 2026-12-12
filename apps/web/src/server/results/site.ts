import "server-only";
import { sourceFor } from "@/server/clock.ts";
import { ok, serviceDb } from "@/server/db.ts";
import { demoSiteResults } from "@/server/demo/site.ts";
import { chunk } from "./rpc.ts";

/**
 * What the business's own site counted through the app's link tags, next to what the platforms claim. In demo mode the simulator plays the site.
 * With live ads nothing is stored until the site reports its own counts, and the dashboard then leaves the comparison out.
 */
export async function pullSiteResults(i: { workspaceId: string; campaignIds: string[]; since: string; until: string }): Promise<number> {
  if ((await sourceFor(i.workspaceId)) !== "demo") return 0;
  const rows = await demoSiteResults(i);
  for (const part of chunk(rows, 1000)) {
    ok(await serviceDb().from("site_results_daily").upsert(part.map((r) => ({ workspace_id: i.workspaceId, campaign_id: r.campaignId, ad_id: r.adId, platform: r.platform, date: r.date, visits: r.visits, results: r.results, source: "demo" })), { onConflict: "ad_id,platform,date" }));
  }
  return rows.length;
}
