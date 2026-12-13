import "server-only";
import { conceptSheet, graphemeLength, scriptFromLlm, VideoScriptLlm, type AspectRatio, type VideoScript, type VisualSpec } from "@marketone/core";
import { must, ok } from "@marketone/core/db";
import { assetPlan } from "./aspects.ts";
import { metaOf } from "./asset-meta.ts";
import { groupOf, type GenContext, type GenDeps } from "./context.ts";
import { checkAd, saveVerdict, scriptOf } from "./critic.ts";
import { seedFrom, stableId } from "./ids.ts";
import { wordsOf } from "./jobs.ts";
import { adConcept, callCtx, specText, writeImagePrompt, type PromptUse } from "./look.ts";
import { withoutLabels } from "./labels.ts";
import * as m from "./material.ts";
import { subjectPhotos } from "./photos.ts";
import { newest } from "./pictures.ts";
import { asJson } from "./record.ts";
import { composeVideo } from "./render.ts";
import { usePrompts, type Line } from "./run.ts";
import { GENERIC, outOfService, type Failure } from "./steps.ts";

/** Shots, voice and captions, written so the first two seconds carry the point. */
export async function writeScript(deps: GenDeps, ctx: GenContext, adId: string, o: { note?: string | null } = {}): Promise<PromptUse | null> {
  const { ad, concept, groupId } = await adConcept(deps, adId);
  if (ad.video_script && !o.note) return null;
  const group = groupOf(ctx, groupId);
  const shared = m.shared(ctx);
  const { maxVideoSeconds: seconds, maxShots } = ctx.settings;
  const r = await deps.ai.llm.object({
    task: "video_script", promptKey: "video_script", schema: VideoScriptLlm, schemaName: "VideoScriptLlm", cacheable: shared.cacheable, ctx: callCtx(ctx, adId),
    vars: {
      ...shared.vars, seconds: String(seconds), shotCount: String(maxShots), language: m.languageOf(ctx, group), concept: conceptSheet(concept, shared.facts), spec: ad.visual_spec ? specText(ad.visual_spec as unknown as VisualSpec) : concept.visualIdea, audience: m.audienceText(group), phrases: m.phrasesFor(ctx, group).text,
      platforms: m.platformText(ctx, concept.format), productPhotos: m.photoText(subjectPhotos(ctx, `${concept.visualIdea} ${concept.offer}`)), people: m.peopleText(ctx), banned: m.bannedText(ctx), note: o.note ? `${o.note}${ad.video_script ? `\nThe last script:\n${JSON.stringify(ad.video_script)}` : ""}` : "None.",
    },
  });
  const written = fitShots(scriptFromLlm(r.object, { maxSeconds: seconds }), maxShots);
  const script = { ...written, shots: written.shots.map((s) => ({ ...s, voiceover: s.voiceover && withoutLabels(s.voiceover), caption: s.caption && withoutLabels(s.caption) })) };
  ok(await deps.db.from("ads").update({ video_script: asJson(script) }).eq("id", adId));
  return r.promptVersion;
}

/** Video models start at three seconds, so shorter shots are rounded up and extra ones dropped. */
export function fitShots(s: VideoScript, maxShots: number): VideoScript {
  return { ...s, shots: s.shots.slice(0, maxShots).map((x) => ({ ...x, seconds: Math.max(3, Math.round(x.seconds)) })) };
}

export interface FilmResult { ok: boolean; notice: string | null }
interface FilmSetup { version: number; aspect: AspectRatio; aspects: AspectRatio[]; shots: { seconds: number; visual: string; motion: string }[]; voice: string; mood: string; language: string; imageWait: number; videoWait: number }

/** What the owner reads when there is no film: what went wrong, what they have instead, and that they can ask again. */
export const stillNotice = (f: Failure | null): string => (f?.kind === "budget" ? `${f.plain} This ad runs as a picture for now.`
  : f && outOfService(f.kind) ? "Videos cannot be made right now, so this ad runs as a picture for now. You can retry it later."
    : `The video could not be finished. ${f && f.plain !== GENERIC ? `${f.plain} ` : ""}This ad runs as a picture for now, and you can try the video again.`);

