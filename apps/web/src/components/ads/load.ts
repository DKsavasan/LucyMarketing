import "server-only";
import { BroxStudy, type Platform } from "@marketone/core";
import type { Row } from "@marketone/core/db";
import { brandColor } from "@/lib/brand-theme.ts";
import { requireCampaign } from "@/server/access.ts";
import { must, serviceDb } from "@/server/db.ts";
import { signedUrl } from "@/server/media.ts";
import { memo } from "@/server/memo.ts";

/** One thing several people said, with how many of them said it. */
export interface Voice { text: string; count: number }
/** What the test audience made of one idea or one finished ad. The score runs from 0 to 5. */
export interface Reaction {
  studyId: string; round: 1 | 2; score: number; simulated: boolean;
  /** How many people took the test. */
  people: number;
  /** Everyone's answer to "would you stop scrolling for this", 5 is yes and 1 is no, highest first. Empty when the test only passed on a few answers. */
  votes: number[];
  liked: Voice | null; worry: Voice | null;
}
/** Reactions keyed by idea and by ad, and the idea each ad came from, so a frame can stay itself from first words to finished picture. */
export interface Audience { reactions: Record<string, Reaction>; ideaOf: Record<string, string>; order: Record<string, number>; /** What matters to each audience group, from the plan. */ minds: Record<string, string[]> }
/** The brand as it appears at the top of an ad. */
export interface AdBrand { name: string; host: string | null; color: string | null; avatarUrl: string | null }

/** A finished test never changes, and its answers are long, so each one is read and counted once. */
const counted = memo<Record<string, Reaction>>(10 * 60_000, 200);
const WOULD_STOP = 4, WOULD_PASS = 2;

function mostSaid(list: string[]): Voice | null {
  const counts = new Map<string, number>();
  for (const text of list) if (text.trim().length > 3) counts.set(text.trim(), (counts.get(text.trim()) ?? 0) + 1);
  const [top] = [...counts].sort((a, b) => b[1] - a[1]);
  return top ? { text: top[0].replace(/[.]$/, ""), count: top[1] } : null;
}

async function countStudy(id: string): Promise<Record<string, Reaction>> {
  const row = must(await serviceDb().from("brox_studies").select("id, round, adapter, result").eq("id", id).single());
  const study = BroxStudy.safeParse(row.result).data;
  if (!study) return {};
  return Object.fromEntries(study.items.map((item): [string, Reaction] => {
    const stop = study.twinAnswers.filter((a) => a.itemId === item.itemId && a.question === "stop" && typeof a.score === "number");
    return [item.itemId, {
      studyId: row.id, round: row.round as 1 | 2, score: item.score, simulated: row.adapter === "simulated", people: study.panel.matched, votes: stop.length * 2 < study.panel.matched ? [] : stop.map((a) => a.score as number).sort((a, b) => b - a),
      liked: mostSaid(stop.filter((a) => (a.score as number) >= WOULD_STOP).map((a) => a.answer)) ?? (item.topReasons[0] ? { text: item.topReasons[0], count: 0 } : null),
      worry: mostSaid(stop.filter((a) => (a.score as number) <= WOULD_PASS).map((a) => a.answer)) ?? (item.objections[0] ? { text: item.objections[0], count: 0 } : null),
    }];
  }));
}

/** Their own words first, then what bothers them today, then what makes them hesitate. */
function mindOf(brief: unknown): string[] {
  const list = (name: string) => { const v = brief && typeof brief === "object" ? (brief as Record<string, unknown>)[name] : null; return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length > 5) : []; };
  const said = list("phrases").filter((p) => p.length < 70).slice(0, 1).map((p) => `“${p.replace(/[.]$/, "")}”`);
  return [...new Set([...said, ...list("pains").slice(0, 2), ...list("objections"), ...list("pains").slice(2)])].slice(0, 3);
}

/** What people said about everything in a campaign. An ad that was not tested itself carries the reaction to its idea. */
export async function loadAudience(campaignId: string): Promise<Audience> {
  const { campaign } = await requireCampaign(campaignId);
  const db = serviceDb();
  const [studies, ads, ideas, groups] = await Promise.all([
    db.from("brox_studies").select("id").eq("campaign_id", campaign.id).eq("status", "complete").order("round").then(must),
    db.from("ads").select("id, concept_id, based_on_ad_id, tested").eq("campaign_id", campaign.id).then(must),
    db.from("concepts").select("id").eq("campaign_id", campaign.id).order("created_at").order("position").then(must),
    db.from("audience_groups").select("id, brief").eq("campaign_id", campaign.id).then(must),
  ]);
  const reactions: Record<string, Reaction> = Object.assign({}, ...(await Promise.all(studies.map((s) => counted.get(s.id, () => countStudy(s.id))))));
  const ideaOf = Object.fromEntries(ads.flatMap((a) => (a.concept_id ? [[a.id, a.concept_id]] : [])));
  // A later version has new words and a new picture, so what people said about the first one is not about it. The same goes for an ad that was changed
  for (const { id, concept_id: idea, based_on_ad_id, tested } of ads) {
    if (tested !== null) delete reactions[id];
    else if (idea && !based_on_ad_id && !reactions[id] && reactions[idea]) reactions[id] = reactions[idea];
  }
  return { reactions, ideaOf, order: Object.fromEntries(ideas.map((c, i) => [c.id, i])), minds: Object.fromEntries(groups.map((g) => [g.id, mindOf(g.brief)])) };
}

export async function adBrand(brand: Row<"brands"> | null): Promise<AdBrand> {
  const card = brand?.card && typeof brand.card === "object" && !Array.isArray(brand.card) ? brand.card : null;
  const logoId = typeof card?.logoAssetId === "string" ? card.logoAssetId : null;
  const logo = logoId ? (await serviceDb().from("brand_assets").select("storage_path").eq("id", logoId).maybeSingle()).data : null;
  let host: string | null = null;
  try { host = brand?.url ? new URL(brand.url).hostname.replace(/^www\./, "") : null; } catch { /* an address we cannot read is left out */ }
  return { name: brand?.name || "Your brand", host, color: brandColor(brand?.card), avatarUrl: await signedUrl(logo?.storage_path ?? null) };
}

/** Progress lines of a campaign or an ad, oldest first. */
export async function loadEvents(workspaceId: string, type: "campaign" | "ad", id: string): Promise<Row<"progress_events">[]> {
  const rows = must(await serviceDb().from("progress_events").select("*").eq("workspace_id", workspaceId).eq("subject_type", type).eq("subject_id", id).order("id", { ascending: false }).limit(300));
  return rows.reverse();
}

/** The same request as a general chatbot would answer it, for the side by side. */
export interface Plain { status: "none" | "running" | "ready" | "failed"; request: string | null; headline: string | null; body: string | null; button: string | null; imageUrl: string | null; error: string | null }
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);
export async function loadPlain(campaignId: string): Promise<Plain> {
  const { campaign } = await requireCampaign(campaignId);
  const saved = campaign.compare_generic && typeof campaign.compare_generic === "object" && !Array.isArray(campaign.compare_generic) ? campaign.compare_generic : {};
  const status = text(saved.status);
  return {
    status: status === "running" || status === "ready" || status === "failed" ? status : "none", request: text(saved.request) ?? campaign.request_text, headline: text(saved.headline), body: text(saved.body), button: text(saved.button),
    imageUrl: await signedUrl(text(saved.imagePath)), error: text(saved.error),
  };
}

export type { Platform };
