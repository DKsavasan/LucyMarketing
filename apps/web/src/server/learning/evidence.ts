import "server-only";
import { formatMoney, formatNumber, type Goal } from "@marketone/core";
import { must, serviceDb } from "@/server/db.ts";
import { goalRows, platformRows } from "@/server/results/reference.ts";
import { asObject } from "@/server/results/util.ts";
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
      traits: traitPairs(ad.traits), index: s.qualityIndex, cost: s.costPerResult, spend: s.spend, results: s.results, enough: s.enoughSpend, final: finalOn(facts, run.platform, run.last), counted: s.basis === "cost",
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

interface SavedSide { ads: number; index: number; wins: number; cost: number | null; /** Not there on lessons saved before this was kept. */ spend?: number; results?: number }
/** Saved with a lesson, so the screen can show the ads that prove it without working anything out again. */
export interface SavedEvidence {
  /** `index` is against this brand's average. For a lesson about a platform it is how little a result cost there, against the other platforms. */
  ads: { adId: string; campaignId: string; name: string; hook: string; platform: string; index: number; cost: number | null; spend: number; results: number; side: "with" | "without" }[];
  with: SavedSide; without: SavedSide; agree: number; currency: string; final: boolean;
  /** What the campaign was for and what one result, and several, were called. Not there on lessons saved before this was kept. */
  goal?: Goal; result?: string; results?: string;
  /** False when the platforms never said how many results there were, so clicks decided. */
  counted?: boolean;
}
export function savedEvidence(e: CampaignEvidence, c: Comparison, max: number): SavedEvidence {
  const { subject: s } = c, between = !s.trait && !s.audience;
  const side = (r: Evidence) => (between ? (r.platform === s.platform ? "with" as const : c.without.ads.includes(r.adId) ? "without" as const : null) : c.with.ads.includes(r.adId) ? "with" as const : c.without.ads.includes(r.adId) ? "without" as const : null);
  // The same rows the lesson was worked out from: where only one of the two kinds ran, there was nothing to compare
  const able = e.rows.filter((r) => r.enough && side(r) && (between || !s.platform || r.platform === s.platform)), both = (p: string) => (["with", "without"] as const).every((w) => able.some((r) => r.platform === p && side(r) === w));
  const rows = able.filter((r) => between || both(r.platform)), shown = wholeAds(rows, side, max);
  const brief = (x: Comparison["with"]): SavedSide => ({ ads: x.ads.length, index: round(x.index), wins: x.wins, cost: x.cost, spend: round(x.spend), results: x.results });
  const height = (r: Evidence) => (between ? (r.cost && c.without.cost ? Math.min(5, c.without.cost / r.cost) : 0.1) : r.index);
  return {
    ads: shown.map((r) => ({ adId: r.adId, campaignId: e.facts.campaign.id, name: r.name, hook: r.hook, platform: r.platform, index: round(height(r)), cost: r.cost, spend: r.spend, results: r.results, side: side(r)! })),
    with: brief(c.with), without: brief(c.without), agree: round(c.agree), currency: e.facts.currency, final: rows.every((r) => r.final), goal: e.facts.campaign.goal as Goal, result: e.words.singular, results: e.words.plural, counted: c.sure !== null,
  };
}
/** Ads from both sides in turn, the ones that spent most first, each with all its rows. So the proof always has something to compare with. */
function wholeAds(rows: Evidence[], side: (r: Evidence) => "with" | "without" | null, max: number): Evidence[] {
  const spent = (list: Evidence[]) => list.reduce((s, r) => s + r.spend, 0);
  const of = (w: "with" | "without") => { const own = rows.filter((r) => side(r) === w); return [...new Set(own.map((r) => r.adId))].map((id) => own.filter((r) => r.adId === id)).sort((a, b) => spent(b) - spent(a)); };
  const own = of("with"), others = of("without");
  const turns = Array.from({ length: Math.max(own.length, others.length) }, (_, n) => [own[n], others[n]]).flat().filter((x) => x !== undefined), kept: Evidence[][] = [];
  for (const ad of turns) if (kept.length < 2 || kept.flat().length + ad.length <= max) kept.push(ad);
  return kept.flat().sort((a, b) => Number(side(b) === "with") - Number(side(a) === "with") || b.spend - a.spend);
}
const round = (n: number) => Math.round(n * 1000) / 1000;

/** What is saved with a lesson, or null for a row that has no numbers with it. */
export const evidenceOf = (saved: unknown): SavedEvidence | null => { const e = asObject(saved); return Array.isArray(e.ads) && e.with && e.without ? (e as unknown as SavedEvidence) : null; };
type About = { trait: string | null; platform: string | null; audience: string | null };
/** What the two sides of a lesson are called, for example "with it" and "without it". */
export function sidesOf(s: About, platformName = s.platform ?? ""): { with: string; without: string } {
  return s.trait ? { with: "with it", without: "without it" } : s.audience ? { with: `for ${s.audience}`, without: "for everyone else" } : { with: `on ${platformName}`, without: "on the other platforms" };
}
/**
 * The numbers behind a lesson. `cost` is the short form and empty when one side has no cost. `facts` can always be said: what each side was given and
 * what it brought, because everybody knows what they paid and what they got for it.
 */
export function evidenceWords(e: SavedEvidence, about: About, platformName?: string): { cost: string; facts: string } {
  const money = (n: number) => formatMoney(n, e.currency), word = e.result ?? "result", many = e.results ?? `${word}s`, reach = e.goal === "awareness", side = sidesOf(about, platformName);
  const one = reach ? "Reaching 1,000 people" : `${/^[aeiou]/i.test(word) ? "An" : "A"} ${word}`, cost = e.with.cost !== null && e.without.cost !== null ? `${one} cost ${money(e.with.cost)} ${side.with} and ${money(e.without.cost)} ${about.trait ? "without" : side.without}.` : "";
  if (e.counted === false) return { cost: "", facts: `The platforms did not report any ${many}, so this goes by how often people clicked.` };
  const total = (which: "with" | "without") => { const own = e.ads.filter((a) => a.side === which); return { spend: e[which].spend ?? own.reduce((t, a) => t + a.spend, 0), results: e[which].results ?? own.reduce((t, a) => t + a.results, 0), cost: e[which].cost }; };
  const line = (which: "with" | "without") => {
    const t = total(which), place = `${side[which][0]!.toUpperCase()}${side[which].slice(1)}`;
    if (!(t.spend > 0)) return "";
    if (t.results <= 0 || t.cost === null) return `${place}, ${money(t.spend)} brought no ${many}.`;
    return reach ? `${place}, ${money(t.spend)} reached ${formatNumber(t.results)} people, ${money(t.cost)} for every 1,000.` : `${place}, ${money(t.spend)} brought ${formatNumber(t.results)} ${t.results === 1 ? word : many}${t.results === 1 ? "" : `, ${money(t.cost)} each`}.`;
  };
  const facts = [line("with"), line("without")];
  return { cost, facts: facts.every(Boolean) ? facts.join(" ") : cost };
}