/** Turns the script into a film: a still per shot, movement, voice, music, then captions and an end card in the brand's look. */
export async function makeFilm(l: Line, o: { note?: string | null } = {}): Promise<FilmResult> {
  const setup = await l.go("film:open", async (ctx): Promise<FilmSetup & { done: boolean }> => {
    const { ad, concept, groupId } = await adConcept(l.deps, l.adId);
    const script = scriptOf(ad);
    if (!script) throw new Error("This ad has no script yet");
    const aspects = assetPlan(ctx, concept.format).videos.map((v) => v.aspect);
    const have = (ok(await l.deps.db.from("assets").select("id, params").eq("ad_id", l.adId).eq("kind", "video").eq("status", "ready")) ?? []).filter((v) => metaOf(v).version === ad.version);
    return {
      version: ad.version, aspects, aspect: aspects.includes("9:16") ? "9:16" : (aspects[0] ?? "9:16"), shots: script.shots.map(({ seconds, visual, motion }, i) => ({ seconds, motion, visual: i === 0 && script.hookFrame ? `${script.hookFrame} ${visual}` : visual })),
      voice: script.shots.map((s) => s.voiceover).filter(Boolean).join(" "), mood: `${script.musicMood}. Instrumental, no singing.`, language: groupOf(ctx, groupId).targeting.languages[0] ?? ctx.brand.card.languages[0] ?? "en",
      imageWait: ctx.settings.imageWaitSeconds, videoWait: ctx.settings.videoWaitSeconds, done: have.length >= aspects.length && aspects.length > 0 && !o.note,
    };
  });
  if (!setup.ok) return { ok: false, notice: stillNotice(setup) };
  const s = setup.value;
  if (s.done) return { ok: true, notice: null };
  const total = s.shots.reduce((sum, x) => sum + x.seconds, 0);

  let shots: string[] = [], note = o.note ?? null;
  const sound = l.steps.parallel<string | null>([
    async () => { if (graphemeLength(s.voice) < 3) return null; const id = stableId(l.adId, "voice", s.version); const r = await l.make("film:voice", async () => ({ assetId: id, kind: "audio", aspect: null, task: "voiceover", text: s.voice, extra: { language: s.language }, meta: { stage: "shot", attempt: s.version * 10 } }), s.imageWait); return r.ok ? id : null; },
    async () => { const id = stableId(l.adId, "music", s.version); const r = await l.make("film:music", async () => ({ assetId: id, kind: "music", aspect: null, task: "music", prompt: s.mood, durationSeconds: Math.max(5, total + 3), meta: { stage: "shot", attempt: s.version * 10 } }), s.imageWait); return r.ok ? id : null; },
  ]);
  for (let n = 0; n < 2; n++) {
    const made = await l.steps.parallel(s.shots.map((shot, i) => () => makeShot(l, s, shot, i, n, note)));
    const failed = made.find((r): r is Failure => !r.ok);
    if (failed) { await sound; return shots.length ? { ok: true, notice: null } : { ok: false, notice: stillNotice(failed) }; }
    const next = made.flatMap((r) => (r.ok ? [r.value.assetId] : []));
    const [voiceId, musicId] = await sound;
    const joined = await l.go(`film:${n}:join`, async (ctx) => {
      const { ad } = await adConcept(l.deps, l.adId);
      const rows = must(await l.deps.db.from("assets").select("*").in("id", [...next, voiceId, musicId].filter((x): x is string => !!x)));
      const row = (id: string | null | undefined) => rows.find((r) => r.id === id);
      const voice = row(voiceId), music = row(musicId);
      await composeVideo(l.deps, ctx, l.adId, s.aspects, {
        script: scriptOf(ad) as VideoScript, shots: next.map((id, i) => ({ path: row(id)?.storage_path as string, seconds: s.shots[i]?.seconds ?? 5 })),
        voice: voice?.storage_path ? { path: voice.storage_path, words: wordsOf(voice) } : null, musicPath: music?.storage_path ?? null,
      });
      return null;
    });
    if (!joined.ok) return { ok: false, notice: stillNotice(joined) };
    shots = next;
    if (n > 0) break;
    const seen = await l.go("film:check", async (ctx) => {
      const c = await checkAd(l.deps, ctx, l.adId, { film: true });
      await usePrompts(l.deps, l.adId, [c.version]);
      if (c.grade === "pass") await saveVerdict(l.deps, l.adId, c, 0);
      const v = c.verdict.visual;
      return { redo: v !== null && v !== undefined && (!v.productIntact || v.garbledText), note: c.note };
    });
    if (!seen.ok || !seen.value.redo) break;
    note = seen.value.note;
  }
  return { ok: true, notice: null };
}

