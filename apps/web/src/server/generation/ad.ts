import "server-only";
import { TraitTagLlm, traitsFromLlm, type AdCopy, type AdFormat, type ConceptDraft, type VisualSpec } from "@marketone/core";
import { must, ok, type Row } from "@marketone/core/db";
import { progress } from "@/server/progress.ts";
import { assetPlan } from "./aspects.ts";
import { embed } from "./concepts.ts";
import type { GenContext, GenDeps } from "./context.ts";
import { copyOf, writeCopy } from "./copy.ts";
import { adAsText, checkAd, checkWords, pictures as readPictures, saveVerdict, scriptOf, type Check, type Grade } from "./critic.ts";
import { writeScript } from "./film.ts";
import { adConcept, callCtx, describeLook, findReferences, writeSpec } from "./look.ts";
import * as m from "./material.ts";
import { drawDrafts, drawFinals, newest, ownPhotos, pictureSetup, mark, type PictureSetup } from "./pictures.ts";
import { adText, asJson, recordLineage, toVector } from "./record.ts";
import { composeImages } from "./render.ts";
import { line, pictureProgress, usePrompts, type Line } from "./run.ts";
import type { Attempt, Steps } from "./steps.ts";

export interface AdJob { campaignId: string; adId: string }
export interface Built { grade: Grade; plain: string | null; /** A video ad whose still and script are done, so its film can start. */ film: boolean }

/** Until the real text is written, the picture carries the idea's own opening line. */
export const firstWords = (c: ConceptDraft): AdCopy => ({ platforms: {}, overlay: { headline: c.hook, sub: null, price: null, button: null } });

type Looked = { ok: true; setup: PictureSetup; notice: string | null } | { ok: false; plain: string | null };
/** The first half of an ad: references, the written picture plan, and a first picture people can look at. */
export const lookAd = (deps: GenDeps, steps: Steps, job: AdJob): Promise<Looked> => look(line(deps, steps, job));

async function look(l: Line): Promise<Looked> {
  // References make the picture better but are never needed to finish it
  await l.go("references", async (ctx) => { const r = await findReferences(l.deps, ctx, l.adId); await usePrompts(l.deps, l.adId, [r.version]); return r.count; });
  const spec = await l.go("spec", async (ctx) => { await usePrompts(l.deps, l.adId, [await writeSpec(l.deps, ctx, l.adId)]); return pictureSetup(l.deps, ctx, l.adId); });
  if (!spec.ok) return { ok: false, plain: spec.plain };
  const drafts = await drawDrafts(l, spec.value);
  if (!drafts.ok) return { ok: false, plain: drafts.plain };
  await l.go("draft:show", async (ctx) => { await showDraft(l, ctx); return null; });
  return { ok: true, setup: spec.value, notice: drafts.notice };
}
async function showDraft(l: Line, ctx: GenContext): Promise<void> {
  const { ad, concept } = await adConcept(l.deps, l.adId);
  const done = ok(await l.deps.db.from("assets").select("id").eq("ad_id", l.adId).in("kind", ["image", "carousel_frame"]).eq("status", "ready").limit(1)) ?? [];
  if (done.length) return;
  const plan = assetPlan(ctx, concept.format);
  await composeImages(l.deps, ctx, l.adId, plan, { draft: true, only: plan.images.slice(0, 1).map((i) => i.aspect), words: firstWords(concept) });
  await pictureProgress(l.deps, ctx, l.adId, ad.name);
}

export type Opened = PictureSetup & { format: AdFormat };
const noPictures: PictureSetup = { version: 1, masters: [], positions: 0, hasPhotos: false, ownOnly: false, retries: 0, waitSeconds: 0 };

