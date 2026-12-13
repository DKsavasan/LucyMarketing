import "server-only";
import {
  ImagePromptLlm, ReferenceQueryLlm, referenceQueryFromLlm, referenceSheet, specFromLlm, conceptSheet, VisualSpecLlm, type AdFormat, type AspectRatio, type BroxItemResult, type ConceptDraft, type VisualSpec,
} from "@marketone/core";
import { must, ok, type Row } from "@marketone/core/db";
import type { DesignReference } from "@marketone/integrations";
import { assetPlan, captionText, coveredText } from "./aspects.ts";
import { groupOf, type GenContext, type GenDeps } from "./context.ts";
import { draftOf } from "./concepts.ts";
import { stableId } from "./ids.ts";
import * as m from "./material.ts";
import { subjectPhotos } from "./photos.ts";
import { asJson } from "./record.ts";

export interface PromptUse { templateKey: string; version: number }
export const callCtx = (ctx: GenContext, adId?: string | null) => ({ workspaceId: ctx.workspace.id, campaignId: ctx.campaign.id, adId: adId ?? null });

/** Finds three or so pieces of real design to learn from. Style only: the pictures themselves are never sent to an image model. */
export async function findReferences(deps: GenDeps, ctx: GenContext, adId: string): Promise<{ count: number; version: PromptUse | null }> {
  const { concept, conceptId, groupId } = await adConcept(deps, adId);
  const want = ctx.settings.references;
  const had = ok(await deps.db.from("design_references").select("id").eq("concept_id", conceptId)) ?? [];
  if (had.length || want === 0) return { count: had.length, version: null };
  const facets = await deps.ai.pano.facets(callCtx(ctx));
  const list = (v: string[]) => v.join(", ") || "None.";
  const r = await deps.ai.llm.object({
    task: "critic_fast", promptKey: "reference_query", schema: ReferenceQueryLlm, schemaName: "ReferenceQueryLlm", ctx: callCtx(ctx, adId),
    vars: {
      concept: `${conceptSheet(concept, m.factsFor(ctx))}\nExploring: ${concept.explores ? "yes" : "no"}\nFor: ${groupOf(ctx, groupId).brief.situation}`, designProfile: m.designText(ctx), format: concept.format,
      moodboard: ctx.brand.settings.moodboard.map((x) => `${x.title}: ${x.summary}`).join("\n") || "None.",
      categories: list(facets.categories), styles: list(facets.styles), colors: list(facets.colors), typography: list(facets.typography), moods: list(facets.moods), industries: list(facets.industries),
    },
  });
  const { searches, lookFor } = referenceQueryFromLlm(r.object, facets);
  const since = new Date(Date.now() - ctx.settings.referenceRestDays * 86_400_000).toISOString();
  const recent = new Set((ok(await deps.db.from("design_references").select("reference_id").eq("workspace_id", ctx.workspace.id).gte("created_at", since)) ?? []).map((x) => x.reference_id));
  const found: DesignReference[] = [];
  for (const search of searches) {
    for (const hit of await deps.ai.pano.search({ ...search, limit: 12, ctx: callCtx(ctx, adId) })) if (!found.some((f) => f.id === hit.id)) found.push(hit);
    if (found.filter((f) => !recent.has(f.id)).length >= want) break;
  }
  // Fresh ones first; a used one only fills a gap
  const picked = [...found.filter((f) => !recent.has(f.id)), ...found.filter((f) => recent.has(f.id))].slice(0, want);
  const described = await Promise.all(picked.map((p) => deps.ai.pano.describe(p.id, callCtx(ctx, adId)).catch(() => p)));
  if (described.length) ok(await deps.db.from("design_references").upsert(described.map((d) => ({
    id: stableId("reference", conceptId, d.id), workspace_id: ctx.workspace.id, campaign_id: ctx.campaign.id, concept_id: conceptId, ad_id: adId, reference_id: d.id, title: d.title, source_url: d.url, takeaway: d.takeaway ?? lookFor, detail: asJson({ ...d, lookFor }),
  })), { onConflict: "id" }));
  return { count: described.length, version: r.promptVersion };
}

