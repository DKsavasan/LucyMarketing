import "server-only";
import { AdTraits, type AdCopy, type ConceptDraft, type LineagePayload, type VisualSpec } from "@marketone/core";
import { must, ok, type Json, type Row } from "@marketone/core/db";
import { enqueueMemory } from "@/server/outbox.ts";
import { groupOf, type GenContext, type GenDeps } from "./context.ts";
import { shortHash } from "./ids.ts";

/** ads.prompt_versions: which version of each prompt made this ad. */
export type PromptVersions = Record<string, number>;

/** Text and pictures finish side by side, so the write only counts when nobody changed the row in between. */
export async function addPromptVersions(deps: GenDeps, adId: string, used: { templateKey: string; version: number }[]): Promise<void> {
  const mine = Object.fromEntries(used.map((u) => [u.templateKey, u.version]));
  for (let i = 0; i < 8; i++) {
    const ad = must(await deps.db.from("ads").select("prompt_versions, updated_at").eq("id", adId).single());
    const had = ad.prompt_versions as PromptVersions;
    if (Object.entries(mine).every(([k, v]) => had[k] === v)) return;
    const saved = ok(await deps.db.from("ads").update({ prompt_versions: { ...had, ...mine } }).eq("id", adId).eq("updated_at", ad.updated_at).select("id")) ?? [];
    if (saved.length) return;
    await new Promise((r) => setTimeout(r, 20 + Math.random() * 60));
  }
}

/** What the sameness check and later searches compare: the idea in words, not the platform versions of it. */
export const adText = (concept: Pick<ConceptDraft, "hook" | "offer" | "visualIdea"> | null, copy: AdCopy | null): string =>
  [concept?.hook ?? copy?.overlay.headline, concept?.offer, concept?.visualIdea].filter(Boolean).join(". ");

export const toVector = (v: number[]): string => `[${v.join(",")}]`;
export const fromVector = (v: unknown): number[] | null => (typeof v === "string" ? (JSON.parse(v) as number[]) : Array.isArray(v) ? (v as number[]) : null);

/** The whole recipe of an ad, sent to the memory graph. Sending the same recipe twice changes nothing. */
export async function recordLineage(deps: GenDeps, ctx: GenContext, adId: string): Promise<void> {
  const payload = await lineagePayload(deps, ctx, adId);
  if (!payload) return;
  await enqueueMemory([{ workspaceId: ctx.workspace.id, kind: "lineage", payload, idempotencyKey: `lineage:${adId}:${shortHash(payload)}` }]);
}

export async function lineagePayload(deps: GenDeps, ctx: GenContext, adId: string): Promise<LineagePayload | null> {
  const ad = must(await deps.db.from("ads").select("*").eq("id", adId).single());
  const traits = AdTraits.safeParse(ad.traits);
  if (!traits.success) return null;
  const [conceptRow, assets, refs, facts] = await Promise.all([
    ad.concept_id ? deps.db.from("concepts").select("*").eq("id", ad.concept_id).maybeSingle().then(ok) : null,
    deps.db.from("assets").select("*").eq("ad_id", adId).eq("status", "ready").not("model_id", "is", null).order("created_at").then(ok),
    deps.db.from("design_references").select("*").or(`ad_id.eq.${adId}${ad.concept_id ? `,concept_id.eq.${ad.concept_id}` : ""}`).then(ok),
    ad.fact_ids.length ? deps.db.from("facts").select("id, text, source_url").in("id", ad.fact_ids).then(ok) : [],
  ]);
  const draft = (conceptRow?.draft ?? null) as unknown as ConceptDraft | null;
  const copy = ad.copy as unknown as AdCopy | null;
  const group = groupOf(ctx, ad.group_id);
  const framework = ctx.frameworks.find((f) => f.key === traits.data.framework);
  const phrases = [...new Set([draft?.buyerPhrase ? `phrase|${draft.buyerPhrase}` : "", draft?.answersObjection ? `objection|${draft.answersObjection}` : ""].filter(Boolean))].map((p) => { const [kind = "phrase", text = ""] = p.split("|"); return { kind, text }; });
  return {
    adId, campaignId: ad.campaign_id, groupId: ad.group_id, brandId: ad.brand_id, version: ad.version,
    campaign: { name: ctx.campaign.name, goal: ctx.plan.goal }, group: { name: group.row.name, description: group.row.description },
    concept: { id: conceptRow?.id ?? adId, angle: draft?.angle ?? traits.data.angle, hook: draft?.hook ?? copy?.overlay.headline ?? ad.name, offer: draft?.offer ?? "", visualIdea: draft?.visualIdea ?? (ad.visual_spec as unknown as VisualSpec | null)?.scene ?? "", explores: ad.explores },
    traits: traits.data, framework: { key: traits.data.framework, name: framework?.name ?? traits.data.framework, version: framework?.version ?? 1 },
    facts: (facts ?? []).map((f) => ({ id: f.id, text: f.text, sourceUrl: f.source_url })), phrases,
    references: uniqueBy(refs ?? [], (r) => r.reference_id).map((r) => ({ id: r.reference_id, title: r.title, takeaway: r.takeaway })),
    prompts: Object.entries(ad.prompt_versions as PromptVersions).map(([templateKey, version]) => ({ templateKey, version })),
    assets: (assets ?? []).map((a) => ({ id: a.id, kind: a.kind, aspect: a.aspect, modelId: a.model_id ?? "", seed: a.seed, costUsd: Number(a.cost_usd), prompt: a.prompt ?? "" })),
    basedOnAdId: ad.based_on_ad_id,
  };
}

export function uniqueBy<T>(rows: readonly T[], key: (row: T) => string): T[] {
  const seen = new Set<string>();
  return rows.filter((r) => { const k = key(r); if (seen.has(k)) return false; seen.add(k); return true; });
}

/** ad_edits rows with this field hold what an edit says about the owner's taste. Screens leave them out. */
export const TASTE = "voice";
export const asJson = (v: unknown): NonNullable<Json> => v as NonNullable<Json>;
export type AdRow = Row<"ads">;