/** A whole ad, from its idea to a checked set of files. It succeeds or fails on its own. */
export async function buildAd(deps: GenDeps, steps: Steps, job: AdJob): Promise<Built> {
  const l = line(deps, steps, job);
  const opened = await l.go("open", async (ctx) => ({ format: (await adConcept(deps, job.adId)).ad.format as AdFormat, retries: ctx.settings.criticRetries }));
  if (!opened.ok) return failAd(l, opened.plain);
  const { format, retries } = opened.value;
  const seen: Looked = format === "text" ? { ok: true, setup: { ...noPictures, retries }, notice: null } : await look(l);
  if (!seen.ok) return failAd(l, seen.plain);
  const o: Opened = { ...seen.setup, format };

  // Text and the finished picture are made at the same time; neither needs the other
  const drawing = { notice: null as string | null };
  const [words] = await steps.parallel<Words | null>([() => settleWords(l, o), async () => { drawing.notice = (await drawFinals(l, o, { round: 0 })).notice; return null; }]);
  if (!words?.ok) return failAd(l, words?.plain ?? null);
  const checked = await finishAd(l, o, { retriesLeft: words.retriesLeft, used: words.used, approved: [] });
  if (checked.grade === "fail") return failAd(l, checked.plain);
  await wrapUp(l, { tag: "0", notice: checked.notice ?? seen.notice ?? drawing.notice });
  return { grade: checked.grade, plain: checked.plain, film: format === "video" };
}

type Words = { ok: true; retriesLeft: number; used: number } | { ok: false; plain: string };
/** Text for every platform, and the script for a film. A first quick check may send it back once; the rest of the tries are kept for the check of the finished ad. */
export async function settleWords(l: Line, o: Opened, i: { /** The text is already there and only needs checking. */ written?: boolean } = {}): Promise<Words> {
  const written = i.written ? [] : await l.steps.parallel<Attempt<null>>([
    () => l.go("copy", async (ctx) => { await usePrompts(l.deps, l.adId, await writeCopy(l.deps, ctx, l.adId)); return null; }),
    ...(o.format === "video" ? [() => l.go("script", async (ctx) => { await usePrompts(l.deps, l.adId, [await writeScript(l.deps, ctx, l.adId)]); return null; })] : []),
  ]);
  const broken = written.find((w) => !w.ok);
  if (broken && !broken.ok) return { ok: false, plain: broken.plain };
  let used = 0;
  for (; used < Math.min(1, o.retries); used++) {
    const seen = await l.go(`words:${used}:check`, async (ctx) => brief(l, await checkWords(l.deps, ctx, l.adId), used));
    if (!seen.ok) return { ok: false, plain: seen.plain };
    if (seen.value.grade === "pass") break;
    const redone = await redoWords(l, `words:${used}`, seen.value.redo.length ? seen.value.redo : ["words"], seen.value.note);
    if (!redone.ok) return { ok: false, plain: redone.plain };
  }
  return { ok: true, retriesLeft: o.retries - used, used };
}

interface Brief { grade: Grade; redo: Check["redo"]; note: string }
async function brief(l: Line, c: Check, retries: number): Promise<Brief> {
  await usePrompts(l.deps, l.adId, [c.version]);
  await saveVerdict(l.deps, l.adId, c, retries);
  return { grade: c.grade, redo: c.redo, note: c.note.slice(0, 4000) };
}
async function redoWords(l: Line, id: string, redo: Check["redo"], note: string): Promise<Attempt<null>> {
  const jobs = [
    ...(redo.includes("words") ? [() => l.go(`${id}:copy`, async (ctx: GenContext) => { await usePrompts(l.deps, l.adId, await writeCopy(l.deps, ctx, l.adId, { note })); return null; })] : []),
    ...(redo.includes("script") ? [() => l.go(`${id}:script`, async (ctx: GenContext) => { await usePrompts(l.deps, l.adId, [await writeScript(l.deps, ctx, l.adId, { note })]); return null; })] : []),
  ];
  const done = await l.steps.parallel(jobs);
  return done.find((d) => !d.ok) ?? { ok: true, value: null };
}