/** The picture as a written plan: subject, place, light, camera, and where the words go. Saved on the ad with the frame list for carousels. */
export async function writeSpec(deps: GenDeps, ctx: GenContext, adId: string, o: { note?: string | null; keepLayout?: boolean } = {}): Promise<PromptUse | null> {
  const { concept, conceptId, groupId, ad } = await adConcept(deps, adId);
  if (ad.visual_spec && !o.note) return null;
  const rows = ok(await deps.db.from("design_references").select("*").eq("concept_id", conceptId).order("reference_id")) ?? [];
  const refs = referenceSheet(rows.map((r) => r.detail as unknown as DesignReference));
  const siblings = (ok(await deps.db.from("ads").select("visual_spec").eq("group_id", groupId).neq("id", adId).not("visual_spec", "is", null)) ?? []).map((u) => (u.visual_spec as unknown as VisualSpec).overlay.template);
  const before = ad.visual_spec as unknown as VisualSpec | null;
  const test = await testOf(deps, conceptId);
  const own = ctx.brand.settings.ownPhotosOnly ? "\nOnly the brand's own photos may be used." : "";
  const shared = m.shared(ctx);
  const r = await deps.ai.llm.object({
    task: "visual_spec", promptKey: "visual_spec", schema: VisualSpecLlm, schemaName: "VisualSpecLlm", cacheable: shared.cacheable, ctx: callCtx(ctx, adId),
    vars: {
      brandContext: shared.vars.brandContext, brandColors: ctx.brand.card.colors.map((c) => `${c.hex} ${c.role}`).join(", ") || "None.", concept: conceptSheet(concept, shared.facts), audience: m.audienceText(groupOf(ctx, groupId)), designProfile: m.designText(ctx),
      productPhotos: m.photoText(subjectPhotos(ctx, `${concept.visualIdea} ${concept.offer}`)) + own, people: m.peopleText(ctx), references: refs.text, format: ad.format, aspect: assetPlan(ctx, concept.format).images.map((x) => x.aspect).join(", ") || "1:1",
      platforms: [`${m.targetPlatforms(ctx, concept.format).join(", ")}.`, coveredText(ctx, assetPlan(ctx, concept.format).images)].filter(Boolean).join(" "), frameCount: String(pictureCount(ctx, ad.format)), usedTemplates: [...new Set(siblings)].join(", ") || "None.", feelings: test?.feelings.join(", ") || "None yet.", visualBans: m.visualBans(ctx),
      note: o.note ? `${o.note}${before ? `\nThe specification so far:\n${specText(before)}` : ""}` : "None.",
    },
  });
  const { spec, frames, takeaways } = specFromLlm(r.object, { brandColors: ctx.brand.card.colors.map((c) => c.hex), references: refs });
  const next = o.keepLayout && before ? { ...spec, overlay: before.overlay } : spec;
  ok(await deps.db.from("ads").update({ visual_spec: asJson({ ...next, frames: frames.length ? frames : specFrames(ad) }) }).eq("id", adId));
  await Promise.all(takeaways.map(async (t) => { const row = rows.find((x) => x.reference_id === t.referenceId); if (row) ok(await deps.db.from("design_references").update({ takeaway: t.takeaway }).eq("id", row.id)); }));
  return r.promptVersion;
}

/** How many photos an ad needs. A carousel ends on a card in the brand's colour, which needs none. */
export const pictureCount = (ctx: Pick<GenContext, "settings">, format: string): number => (format === "carousel" ? Math.max(2, ctx.settings.carouselFrames - 1) : 1);

