import "server-only";
import type { AdCopy, ConceptDraft, LineageResponse } from "@marketone/core";
import { must, ok, type Db } from "@marketone/core/db";

/** The ad's recipe as a graph, built from our own rows. Used when the memory graph cannot answer. */
export async function localLineage(db: Db, adId: string): Promise<LineageResponse> {
  const ad = must(await db.from("ads").select("*").eq("id", adId).single());
  const [campaign, group, concept, assets, refs, facts, scores, outcomes] = await Promise.all([
    db.from("campaigns").select("id, name, goal").eq("id", ad.campaign_id).single().then(must), db.from("audience_groups").select("id, name, description").eq("id", ad.group_id).single().then(must),
    ad.concept_id ? db.from("concepts").select("*").eq("id", ad.concept_id).maybeSingle().then(ok) : null,
    db.from("assets").select("id, kind, aspect, model_id, seed, cost_usd, prompt").eq("ad_id", adId).eq("status", "ready").not("model_id", "is", null).then(ok),
    db.from("design_references").select("*").or(`ad_id.eq.${adId}${ad.concept_id ? `,concept_id.eq.${ad.concept_id}` : ""}`).then(ok),
    ad.fact_ids.length ? db.from("facts").select("id, kind, text, source_url").in("id", ad.fact_ids).then(ok) : [],
    db.from("judge_scores").select("id, round, rank, score, adapter").eq("ad_id", adId).then(ok), db.from("outcomes").select("id, platform, day, quality_index").eq("ad_id", adId).then(ok),
  ]);
  const nodes: LineageResponse["nodes"] = [], edges: LineageResponse["edges"] = [];
  const add = (id: string, label: string, title: string, detail: Record<string, unknown>, type: string, from = adId, flip = false) => {
    if (!nodes.some((n) => n.id === id)) nodes.push({ id, label, title, detail });
    if (id !== adId) edges.push(flip ? { from: id, to: from, type } : { from, to: id, type });
  };
  const draft = concept?.draft as unknown as ConceptDraft | null;
  add(adId, "Ad", (ad.copy as unknown as AdCopy | null)?.overlay.headline ?? ad.name, { format: ad.format, version: ad.version, createdAt: ad.created_at }, "");
  add(campaign.id, "Campaign", campaign.name, { goal: campaign.goal }, "PART_OF");
  add(group.id, "AudienceGroup", group.name, { description: group.description }, "FOR");
  if (concept && draft) {
    add(concept.id, "Concept", draft.hook, { angle: draft.angle, offer: draft.offer, explores: concept.explores }, "EXPRESSES");
    if (concept.framework_key) add(`framework:${concept.framework_key}`, "Framework", concept.framework_key.replace(/_/g, " "), {}, "USES", concept.id);
    if (draft.buyerPhrase) add(`phrase:${concept.id}`, "Phrase", draft.buyerPhrase, {}, "SPEAKS_WITH", concept.id);
    if (draft.answersObjection) add(`objection:${concept.id}`, "Objection", draft.answersObjection, {}, "ANSWERS", concept.id);
  }
  for (const f of facts ?? []) add(f.id, "Fact", f.text, { kind: f.kind, sourceUrl: f.source_url }, "STATES");
  for (const r of refs ?? []) add(`reference:${r.reference_id}`, "Reference", r.title, { takeaway: r.takeaway, url: r.source_url }, "INSPIRED_BY");
  for (const a of assets ?? []) add(a.id, "Asset", `${a.kind.replace(/_/g, " ")}${a.aspect ? ` ${a.aspect}` : ""}`, { model: a.model_id, seed: a.seed, costUsd: Number(a.cost_usd) }, "HAS_ASSET");
  for (const s of scores ?? []) add(s.id, "JudgeScore", `${Number(s.score).toFixed(1)} out of 5`, { round: s.round, rank: s.rank, simulated: s.adapter === "simulated" }, "JUDGED");
  for (const o of outcomes ?? []) add(o.id, "Outcome", `Day ${o.day}: ${Number(o.quality_index).toFixed(2)} times average`, { platform: o.platform }, "PERFORMED");
  if (ad.based_on_ad_id) add(ad.based_on_ad_id, "Ad", "Earlier version", {}, "BASED_ON");
  return { adId, branch: "demo", nodes, edges, commits: [] };
}
