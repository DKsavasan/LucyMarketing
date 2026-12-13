import "server-only";
import { conceptSheet, copyFromLlm, CopyLlm, hooksFromLlm, HookRewriteLlm, isLocked, pickShortened, ShortenLlm, type AdCopy, type Platform, type VisualSpec } from "@marketone/core";
import { must, ok, type Row } from "@marketone/core/db";
import { groupOf, type GenContext, type GenDeps } from "./context.ts";
import { cleanCopy, withoutLabels } from "./labels.ts";
import { applyLimits, cutToFit, type TooLong } from "./limits.ts";
import { adConcept, callCtx, describeLook, pictureCount, testOf, type PromptUse } from "./look.ts";
import * as m from "./material.ts";
import { asJson } from "./record.ts";

export type SavedCopy = AdCopy & { frames?: { headline: string; sub: string | null }[] };
export const copyOf = (ad: Pick<Row<"ads">, "copy">): SavedCopy => { if (!ad.copy) throw new Error("This ad has no text yet"); return ad.copy as unknown as SavedCopy; };
export const withFrames = (copy: AdCopy, from: SavedCopy | null): SavedCopy => ({ ...copy, ...(from?.frames ? { frames: from.frames } : {}) });

const displayUrl = (ctx: GenContext): string | null => { try { return new URL(ctx.plan.landingUrl ?? ctx.brand.brand.url ?? "").hostname.replace(/^www\./, ""); } catch { return null; } };

/** Writes the text for every platform this ad can run on, inside each platform's limits. */
export async function writeCopy(deps: GenDeps, ctx: GenContext, adId: string, o: { note?: string | null } = {}): Promise<PromptUse[]> {
  const { ad, concept, conceptId, groupId } = await adConcept(deps, adId);
  if (ad.copy && !o.note) return [];
  const platforms = m.targetPlatforms(ctx, concept.format);
  const group = groupOf(ctx, groupId);
  const shared = m.shared(ctx);
  const spec = ad.visual_spec as unknown as VisualSpec | null;
  const r = await deps.ai.llm.object({
    task: "copy", promptKey: "copy", schema: CopyLlm, schemaName: "CopyLlm", cacheable: shared.cacheable, ctx: callCtx(ctx, adId),
    vars: {
      ...shared.vars, language: m.languageOf(ctx, group), concept: conceptSheet(concept, shared.facts), campaign: m.campaignText(ctx), audience: m.audienceText(group), phrases: m.phrasesFor(ctx, group).text, platforms: m.platformText(ctx, concept.format), banned: m.bannedText(ctx),
      visual: spec ? `${describeLook(spec)} Layout of the words: ${spec.overlay.template.replace(/_/g, " ")}.` : concept.visualIdea, format: ad.format, frameCount: String(ad.format === "carousel" ? pictureCount(ctx, "carousel") : 0),
      mustMention: ctx.brand.settings.mustMention.join("; ") || "None.", testWords: m.testText(await testOf(deps, conceptId)), previous: o.note && ad.copy ? JSON.stringify(ad.copy) : "None.", note: o.note ?? "None.",
    },
  });
  const raw = copyFromLlm(r.object, { platforms, facts: shared.facts, brandName: ctx.brand.card.name, displayUrl: displayUrl(ctx) });
  const { frames: cards = [], ...words } = cleanCopy({ ...raw.copy, frames: raw.frames }), result = { ...raw, copy: words as AdCopy, frames: cards };
  const first = Object.values(result.copy.platforms)[0];
  // A platform the model left out borrows the closest text, which the limits below then fit
  for (const p of result.missing) result.copy.platforms[p] = first ? { ...first } : { headline: concept.hook, body: concept.offer, button: concept.button, brandName: ctx.brand.card.name, displayUrl: displayUrl(ctx) };
  if (!result.copy.overlay.headline) result.copy.overlay.headline = concept.hook;
  const next = keepLocked({ ...result.copy, ...(ad.format === "carousel" ? { frames: result.frames } : {}) }, ad.copy ? copyOf(ad) : null, ad.locks);
  const fitted = await fitCopy(deps, ctx, adId, next), saved = withFrames(fitted.copy, next);
  ok(await deps.db.from("ads").update({ copy: asJson(saved), name: nameFor(saved.overlay.headline), fact_ids: [...new Set([...concept.factIds, ...result.factIds])] }).eq("id", adId));
  return [r.promptVersion, ...(fitted.version ? [fitted.version] : [])];
}

/** Whatever the owner locked keeps its exact words through every rewrite. */
export function keepLocked(next: SavedCopy, before: SavedCopy | null, locks: readonly string[]): SavedCopy {
  if (!before || !locks.length) return next;
  const out = structuredClone(next);
  const hold = (path: string, to: object | undefined, from: object | undefined) => {
    if (to && from) for (const key of Object.keys({ ...from, ...to })) if (isLocked(`${path}.${key}`, locks)) (to as Record<string, unknown>)[key] = (from as Record<string, unknown>)[key] ?? null;
  };
  hold("overlay", out.overlay, before.overlay);
  out.frames?.forEach((frame, i) => hold(`frames.${i}`, frame, before.frames?.[i]));
  for (const p of Object.keys(out.platforms) as Platform[]) hold(`platforms.${p}`, out.platforms[p], before.platforms[p]);
  return out;
}

