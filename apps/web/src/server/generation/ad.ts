import "server-only";
import { TraitTagLlm, traitsFromLlm, type AdCopy, type AdFormat, type ConceptDraft, type VisualSpec } from "@marketone/core";
import { must, ok, type Row } from "@marketone/core/db";
import { progress } from "@/server/progress.ts";
import { assetPlan } from "./aspects.ts";
import { embed } from "./concepts.ts";
import type { GenContext, GenDeps } from "./context.ts";
import { copyOf, writeCopy } from "./copy.ts";
import { adAsText, checkAd, checkWords, inventedFigures, pictures as readPictures, saveVerdict, scriptOf, type Check, type Grade, type Part } from "./critic.ts";
import { writeScript } from "./film.ts";
import { adConcept, callCtx, describeLook, findReferences, writeSpec } from "./look.ts";
import * as m from "./material.ts";
import { ADD_PHOTO } from "./photos.ts";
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
  const { unseen } = spec.value;
  return { ok: true, setup: spec.value, notice: drafts.notice ?? (unseen ? `We have no photo of ${unseen}, so this picture leaves it out. ${ADD_PHOTO}` : null) };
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
const noPictures: PictureSetup = { version: 1, masters: [], positions: 0, hasPhotos: false, unseen: null, ownOnly: false, retries: 0, waitSeconds: 0 };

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
  // Once is enough here: the finished ad is read again by the better model, and what is still wrong is put right there
  for (; used < Math.min(1, o.retries); used++) {
    const seen = await l.go(`words:${used}:check`, async (ctx) => brief(l, await checkWords(l.deps, ctx, l.adId), used));
    if (!seen.ok || seen.value.grade === "pass") break;
    const redone = await redoWords(l, `words:${used}`, seen.value.redo.length ? seen.value.redo : ["words"], seen.value.note);
    if (!redone.ok) break;
  }
  return { ok: true, retriesLeft: o.retries - used, used };
}

interface Brief { grade: Grade; redo: Part[]; hard: Part[]; note: string; untrue: string[]; unproven: string[] }
async function brief(l: Line, c: Check, retries: number): Promise<Brief> {
  await usePrompts(l.deps, l.adId, [c.version]);
  await saveVerdict(l.deps, l.adId, c, retries);
  return { grade: c.grade, redo: c.redo, hard: c.hard, note: c.note.slice(0, 4000), untrue: c.untrue.slice(0, 10), unproven: c.unproven.slice(0, 5) };
}
async function redoWords(l: Line, id: string, redo: Part[], note: string): Promise<Attempt<null>> {
  const jobs = [
    ...(redo.includes("words") ? [() => l.go(`${id}:copy`, async (ctx: GenContext) => { await usePrompts(l.deps, l.adId, await writeCopy(l.deps, ctx, l.adId, { note })); return null; })] : []),
    ...(redo.includes("script") ? [() => l.go(`${id}:script`, async (ctx: GenContext) => { await usePrompts(l.deps, l.adId, [await writeScript(l.deps, ctx, l.adId, { note })]); return null; })] : []),
  ];
  const done = await l.steps.parallel(jobs);
  return done.find((d) => !d.ok) ?? { ok: true, value: null };
}

/** What an ad that went through with a question mark tells the owner: the exact words to look at, or the part of the picture. */
function lookAt(b: Brief): string | null {
  if (b.unproven.length) return `Check ${b.unproven.map((x) => `"${x.replace(/[.\s]+$/, "")}"`).join(" and ")} before you approve this ad. Nothing we know about your brand says so.`;
  return b.redo.includes("picture") ? "The picture may still have a small mistake in it. Look closely before you approve it, or try the picture again." : null;
}

