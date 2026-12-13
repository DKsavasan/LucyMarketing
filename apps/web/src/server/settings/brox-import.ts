import "server-only";
import { createHash } from "node:crypto";
import type { BroxItemResult, BroxStudy, ConceptDraft, AdCopy } from "@marketone/core";
import { parseBroxImport } from "@marketone/integrations";
import { must, ok, serviceDb } from "@/server/db.ts";
import { UserError } from "@/server/errors.ts";
import { stableId } from "@/server/generation/ids.ts";
import { enqueueMemory } from "@/server/outbox.ts";
import { csvLine } from "@/server/results/csv.ts";
import { asJson, groupBy } from "@/server/results/util.ts";

type Target = { id: string; groupId: string; round: 1 | 2; names: string[] };
export interface BroxImported { studies: number; matched: number; unmatched: string[]; caveats: string[] }

/** Everything in one campaign a result could be about: finished ads, and ideas from the first round. */
async function targetsIn(workspaceId: string, campaignId: string): Promise<Target[]> {
  const db = serviceDb(), mine = { workspace_id: workspaceId, campaign_id: campaignId };
  const [ads, concepts] = await Promise.all([db.from("ads").select("id, group_id, name, copy").match(mine).then(must), db.from("concepts").select("id, group_id, draft").match(mine).then(must)]);
  return [
    ...ads.map((a): Target => ({ id: a.id, groupId: a.group_id, round: 2, names: [a.name, (a.copy as AdCopy | null)?.overlay?.headline ?? ""] })),
    ...concepts.map((c): Target => ({ id: c.id, groupId: c.group_id, round: 1, names: [(c.draft as ConceptDraft | null)?.hook ?? ""] })),
  ];
}

const plain = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
/** By id first. A name only counts when it points at exactly one ad. */
function find(itemId: string, targets: Target[]): Target | null {
  const exact = targets.find((t) => t.id === itemId.trim().toLowerCase());
  if (exact) return exact;
  const key = plain(itemId);
  for (const round of [2, 1] as const) { const named = targets.filter((t) => t.round === round && t.names.some((n) => n && plain(n) === key)); if (named.length === 1) return named[0]!; }
  return null;
}

