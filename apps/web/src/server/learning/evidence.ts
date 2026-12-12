import "server-only";
import { formatMoney, formatNumber, type Goal } from "@marketone/core";
import { must, serviceDb } from "@/server/db.ts";
import { goalRows, platformRows } from "@/server/results/reference.ts";
import type { Comparison, Evidence } from "./lesson-check.ts";
import { hookOf } from "./recall.ts";
import { baselinesFor, campaignFacts, finalOn, runsOf, scoreRun, type CampaignFacts } from "./scoring.ts";
import { traitPairs } from "./traits.ts";

export interface CampaignEvidence { facts: CampaignFacts; rows: Evidence[]; words: { singular: string; plural: string }; platformNames: Map<string, string> }

/** Every ad of a campaign on every platform, scored over everything it did. */
export async function campaignEvidence(workspaceId: string, campaignId: string, now: Date): Promise<CampaignEvidence | null> {
  const facts = await campaignFacts(workspaceId, campaignId, now);
  if (!facts) return null;
  const db = serviceDb();
  const [base, groups, words, platforms, goals] = await Promise.all([
    baselinesFor(facts), db.from("audience_groups").select("id, name").eq("campaign_id", campaignId).then(must), db.from("ads").select("id, name, copy, concepts (draft)").eq("campaign_id", campaignId).then(must), platformRows(), goalRows(),
  ]);
  const goal = goals.find((g) => g.key === facts.campaign.goal), platformNames = new Map(platforms.map((p) => [p.key, p.name]));
  const rows = runsOf(facts).map((run): Evidence => {
    const ad = facts.ads.get(run.adId)!, s = scoreRun(facts, base, run, run.last), text = words.find((w) => w.id === run.adId);
    return {
      adId: ad.id, name: ad.name, hook: text ? hookOf(text) : ad.name, groupId: ad.groupId, group: groups.find((g) => g.id === ad.groupId)?.name ?? "", platform: run.platform, platformName: platformNames.get(run.platform) ?? run.platform,
      traits: traitPairs(ad.traits), index: s.qualityIndex, cost: s.costPerResult, spend: s.spend, results: s.results, enough: s.enoughSpend, final: finalOn(facts, run.platform, run.last),
    };
  });
  return { facts, rows: rows.sort((a, b) => b.index - a.index), words: { singular: goal?.result_singular ?? "result", plural: goal?.result_plural ?? "results" }, platformNames };
}

const oneLine = (s: string, max = 160) => s.replace(/\s+/g, " ").replace(/[<>]/g, "").trim().slice(0, max);

/** What the analyst reads: one line per ad and platform, then the same numbers per trait so nothing has to be added up. */
export function evidenceText(e: CampaignEvidence, comparisons: Comparison[]): string {
  const money = (n: number | null) => (n === null ? "none yet" : formatMoney(n, e.facts.currency)), per = e.facts.campaign.goal === ("awareness" satisfies Goal) ? "1,000 people" : e.words.singular;
  const ads = e.rows.map((r) => `- [${r.adId}] "${oneLine(r.hook)}" | group: ${oneLine(r.group, 80)} | platform: ${r.platform} | ${Object.entries(r.traits).map(([k, v]) => `${k}=${v}`).join(", ") || "no traits known"} | spent ${money(r.spend)} | ${formatNumber(r.results)} ${e.words.plural} | ${money(r.cost)} per ${per} | index ${r.index.toFixed(2)} | spent enough: ${r.enough ? "yes" : "no"}${r.final ? "" : " | numbers may still change"}`);
  const sums = comparisons.map((c) => `- ${c.subject.trait}=${c.subject.value}: ${c.with.ads.length} ads, average index ${c.with.index.toFixed(2)}, ${c.with.wins} above 1, ${money(c.with.cost)} per ${per}. Without it: ${c.without.ads.length} ads, average index ${c.without.index.toFixed(2)}, ${c.without.wins} above 1, ${money(c.without.cost)} per ${per}. Difference ${c.effect >= 0 ? "+" : "-"}${Math.round(Math.abs(c.effect) * 100)}%.`);
  return [...ads, ...(sums.length ? ["", "Added up per trait, only ads that spent enough, only on platforms where both kinds ran:", ...sums] : [])].join("\n");
}

/** Saved with a lesson, so the screen can show the ads that prove it without working anything out again. */
export interface SavedEvidence {
  ads: { adId: string; campaignId: string; name: string; hook: string; platform: string; index: number; cost: number | null; spend: number; results: number; side: "with" | "without" }[];
  with: { ads: number; index: number; wins: number; cost: number | null }; without: { ads: number; index: number; wins: number; cost: number | null }; agree: number; currency: string; final: boolean;
}
export function savedEvidence(e: CampaignEvidence, c: Comparison, max: number): SavedEvidence {
  const side = (id: string) => (c.with.ads.includes(id) ? "with" as const : c.without.ads.includes(id) ? "without" as const : null);
  const rows = e.rows.filter((r) => r.enough && side(r.adId) && (!c.subject.trait || !c.subject.platform || r.platform === c.subject.platform)).sort((a, b) => Number(side(b.adId) === "with") - Number(side(a.adId) === "with") || b.spend - a.spend);
  const brief = (s: Comparison["with"]) => ({ ads: s.ads.length, index: round(s.index), wins: s.wins, cost: s.cost });
  return {
    ads: rows.slice(0, max).map((r) => ({ adId: r.adId, campaignId: e.facts.campaign.id, name: r.name, hook: r.hook, platform: r.platform, index: round(r.index), cost: r.cost, spend: r.spend, results: r.results, side: side(r.adId)! })),
    with: brief(c.with), without: brief(c.without), agree: round(c.agree), currency: e.facts.currency, final: rows.every((r) => r.final),
  };
}
const round = (n: number) => Math.round(n * 1000) / 1000;
