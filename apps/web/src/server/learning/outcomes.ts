import "server-only";
import { checkpoints, daysBetween, needsRescore, startOfDay, toOutcomePayload, type CheckpointDay, type Platform, type RangeReach } from "@marketone/core";
import { must, serviceDb } from "@/server/db.ts";
import { writeWithMemory, type MemoryWrite, type RowWrite } from "@/server/outbox.ts";
import { shortHash, stableId } from "@/server/generation/ids.ts";
import { pages } from "@/server/results/rpc.ts";
import { baselinesFor, campaignFacts, finalOn, runsOf, scoreRun, valuesUntil, type CampaignFacts, type Runs } from "./scoring.ts";

interface Due { run: Runs; day: CheckpointDay; until: string }
type Saved = { ad_id: string; platform: string; day: number; spend: number; results: number; is_final: boolean; scored_at: string };

/**
 * Scores every ad that has reached day 1, 3, 7 or 14 on a platform, and scores it again while late conversions still change its numbers.
 * Safe to call as often as you like: nothing is written when nothing moved.
 */
export async function scoreDueOutcomes(i: { workspaceId: string; campaignId: string; now: Date }): Promise<{ scored: number }> {
  const f = await campaignFacts(i.workspaceId, i.campaignId, i.now);
  if (!f || f.days.length === 0) return { scored: 0 };
  const db = serviceDb();
  const saved = new Map((await pages<Saved>((from, to) => db.from("outcomes").select("ad_id, platform, day, spend, results, is_final, scored_at").eq("campaign_id", i.campaignId).eq("workspace_id", i.workspaceId).order("ad_id").order("platform").order("day").range(from, to)))
    .map((o) => [`${o.ad_id}|${o.platform}|${o.day}`, o]));
  const due = runsOf(f).flatMap((run) => dueOf(f, run)).filter((d) => {
    const before = saved.get(keyOf(d));
    return !before || needsRescore({ isFinal: before.is_final, spend: Number(before.spend), results: Number(before.results) }, { values: valuesUntil(d.run.days, d.until), isFinal: finalOn(f, d.run.platform, d.until) });
  });
  if (due.length === 0) return { scored: 0 };

  const [base, reach] = await Promise.all([baselinesFor(f), reachFor(i.campaignId, f.source)]);
  const at = new Date().toISOString();
  const rows = due.map((d) => {
    const { adId, platform } = d.run, s = scoreRun(f, base, d.run, d.until, reach(d)), id = stableId("outcome", adId, platform, d.day);
    const payload = toOutcomePayload(s, { outcomeId: id, adId, platform, day: d.day });
    return {
      values: {
        id, workspace_id: i.workspaceId, campaign_id: i.campaignId, ad_id: adId, platform, day: d.day, quality_index: s.qualityIndex, benchmark_index: s.benchmarkIndex, cost_per_result: s.costPerResult, ctr: s.ctr, hook_rate: s.hookRate,
        frequency: s.frequency, spend: s.spend, results: s.results, is_final: s.isFinal, enough_spend: s.enoughSpend, source: f.source, scored_at: at,
      },
      // The earlier score is part of the key, so numbers that go up and back down again are still sent
      memory: { workspaceId: i.workspaceId, kind: "outcome", payload, idempotencyKey: `outcome:${id}:${shortHash([payload, saved.get(keyOf(d))?.scored_at ?? null])}` } satisfies MemoryWrite,
    };
  });
  const write: RowWrite<"outcomes"> = { table: "outcomes", op: "upsert", values: rows.map((r) => r.values), onConflict: ["ad_id", "platform", "day"] };
  await writeWithMemory([write], rows.map((r) => r.memory));
  return { scored: rows.length };
}

const keyOf = (d: Due) => `${d.run.adId}|${d.run.platform}|${d.day}`;

/** Checkpoints whose last day is over. An ad that stopped earlier gets one final score on the first checkpoint it did not reach. */
function dueOf(f: CampaignFacts, run: Runs): Due[] {
  const timeZone = f.platforms.get(run.platform)?.timeZone ?? f.timezone;
  const all = checkpoints(startOfDay(run.first, timeZone), timeZone), over = all.filter((c) => c.dueAt <= f.now);
  const next = all[over.length];
  const unfinished = f.campaign.ended && next && run.last > (over.at(-1)?.until ?? "") ? [next] : [];
  return [...over, ...unfinished].map((c) => ({ run, day: c.day, until: c.until }));
}

/** People reached, only where it covers the same days as the score. Days cannot be added up. */
async function reachFor(campaignId: string, source: string): Promise<(d: Due) => RangeReach | null> {
  const db = serviceDb();
  const [totals, firstDays] = await Promise.all([
    db.from("metric_reach").select("platform, until, reach, impressions, platform_entities!inner (ad_id, level)").eq("campaign_id", campaignId).eq("source", source).eq("range_key", "lifetime").eq("platform_entities.level", "ad").then(must),
    pages<{ ad_id: string | null; platform: string; date: string; reach: number | null; impressions: number | null }>((from, to) => db.from("metrics_daily").select("ad_id, platform, date, reach, impressions").eq("campaign_id", campaignId).eq("source", source).eq("level", "ad").gt("reach", 0).order("entity_id").order("date").range(from, to)),
  ]);
  return ({ run, until }) => {
    const platform = run.platform as Platform;
    if (until === run.first) {
      const own = firstDays.find((r) => r.ad_id === run.adId && r.platform === platform && r.date === until);
      return own?.reach ? { reach: Number(own.reach), impressions: Number(own.impressions ?? 0) } : null;
    }
    const total = totals.find((r) => (r.platform_entities as unknown as { ad_id: string | null }).ad_id === run.adId && r.platform === platform && (Math.abs(daysBetween(until, r.until)) <= 1 || (until >= run.last && r.until >= run.last)));
    return total && Number(total.reach) > 0 ? { reach: Number(total.reach), impressions: Number(total.impressions) } : null;
  };
}