/**
 * Draws the finished files and has them checked by someone who sees the picture. Only the part with a fault is made again: a hard fault as often as
 * the settings allow, anything else once. What is left after that stops the ad only when the words are untrue. A picture that shows another product
 * after one more try gives way to the brand's own photo, or to a plain ground when there is none: each try costs as much as the picture itself.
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
  let wordsLeft = i.retriesLeft, pictureLeft = i.keepPicture || !drawn ? 0 : Math.min(o.retries, 1), notice: string | null = null, last: Brief | null = null;
  let polishWords = i.used === 0, polishPicture = true;
  /** A version that was true but plain. If trying to make it stronger makes it untrue, this one comes back. */
  let safe: WordsKept | null = null, before: string[] = [];
  for (let n = 0; ; n++) {
    const files = await compose(`compose:${n}`, n === 0);
    if (!files.ok) return { grade: "fail", plain: files.plain, notice };
    const seen = await l.go(`${tag}check:${n}`, async (ctx) => brief(l, await checkAd(l.deps, ctx, l.adId, { approved: i.approved }), i.used + n));
    if (!seen.ok) {
      // The checker is away. Prices and figures are compared without it, and the owner is asked to read the rest
      const sums = await l.go(`${tag}check:${n}:figures`, (ctx) => inventedFigures(l.deps, ctx, l.adId, i.approved));
      return sums.ok && !sums.value.length ? { grade: "weak", plain: null, notice: notice ?? "We could not check this ad just now. Read it closely before you approve it." } : { grade: "fail", plain: seen.plain, notice };
    }
    last = seen.value;
    if (last.grade === "pass") break;
    const { hard, redo, note } = last, wrongWords = hard.some((r) => r !== "picture"), wrongPicture = hard.includes("picture");
    const wantsPicture = redo.includes("picture") && pictureLeft > 0 && (wrongPicture || polishPicture);
    // A claim that comes back word for word after a rewrite comes back again
    const stuck = last.untrue.length > 0 && last.untrue.every((x) => before.includes(x));
    const wantsWords = redo.some((r) => r !== "picture") && wordsLeft > 0 && (wrongWords || polishWords) && !stuck;
    if (!wantsPicture && !wantsWords) break;
    if (last.grade === "weak" && wantsWords && !redo.includes("picture")) {
      const kept = await l.go(`${tag}keep:${n}`, async (): Promise<WordsKept> => must(await l.deps.db.from("ads").select("name, copy, video_script, critic, fact_ids").eq("id", l.adId).single()));
      if (kept.ok) safe = kept.value;
    }
    const tasks: (() => Promise<unknown>)[] = [];
    if (wantsWords) { wordsLeft--; polishWords = false; before = last.untrue; tasks.push(() => redoWords(l, `${tag}fix:${n}`, redo, note)); }
    if (wantsPicture) { pictureLeft--; polishPicture = false; tasks.push(() => drawFinals(l, o, { round: n + 1, note })); }
    await l.steps.parallel(tasks);
  }
  let grade: Grade = last.grade;
  const untrue = last.hard.some((r) => r !== "picture"), changed = last.hard.includes("picture") && !i.keepPicture;
  if (!untrue && i.keepPicture && grade === "fail") grade = "weak";
  if (untrue && safe) {
    const back = safe;
    const restored = await l.go(`${tag}restore`, async () => { ok(await l.deps.db.from("ads").update(back as never).eq("id", l.adId)); return null; });
    if (restored.ok && (await compose("compose:restored", false)).ok) grade = "weak";
  } else if (!untrue && changed && !i.owner) {
    const cleared = await l.go(`${tag}own:clear`, async () => { await rejectAll(l.deps, l.adId); return null; });
    const own = cleared.ok ? await ownPhotos(l, o, null, "changed") : null;
    if (!own?.ok || !(await compose("compose:own", false)).ok) return { grade: "fail", plain: "The picture did not show your product as it is, so we left this ad out.", notice };
    // What stands there now cannot show the wrong product, and the words were fine, so nobody has to look again
    const wordsFine = last.redo.every((r) => r === "picture");
    await l.go(`${tag}own:pass`, async () => { await clearPicture(l.deps, l.adId, wordsFine); return null; });
    grade = wordsFine ? "pass" : "weak";
    notice = [own.notice, wordsFine ? null : lookAt({ ...last, redo: [] })].filter(Boolean).join(" ") || null;
  } else if (grade === "weak") notice = lookAt(last);
  return { grade, plain: grade === "fail" ? "It did not pass our own checks, so we left it out." : null, notice };
}
/** The verdict was about a picture that is no longer there. */
async function clearPicture(deps: GenDeps, adId: string, wordsFine: boolean): Promise<void> {
  const { critic } = must(await deps.db.from("ads").select("critic").eq("id", adId).single());
  if (critic && typeof critic === "object" && !Array.isArray(critic)) ok(await deps.db.from("ads").update({ critic: asJson({ ...critic, pass: wordsFine, visual: null, ...(wordsFine ? { note: "" } : {}) }) }).eq("id", adId));
}
type WordsKept = Pick<Row<"ads">, "name" | "copy" | "video_script" | "critic" | "fact_ids">;

async function rejectAll(deps: GenDeps, adId: string): Promise<void> {
  const rows = ok(await deps.db.from("assets").select("id").eq("ad_id", adId).eq("kind", "raw_image").lt("position", 100)) ?? [];
  await mark(deps, rows.map((r) => r.id), { rejected: true });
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