/** Rules first, then one short rewrite for anything too long, then a clean cut if even that does not fit. */
export async function fitCopy(deps: GenDeps, ctx: GenContext, adId: string | null, copy: AdCopy): Promise<{ copy: AdCopy; version: PromptUse | null; shortened: TooLong[] }> {
  const { copy: out, tooLong } = applyLimits(copy, ctx.rules, ctx.plan.goal);
  let version: PromptUse | null = null;
  await Promise.all(tooLong.map(async (t) => {
    const target = out.platforms[t.platform];
    if (!target) return;
    const shorter = await deps.ai.llm.object({
      task: "critic_fast", promptKey: "shorten", schema: ShortenLlm, schemaName: "ShortenLlm", ctx: callCtx(ctx, adId),
      vars: { text: t.text, limit: String(t.max), field: t.field, platform: ctx.platformRows.find((p) => p.key === t.platform)?.name ?? t.platform, mustKeep: [ctx.plan.promoted.title, ctx.plan.promoted.detail ?? "", ...ctx.brand.settings.mustMention].filter(Boolean).join("; ") },
    }).catch(() => null);
    if (shorter) version = shorter.promptVersion;
    target[t.field] = (shorter && pickShortened(shorter.object, t.max, t.measure)) ?? cutToFit(t.text, t.max, t.measure);
  }));
  return { copy: out, version, shortened: tooLong };
}

export interface NewHook { hook: string; overlay: string; hookType: string; factIds: string[]; why: string }
/** Other openings for an ad that otherwise stays as it is. */
export async function writeHooks(deps: GenDeps, ctx: GenContext, adId: string, o: { count: number; reason: string | null }): Promise<{ hooks: NewHook[]; version: PromptUse }> {
  const { ad, groupId, concept } = await adConcept(deps, adId);
  const group = groupOf(ctx, groupId);
  const shared = m.shared(ctx);
  const used = (ok(await deps.db.from("ads").select("copy").eq("group_id", groupId).not("copy", "is", null).limit(30)) ?? []).map((x) => openingOf(copyOf(x)).before);
  const r = await deps.ai.llm.object({
    task: "copy", promptKey: "hook_rewrite", schema: HookRewriteLlm, schemaName: "HookRewriteLlm", cacheable: shared.cacheable, ctx: callCtx(ctx, adId),
    vars: {
      ...shared.vars, count: String(o.count), language: m.languageOf(ctx, group), reason: o.reason ?? "The owner wants a different opening for this ad.", ad: JSON.stringify({ copy: copyOf(ad), idea: conceptSheet(concept, shared.facts) }), usedHooks: [...new Set([concept.hook, ...used])].map((h) => `- ${h}`).join("\n"),
      audience: m.audienceText(group), phrases: m.phrasesFor(ctx, group).text, platforms: m.platformText(ctx, concept.format), banned: m.bannedText(ctx),
    },
  });
  const hooks = hooksFromLlm(r.object, shared.facts).slice(0, o.count).map((h) => ({ ...h, hook: withoutLabels(h.hook), overlay: withoutLabels(h.overlay) }));
  if (!hooks.length) throw new Error("No new opening came back");
  return { hooks, version: r.promptVersion };
}

/** The first words people see on the picture. A carousel opens on its first card; its overlay is the offer on the last one. */
export const openingOf = (copy: SavedCopy): { path: string; before: string } => (copy.frames?.[0] ? { path: "frames.0.headline", before: copy.frames[0].headline } : { path: "overlay.headline", before: copy.overlay.headline });

/** Puts a new opening on the picture and at the top of each platform's text. Locked fields keep their words. Returns null when the opening on the picture stayed. */
export async function useHook(deps: GenDeps, ctx: GenContext, adId: string, hook: NewHook, locked: (path: string) => boolean): Promise<{ path: string; before: string; after: string } | null> {
  const ad = must(await deps.db.from("ads").select("*").eq("id", adId).single());
  const copy = copyOf(ad);
  const next = structuredClone(copy);
  const { path, before } = openingOf(copy), after = hook.overlay || hook.hook, changes = !locked(path) && before !== after;
  if (changes) (next.frames?.[0] ?? next.overlay).headline = after;
  for (const p of Object.keys(next.platforms) as Platform[]) {
    const t = next.platforms[p];
    if (!t) continue;
    // In feeds read as posts the title opens the ad; elsewhere the first line of the text does
    if (opensWithTitle(ctx, p)) { if (!locked(`platforms.${p}.headline`)) t.headline = hook.hook; }
    else if (!locked(`platforms.${p}.body`)) t.body = replaceOpening(t.body, hook.hook);
  }
  const fitted = await fitCopy(deps, ctx, adId, next);
  ok(await deps.db.from("ads").update({ copy: asJson(withFrames(fitted.copy, next)), fact_ids: [...new Set([...ad.fact_ids, ...hook.factIds])], ...(changes ? { name: nameFor(after) } : {}) }).eq("id", adId));
  return changes ? { path, before, after } : null;
}
const opensWithTitle = (ctx: GenContext, p: Platform) => { const style = ctx.platformRows.find((r) => r.key === p)?.feed_style; return style === "thread" || style === "story"; };
export function replaceOpening(body: string, hook: string): string {
  const rest = body.replace(/^(?:[^\n.!?]|[.!?](?!\s|$))*(?:[.!?](?=\s|$)|\n+|$)\s*/u, "");
  return rest.trim() ? `${/[.!?]$/.test(hook) ? hook : `${hook}.`} ${rest.trim()}` : hook;
}

export const nameFor = (text: string): string => { const t = text.replace(/\s+/g, " ").trim(); return t.length > 70 ? `${t.slice(0, 67).replace(/\s\S*$/, "")}...` : t || "Untitled ad"; };