async function makeShot(l: Line, s: FilmSetup, shot: FilmSetup["shots"][number], i: number, n: number, note: string | null) {
  const stillId = stableId(l.adId, "still", s.version, i, n);
  const still = await l.make(`film:${n}:still:${i}`, async (ctx) => {
    const { concept } = await adConcept(l.deps, l.adId);
    const photos = subjectPhotos(ctx, `${concept.visualIdea} ${concept.offer}`, 2);
    const scene = await newest(l.deps, l.adId, 0, s.aspect);
    const p = await writeImagePrompt(l.deps, ctx, l.adId, { aspect: s.aspect, position: 0, photos, note, shot: `A still frame that will start moving. ${shot.visual}` });
    await usePrompts(l.deps, l.adId, [p.version]);
    const inputs = [...photos.map((x) => x.storage_path as string), ...(scene?.storage_path ? [scene.storage_path] : [])];
    return {
      assetId: stillId, kind: "raw_image", aspect: s.aspect, position: 100 + i, task: inputs.length ? "image_draft" : "image_scene", seed: seedFrom(stillId), inputPaths: inputs, sourceAssetIds: [...photos.map((x) => x.id), ...(scene ? [scene.id] : [])],
      prompt: `${p.prompt}${scene ? "\n\nThe last attached image shows the same place, people and light. Stay in that world, but show the moment described above, not the one in that image." : ""}`, extra: { negativePrompt: p.negatives.join(", ") }, meta: { stage: "shot", attempt: s.version * 10 + n },
    };
  }, s.imageWait);
  if (!still.ok) return still;
  const clipId = stableId(l.adId, "clip", s.version, i, n);
  return l.make(`film:${n}:clip:${i}`, async () => {
    const from = must(await l.deps.db.from("assets").select("storage_path").eq("id", stillId).single());
    return { assetId: clipId, kind: "raw_video", aspect: s.aspect, position: i, task: "video_standard", prompt: shot.motion, durationSeconds: shot.seconds, inputPaths: [from.storage_path as string], sourceAssetIds: [stillId], meta: { stage: "shot", attempt: s.version * 10 + n } };
  }, s.videoWait);
}

/** Puts the film together again from the shots and sound it already has, for a new end card or after a change is taken back. */
export async function rejoinFilm(deps: GenDeps, ctx: GenContext, adId: string): Promise<boolean> {
  const { ad, concept } = await adConcept(deps, adId);
  const script = scriptOf(ad);
  const rows = (ok(await deps.db.from("assets").select("*").eq("ad_id", adId).in("kind", ["raw_video", "audio", "music"]).eq("status", "ready")) ?? []).filter((r) => !metaOf(r).rejected && r.storage_path);
  const latest = (kind: string, position = 0) => rows.filter((r) => r.kind === kind && r.position === position).sort((a, b) => (metaOf(b).attempt ?? 0) - (metaOf(a).attempt ?? 0))[0];
  const clips = (script?.shots ?? []).map((_, i) => latest("raw_video", i)).filter((c): c is NonNullable<typeof c> => !!c);
  if (!script || !clips.length) return false;
  const voice = latest("audio"), music = latest("music");
  await composeVideo(deps, ctx, adId, assetPlan(ctx, concept.format).videos.map((v) => v.aspect), {
    script, shots: clips.map((c, i) => ({ path: c.storage_path as string, seconds: script.shots[i]?.seconds ?? 5 })), voice: voice?.storage_path ? { path: voice.storage_path, words: wordsOf(voice) } : null, musicPath: music?.storage_path ?? null,
  });
  return true;
}
