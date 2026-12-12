import { execFileSync } from "node:child_process";
import { PLATFORMS } from "@marketone/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resultsParsers, type ResultsState } from "@/lib/results-params.ts";
import { loadResults } from "@/server/results/load.ts";
import { must } from "@marketone/core/db";
import { admin, hasLocalDb, removePeople } from "../support/db.ts";
import { makeCampaign, today, type Made } from "./fixture.ts";
import { READY } from "./ready.ts";

/** Measures the dashboard with 90 days of history. Run with RESULTS_SPEED=1 and the local database in Docker. */
describe.skipIf(!hasLocalDb || !process.env.RESULTS_SPEED)("dashboard speed", () => {
  const made: Made[] = [];
  const sql = (text: string) => execFileSync("docker", ["exec", "-i", "supabase_db_marketone", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-Atq"], { input: text, maxBuffer: 1e8 }).toString();
  beforeAll(async () => {
    made.push(await makeCampaign({ label: "speed", platforms: READY, daysLive: 92, groups: 4 }));
    for (let n = 1; n < 6; n++) made.push(await makeCampaign({ label: "speed", platforms: READY, daysLive: 92, groups: 4, person: made[0]!.person }));
    const ws = made[0]!.workspaceId, scale = Math.ceil(PLATFORMS.length / READY.length);
    sql(`insert into metrics_daily (workspace_id, connection_id, entity_id, platform, level, campaign_id, group_id, ad_id, date, attribution, currency, fx_rate, spend, spend_ws, impressions, reach, clicks, link_clicks, results, conversion_value, conversion_value_ws, video_starts, video_views_short, engagement, is_final, source)
      select e.workspace_id, e.connection_id, e.id, e.platform, 'ad', e.campaign_id, e.group_id, e.ad_id, d::date, 'x', 'GBP', 1, r, r, r*160, r*120, r*5, r*4, round((r/5)::numeric), 0, 0, r*100, r*40, r*3, d < current_date - 30, 'demo'
      from platform_entities e, generate_series(current_date - 90, current_date, interval '1 day') d, lateral (select 5 + (abs(hashtext(e.id::text||d::text)) % 200) / 10.0 r) x where e.workspace_id = '${ws}' and e.level = 'ad';
      insert into metric_breakdowns_daily (workspace_id, entity_id, platform, campaign_id, group_id, ad_id, date, breakdown, value, spend_ws, impressions, link_clicks, results, source)
      select e.workspace_id, e.id, e.platform, e.campaign_id, e.group_id, e.ad_id, d::date, b, b||v, 3, 400, 12, (v % 3), 'demo' from platform_entities e, generate_series(current_date - 90, current_date, interval '1 day') d, unnest(array['age','gender','device','placement','region']) b, generate_series(1, ${4 * scale}) v where e.workspace_id = '${ws}' and e.level = 'ad';
      insert into metric_reach (entity_id, range_key, since, until, workspace_id, platform, campaign_id, reach, impressions, source)
      select e.id, k, current_date - 30, current_date, e.workspace_id, e.platform, e.campaign_id, 9000, 20000, 'demo' from platform_entities e, unnest(array['today','yesterday','7d','14d','30d','90d','month','lifetime']) k where e.workspace_id = '${ws}';
      select refresh_rollups(array(select id from campaigns where workspace_id = '${ws}'), (current_date - 91)::date, current_date);
      select refresh_breakdown_rollups(array(select id from campaigns where workspace_id = '${ws}'), (current_date - 91)::date, current_date);
      analyze breakdown_rollup_daily; analyze metrics_daily; analyze metrics_rollup_daily; analyze metric_breakdowns_daily; analyze metric_reach;`);
  }, 300_000);
  afterAll(async () => { await removePeople(); }, 120_000);

  it("answers in under 300 ms at every zoom", async () => {
    const { workspaceId, person, campaignId, groups, ads } = made[0]!;
    const workspace = must(await admin.from("workspaces").select("*").eq("id", workspaceId).single());
    const size = sql(`select (select count(*) from metrics_rollup_daily where workspace_id='${workspaceId}')||' rollup rows, '||(select count(*) from metric_breakdowns_daily where workspace_id='${workspaceId}')||' breakdown rows'`).trim();
    const base = Object.fromEntries(Object.entries(resultsParsers).map(([k, p]) => [k, (p as { defaultValue?: unknown }).defaultValue ?? null])) as unknown as ResultsState;
    const views: Record<string, Partial<ResultsState>> = { "everything, 7 days": { range: "last_7" }, "everything, 90 days": { range: "last_90" }, "everything, 30 days against before": { range: "last_30", compare: true }, "one platform, 90 days": { platform: "meta", range: "last_90" }, "campaign, 90 days": { campaign: campaignId, range: "last_90" }, "audience, 90 days": { campaign: campaignId, group: groups[0]!, range: "last_90" }, "ad, 90 days": { campaign: campaignId, group: groups[0]!, ad: ads[0]!.id, range: "last_90" } };
    const times: Record<string, string> = {}, slow: string[] = [];
    for (const [name, patch] of Object.entries(views)) {
      const runs: number[] = [];
      for (let n = 0; n < 6; n++) { const from = performance.now(); const v = await loadResults({ workspace, db: person.db, state: { ...base, ...patch } }); runs.push(performance.now() - from); expect(v.empty).toBeNull(); }
      const sorted = runs.slice(1).sort((a, b) => a - b), middle = sorted[2]!;
      times[name] = `${Math.round(middle)} ms (slowest ${Math.round(sorted.at(-1)!)}, first ${Math.round(runs[0]!)})`;
      if (middle >= 300) slow.push(name);
    }
    process.stdout.write(`${today()} ${size} ${JSON.stringify(times, null, 1)}\n`);
    expect(slow).toEqual([]);
  }, 120_000);
});