/** The words the image model gets. The product stays exactly as photographed, and no text is ever drawn by the model. */
export async function writeImagePrompt(deps: GenDeps, ctx: GenContext, adId: string, o: { aspect: AspectRatio; position: number; photos: Row<"brand_assets">[]; note?: string | null; shot?: string }): Promise<{ prompt: string; negatives: string[]; altText: string; version: PromptUse }> {
  const ad = must(await deps.db.from("ads").select("visual_spec, format").eq("id", adId).single());
  const spec = ad.visual_spec as unknown as VisualSpec;
  const frame = o.shot ?? (ad.format === "carousel" ? specFrames(ad)[o.position] : undefined);
  const r = await deps.ai.llm.object({
    task: "critic_fast", promptKey: "image_prompt", schema: ImagePromptLlm, schemaName: "ImagePromptLlm", ctx: callCtx(ctx, adId),
    vars: {
      spec: o.shot ? worldText(spec) : specText(spec), productPhotos: `${m.photoText(o.photos)}${ctx.product ? `\nThe product is ${ctx.product.name}.` : ""}`, aspect: o.aspect, frame: frame ?? "A single picture.", people: m.peopleText(ctx), visualBans: m.visualBans(ctx), note: o.note ?? "None.",
      textZone: o.shot ? captionText(ctx, o.aspect, assetPlan(ctx, "video").videos) : [`${spec.overlay.textZone}, with the layout ${spec.overlay.template.replace(/_/g, " ")}.`, o.aspect === "9:16" ? coveredText(ctx, assetPlan(ctx, ad.format as AdFormat).images) : ""].filter(Boolean).join(" "),
    },
  });
  return { prompt: r.object.prompt, negatives: r.object.negatives, altText: r.object.altText, version: r.promptVersion };
}

export const specText = (s: VisualSpec): string => [
  `Subject: ${s.subject}`, `Scene: ${s.scene}`, `Composition: ${s.composition}`, `Focal point: ${s.focalPoint}`, `Light: ${s.lighting}`, `Camera: ${s.camera}`, `Mood: ${s.mood.join(", ")}`, `Palette: ${s.palette.map((p) => `${p.hex} ${p.role}`).join(", ")}`,
  `Layout of the words: ${s.overlay.template.replace(/_/g, " ")}, ${s.overlay.textZone}`, `Avoid: ${s.negatives.join(", ") || "nothing in particular"}`, `Finish: ${s.finish}`,
].join("\n");
/** What stays the same from shot to shot. What happens in a shot, and where the camera is, comes from the script; the still picture's own moment would win over it. */
const worldText = (s: VisualSpec): string => [
  "This describes another moment in the same place. Take the place, the objects, the light and the look from it. Take who holds the product, what it is doing and the camera only from this_frame.",
  `Subject: ${s.subject}`, `Place: ${s.scene}`, `Light: ${s.lighting}`, `Mood: ${s.mood.join(", ")}`, `Palette: ${s.palette.map((p) => `${p.hex} ${p.role}`).join(", ")}`, `Avoid: ${s.negatives.join(", ") || "nothing in particular"}`, `Finish: ${s.finish}`,
].join("\n");
/** What the picture shows, in words, for the audience test and for anyone who cannot see it. */
export const describeLook = (s: VisualSpec): string => [s.subject, s.scene, s.composition, `Light: ${s.lighting}`].map((x) => x.trim().replace(/\.$/, "")).filter(Boolean).join(". ") + ".";
export const specFrames = (ad: Pick<Row<"ads">, "visual_spec">): string[] => ((ad.visual_spec as { frames?: string[] } | null)?.frames ?? []).filter(Boolean);

export async function adConcept(deps: GenDeps, adId: string): Promise<{ ad: Row<"ads">; concept: ConceptDraft; conceptId: string; groupId: string }> {
  const ad = must(await deps.db.from("ads").select("*").eq("id", adId).single());
  const row = ad.concept_id ? ok(await deps.db.from("concepts").select("*").eq("id", ad.concept_id).maybeSingle()) : null;
  if (!row) throw new Error("This ad has lost the idea it was made from");
  return { ad, concept: draftOf(row), conceptId: row.id, groupId: ad.group_id };
}
/** The newest audience answers about an idea, or null before the first test. */
export async function testOf(deps: GenDeps, conceptId: string): Promise<BroxItemResult | null> {
  const row = ok(await deps.db.from("judge_scores").select("result").eq("concept_id", conceptId).eq("round", 1).order("created_at", { ascending: false }).limit(1))?.[0];
  return (row?.result ?? null) as unknown as BroxItemResult | null;
}