/** Saves a results file from Brox as finished audience tests of one campaign. The same file twice changes nothing. */
export async function importBrox(i: { workspaceId: string; campaignId: string; text: string }): Promise<BroxImported> {
  const db = serviceDb(), study = parseBroxImport(i.text), targets = await targetsIn(i.workspaceId, i.campaignId);
  const brand = must(await db.from("campaigns").select("brand_id").eq("id", i.campaignId).eq("workspace_id", i.workspaceId).maybeSingle()).brand_id;
  const found = study.items.map((item) => ({ item, target: find(item.itemId, targets) })), known = found.flatMap((f) => (f.target ? [{ item: f.item, target: f.target }] : []));
  if (known.length === 0) throw new UserError("None of the ads in that file are in this campaign. Download the list of ads for this campaign and use its ids.", "file");
  const file = createHash("sha256").update(i.text).digest("hex").slice(0, 16), now = new Date().toISOString(), parts = [...groupBy(known, (k) => `${k.target.groupId}|${k.target.round}`).values()];

  for (const part of parts) {
    const { groupId, round } = part[0]!.target, id = stableId("brox-import", i.campaignId, groupId, round, file);
    // Ranks run over the whole file, so each audience gets its own
    const items = [...part].sort((a, b) => a.item.rank - b.item.rank).map((p, n): BroxItemResult => ({ ...p.item, itemId: p.target.id, rank: n + 1 }));
    const ids = new Map(part.map((p) => [p.item.itemId, p.target.id]));
    const result: BroxStudy = { ...study, round, items, twinAnswers: study.twinAnswers.flatMap((a) => (ids.has(a.itemId) ? [{ ...a, itemId: ids.get(a.itemId)! }] : [])) };
    ok(await db.from("brox_studies").upsert({ id, workspace_id: i.workspaceId, campaign_id: i.campaignId, group_id: groupId, round, adapter: "brox_demo_import", external_study_id: study.studyId, status: "complete", progress: 1, input: asJson({ imported: true, file }), result: asJson(result), completed_at: now, error: null }, { onConflict: "id" }));
    ok(await db.from("judge_scores").upsert(items.map((item) => ({
      id: stableId("score", id, item.itemId), workspace_id: i.workspaceId, study_id: id, campaign_id: i.campaignId, group_id: groupId, concept_id: round === 1 ? item.itemId : null, ad_id: round === 2 ? item.itemId : null, round,
      rank: item.rank, score: item.score, confidence: study.confidence.overall, result: asJson(item), adapter: "brox_demo_import",
    })), { onConflict: "id" }));
    if (round === 2) await rescore(groupId, items);
    const words = (kind: "objection" | "phrase", list: string[]) => [...new Set(list.map((t) => t.trim()).filter((t) => t.length > 3 && t.length <= 240))].slice(0, 8).map((text) => ({ workspace_id: i.workspaceId, brand_id: brand, kind, text, source_type: "twin", simulated: false }));
    const said = [...words("objection", items.flatMap((x) => x.objections)), ...words("phrase", items.flatMap((x) => x.phrases))];
    if (said.length) ok(await db.from("phrases").upsert(said, { onConflict: "brand_id,text", ignoreDuplicates: true }));
    await enqueueMemory([{ workspaceId: i.workspaceId, kind: "brox_run", idempotencyKey: `brox_run:${id}`, payload: {
      studyId: id, round, adapter: "brox_demo_import", groupId, campaignId: i.campaignId,
      items: items.map((x) => ({ targetId: x.itemId, targetType: round === 1 ? "concept" : "ad", rank: x.rank, score: x.score, confidence: study.confidence.overall, reasons: x.topReasons, objections: x.objections, feelings: x.feelings })),
    } }]);
  }
  return { studies: parts.length, matched: known.length, unmatched: found.filter((f) => !f.target).map((f) => f.item.itemId.slice(0, 80)).slice(0, 10), caveats: study.confidence.caveats };
}

/** The ads that were picked keep running; only their scores and order change. */
async function rescore(groupId: string, items: BroxItemResult[]): Promise<void> {
  const db = serviceDb(), picked = new Set(must(await db.from("ads").select("id").eq("group_id", groupId).not("judge_rank", "is", null).in("id", items.map((x) => x.itemId))).map((a) => a.id));
  let place = 0;
  for (const item of items) ok(await db.from("ads").update({ judge_score: item.score, tested: null, ...(picked.has(item.itemId) ? { judge_rank: ++place } : {}) }).eq("id", item.itemId).eq("group_id", groupId));
}

/** What to send to Brox: one row per finished ad, with the id the results have to come back under. */
export async function broxSheet(i: { workspaceId: string; campaignId: string }): Promise<string> {
  const db = serviceDb(), mine = { workspace_id: i.workspaceId, campaign_id: i.campaignId };
  const [ads, groups] = await Promise.all([db.from("ads").select("id, group_id, name, format, copy, status").match(mine).in("status", ["ready", "approved", "runner_up"]).order("group_id").order("created_at").then(must), db.from("audience_groups").select("id, name").match(mine).then(must)]);
  return [["ad_id", "audience", "name", "format", "headline", "body", "button"], ...ads.map((a) => {
    const copy = a.copy as AdCopy | null, first = copy ? Object.values(copy.platforms)[0] : null;
    return [a.id, groups.find((g) => g.id === a.group_id)?.name ?? "", a.name, a.format, copy?.overlay?.headline ?? first?.headline ?? "", first?.body ?? "", first?.button ?? ""];
  })].map(csvLine).join("");
}