/**
 * Draws the finished files and has them checked by someone who sees the picture. Only the part that fails is made again.
 * After the last try, a picture that still changes the product gives way to the brand's own photo.
 */
export async function finishAd(l: Line, o: Opened, i: { retriesLeft: number; used: number; approved: string[]; tag?: string; keepPicture?: boolean; /** The owner asked for this picture, so a failed one is taken back instead of replaced. */ owner?: boolean }): Promise<{ grade: Grade; plain: string | null; notice: string | null }> {
  const tag = i.tag ?? "";
  const drawn = o.format !== "text";
  const compose = async (id: string, first: boolean): Promise<Attempt<null>> => !drawn ? { ok: true, value: null } : l.go(`${tag}${id}`, async (ctx) => {
    const { ad, concept } = await adConcept(l.deps, l.adId);
    await composeImages(l.deps, ctx, l.adId, assetPlan(ctx, concept.format));
    if (first) await pictureProgress(l.deps, ctx, l.adId, ad.name);
    return null;
  });
  let wordsLeft = i.retriesLeft, pictureLeft = i.keepPicture || !drawn ? 0 : o.retries, notice: string | null = null, last: Brief | null = null;
  /** A version that was true but plain. If trying to make it stronger makes it untrue, this one comes back. */
  let safe: WordsKept | null = null;
  for (let n = 0; ; n++) {
    const files = await compose(`compose:${n}`, n === 0);
    if (!files.ok) return { grade: "fail", plain: files.plain, notice };
    const seen = await l.go(`${tag}check:${n}`, async (ctx) => brief(l, await checkAd(l.deps, ctx, l.adId, { approved: i.approved }), i.used + n));
    if (!seen.ok) return { grade: "fail", plain: seen.plain, notice };
    last = seen.value;
    if (last.grade === "pass") break;
    const wantsPicture = last.redo.includes("picture") && pictureLeft > 0, wantsWords = last.redo.some((r) => r !== "picture") && wordsLeft > 0;
    if (!wantsPicture && !wantsWords) {
      // The words are fine and only the picture is wrong: a real photo settles it
      if (last.redo.includes("picture") && !last.redo.includes("words") && !last.redo.includes("script") && last.grade === "fail" && o.hasPhotos && !notice && !i.keepPicture && !i.owner) {
        const cleared = await l.go(`${tag}own:clear`, async () => { const a = await newest(l.deps, l.adId, 0, null); if (a) await rejectAll(l.deps, l.adId); return null; });
        const own = cleared.ok ? await ownPhotos(l, o, null, "changed") : null;
        if (own?.ok) { notice = own.notice; pictureLeft = 0; continue; }
      }
      break;
    }
    const note = last.note, redo = last.redo;
    if (last.grade === "weak" && wantsWords && !redo.includes("picture")) {
      const kept = await l.go(`${tag}keep:${n}`, async (): Promise<WordsKept> => must(await l.deps.db.from("ads").select("name, copy, video_script, critic, fact_ids").eq("id", l.adId).single()));
      if (kept.ok) safe = kept.value;
    }
    const tasks: (() => Promise<unknown>)[] = [];
    if (wantsWords) { wordsLeft--; tasks.push(() => redoWords(l, `${tag}fix:${n}`, redo, note)); }
    if (wantsPicture) { pictureLeft--; tasks.push(() => redoPicture(l, o, `${tag}fix:${n}`, n + 1, note)); }
    await l.steps.parallel(tasks);
  }
  if (last.grade === "fail" && safe && !last.redo.includes("picture")) {
    const back = safe;
    const restored = await l.go(`${tag}restore`, async () => { ok(await l.deps.db.from("ads").update(back as never).eq("id", l.adId)); return null; });
    if (restored.ok && (await compose("compose:restored", false)).ok) last = { ...last, grade: "weak" };
  }
  return { grade: last.grade, plain: plainOf(last), notice };
}
type WordsKept = Pick<Row<"ads">, "name" | "copy" | "video_script" | "critic" | "fact_ids">;
const plainOf = (b: Brief): string | null => (b.grade === "pass" ? null : b.grade === "weak" ? "Our checker finds this one less specific than the others." : "It did not pass our own checks, so we left it out.");

async function rejectAll(deps: GenDeps, adId: string): Promise<void> {
  const rows = ok(await deps.db.from("assets").select("id").eq("ad_id", adId).eq("kind", "raw_image").lt("position", 100)) ?? [];
  await mark(deps, rows.map((r) => r.id), { rejected: true });
}

/** A new plan and a new finished picture, with the checker's note. */
export async function redoPicture(l: Line, o: PictureSetup, id: string, round: number, note: string, keepLayout = false): Promise<void> {
  await l.go(`${id}:spec`, async (ctx) => { await usePrompts(l.deps, l.adId, [await writeSpec(l.deps, ctx, l.adId, { note, keepLayout })]); return null; });
  await drawFinals(l, o, { round, note });
}

/** Labels for learning, a fingerprint for the sameness check, and the full recipe for the memory of this brand. */
export async function wrapUp(l: Line, o: { tag: string; notice: string | null }): Promise<void> {
  await l.go(`wrap:${o.tag}:traits`, async (ctx) => {
    const { ad, concept } = await adConcept(l.deps, l.adId);
    const spec = ad.visual_spec as unknown as VisualSpec | null;
    const file = ok(await l.deps.db.from("assets").select("storage_path").eq("ad_id", l.adId).in("kind", ["image", "carousel_frame"]).eq("status", "ready").order("position").limit(1))?.[0]?.storage_path;
    const r = await l.deps.ai.llm.object({
      task: "trait_tag", promptKey: "trait_tag", schema: TraitTagLlm, schemaName: "TraitTagLlm", ctx: callCtx(ctx, l.adId), images: file ? await readPictures([file]) : undefined,
      vars: { ad: adAsText(ctx, ad), visual: spec ? describeLook(spec) : "No picture.", angles: m.angleLines(ctx) },
    });
    const script = scriptOf(ad);
    const traits = traitsFromLlm(r.object, { format: ad.format as AdFormat, framework: concept.frameworkKey, copy: copyOf(ad), lengthSeconds: script ? script.shots.reduce((s, x) => s + x.seconds, 0) : null });
    // The idea's own angle is what recall and planning are counted by
    ok(await l.deps.db.from("ads").update({ traits: asJson({ ...traits, angle: concept.angle || traits.angle }) }).eq("id", l.adId));
    await usePrompts(l.deps, l.adId, [r.promptVersion]);
    return null;
  });
  await l.go(`wrap:${o.tag}:save`, async (ctx) => {
    const { concept } = await adConcept(l.deps, l.adId);
    const ad = must(await l.deps.db.from("ads").select("copy").eq("id", l.adId).single());
    const vector = (await embed(l.deps, [adText({ ...concept, hook: copyOf(ad).overlay.headline }, null)]))?.[0];
    ok(await l.deps.db.from("ads").update({ error: o.notice, ...(vector ? { embedding: toVector(vector) } : {}) }).eq("id", l.adId));
    await recordLineage(l.deps, ctx, l.adId);
    return null;
  });
}

async function failAd(l: Line, plain: string | null): Promise<Built> {
  const message = plain ?? "This ad could not be finished.";
  await l.go("failed", async (ctx) => {
    const ad = must(await l.deps.db.from("ads").update({ status: "failed", error: message }).eq("id", l.adId).select("name").single());
    await progress({ workspaceId: ctx.workspace.id, subject: { type: "campaign", id: ctx.campaign.id }, step: `ad:${l.adId}`, label: `"${ad.name}" was left out`, status: "info", detail: { adId: l.adId, message } });
    return null;
  });
  return { grade: "fail", plain: message, film: false };
}
