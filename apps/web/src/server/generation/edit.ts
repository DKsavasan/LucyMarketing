import "server-only";
import { AdEditLlm, adEditFromLlm, isLocked, trigramSimilarity, type AdFormat } from "@marketone/core";
import { must, ok, type Json } from "@marketone/core/db";
import { routes } from "@/lib/routes.ts";
import { notify } from "@/server/notify.ts";
import { enqueueMemory } from "@/server/outbox.ts";
import { progress } from "@/server/progress.ts";
import { buildAd, finishAd, settleWords, wrapUp, type Opened } from "./ad.ts";
import { assetPlan } from "./aspects.ts";
import { batchOf } from "./batch.ts";
import { embed } from "./concepts.ts";
import { forgetContext, loadContext, type GenContext, type GenDeps } from "./context.ts";
import { copyOf, fitCopy, nameFor, useHook, withFrames, writeCopy, writeHooks, type SavedCopy } from "./copy.ts";
import { checkWords, saveVerdict, scriptOf } from "./critic.ts";
import { makeFilm, rejoinFilm, writeScript } from "./film.ts";
import { stableId } from "./ids.ts";
import { adConcept, callCtx, describeLook, writeSpec } from "./look.ts";
import * as m from "./material.ts";
import { drawDrafts, drawFinals, pictureSetup } from "./pictures.ts";
import { asJson, TASTE } from "./record.ts";
import { composeImages } from "./render.ts";
import { line, usePrompts, type Line } from "./run.ts";
import { valueAt } from "./value.ts";
import type { Attempt, Steps } from "./steps.ts";
import { settleScore, shownNow, type Shown } from "./tested.ts";
import { beforeOf, familyVersion, hasStandIn, isOnPlatform, newVersion, putBack, type Before, type Waiting } from "./versions.ts";

export interface RedoJob { workspaceId: string; campaignId: string; adId: string; instruction: string | null; asNewVersion: boolean; hookOnly: boolean; /** The same for every retry of one request. */ key: string }
export interface Redone { adId: string; changed: boolean; reply: string }
type Mode = "build" | "hook" | "edit" | "pictures" | "fresh";
interface Started { adId: string; mode: Mode; before: Before; version: number; format: AdFormat; name: string; isNew: boolean; waiting: Waiting; /** The ad as people knew it, when it is changed in place. */ shown: Shown | null }

/** Changes one ad: by a sentence from the owner, with a new opening, with new pictures, or as a whole new take. What does not work out is taken back. */
export async function redoAd(deps: GenDeps, steps: Steps, job: RedoJob): Promise<Redone> {
  const tell = (step: string, label: string, status: "running" | "done" | "failed" | "info" = "running", detail: Record<string, Json> = {}) =>
    progress({ workspaceId: job.workspaceId, subject: { type: "ad", id: job.adId }, step, label, status, detail: { key: job.key, ...detail } });
  const s = await steps.run("begin", async (): Promise<Started | null> => {
    forgetContext(job.campaignId);
    const ad = ok(await deps.db.from("ads").select("*").eq("id", job.adId).eq("workspace_id", job.workspaceId).eq("campaign_id", job.campaignId).maybeSingle());
    if (!ad) return null;
    const ctx = await loadContext(deps, job.campaignId);
    const fork = ad.copy !== null && (job.asNewVersion || (await isOnPlatform(deps, ad.id)));
    const version = (await familyVersion(deps, ad)) + 1;
    const waiting = await hasStandIn(deps, ctx, ad);
    const shown = fork || !ad.copy ? null : await shownNow(deps.db, ad.id);
    const mode: Mode = !ad.copy ? "build" : job.hookOnly ? "hook" : job.instruction ? "edit" : !fork && (waiting.pictures || waiting.film) ? "pictures" : "fresh";
    const adId = fork ? await newVersion(deps, ad, { key: job.key, version, why: job.instruction ? `A new version of "${ad.name}": ${job.instruction.replace(SELECTED, "")}` : `A new version of "${ad.name}".` }) : ad.id;
    // Approval was for the ad as it was, so a changed one is looked at again before it runs
    if (!fork) ok(await deps.db.from("ads").update({ version: mode === "build" ? ad.version : version, ...(ad.status === "approved" ? { status: "ready", approved_at: null, approved_by: null } : {}) }).eq("id", ad.id));
    await tell("edit", { build: "Making this ad", hook: "Looking for a new opening", edit: "Reading your request", pictures: "Trying the pictures again", fresh: "Making a new version" }[mode]);
    return { adId, mode, before: beforeOf(ad), version, format: ad.format as AdFormat, name: ad.name, isNew: fork, waiting, shown };
  });
  if (!s) return { adId: job.adId, changed: false, reply: "That ad is no longer there." };
  const l = line(deps, steps, { campaignId: job.campaignId, adId: s.adId });

  const out = await work(l, s, job, tell);
  return steps.run("finish", async () => {
    const ctx = await loadContext(deps, job.campaignId);
    if (!out.changed && s.isNew) ok(await deps.db.from("ads").update({ status: "archived" }).eq("id", s.adId));
    else if (!out.changed && s.mode !== "build") await putBack(deps, ctx, s.adId, { ...s.before, status: s.before.status === "approved" ? "ready" : s.before.status }, s.version);
    else if (out.changed) {
      const status = s.mode !== "build" && !s.isNew && s.before.status === "runner_up" ? "runner_up" : "ready";
      const said = must(await deps.db.from("ads").select("why").eq("id", s.adId).single()).why;
      ok(await deps.db.from("ads").update({ status, ...(Array.isArray(said) && said.length ? {} : { why: ["You asked for this idea to be made."] }) }).eq("id", s.adId));
    }
    if (s.shown) await settleScore(deps.db, s.adId, s.shown);
    await tell("edit", out.reply, out.changed ? "done" : "failed", { adId: s.adId, changed: out.changed, ...(out.claims?.length ? { confirm: out.claims } : {}) });
    const batch = batchOf(job.key);
    if (s.isNew && out.changed) await notify({ workspaceId: job.workspaceId, kind: "ad_version", title: batch ? "New versions of your ads are ready" : `A new version of "${s.name}" is ready`, body: "Look at it, then approve it to run it.", href: batch ? routes.campaignAds(job.campaignId) : routes.ad(job.campaignId, s.adId), dedupeKey: `ad-version:${batch ?? s.adId}` });
    return { adId: s.adId, changed: out.changed, reply: out.reply };
  });
}

interface Outcome { changed: boolean; reply: string; claims?: string[] }
type Tell = (step: string, label: string, status?: "running" | "done" | "failed" | "info", detail?: Record<string, Json>) => Promise<void>;
const leftAlone = (plain: string | null): Outcome => ({ changed: false, reply: `${plain ?? "That did not work."} The ad stays as it was.` });

async function work(l: Line, s: Started, job: RedoJob, tell: Tell): Promise<Outcome> {
  if (s.mode === "build") {
    const built = await buildAd(l.deps, l.steps, { campaignId: job.campaignId, adId: s.adId });
    if (built.grade === "fail") return { changed: false, reply: built.plain ?? "This ad could not be finished." };
    if (built.film) await filmFor(l, null);
    return { changed: true, reply: "The ad is ready." };
  }
  const setup = await l.go("setup", async (ctx) => ({ ...(await pictureSetup(l.deps, ctx, s.adId)), format: s.format, retries: ctx.settings.criticRetries }));
  if (!setup.ok) return leftAlone(setup.plain);
  if (s.mode === "edit") return editBySentence(l, s, setup.value, job.instruction as string, job.key, tell);
  if (s.mode === "hook") return newOpening(l, s, setup.value, job.instruction, job.key);
  if (s.mode === "pictures") return picturesAgain(l, s, setup.value);
  return freshTake(l, s, setup.value, "The owner asked for a new version of this ad. Keep the idea, the offer and the facts. Use another opening, another scene and other words, so that the two ads do not look like one another.");
}

/** A film, or the note that stands in for it. */
async function filmFor(l: Line, note: string | null): Promise<string | null> {
  const film = await makeFilm(l, { note });
  if (!film.ok) await l.go("film:note", async () => { ok(await l.deps.db.from("ads").update({ error: film.notice }).eq("id", l.adId)); return null; });
  return film.notice;
}

/** Ends on the same two things every changed ad needs: files that match its words, and an up to date recipe. */
async function redraw(l: Line, s: Started, id: string): Promise<Attempt<null>> {
  if (s.format === "text") return { ok: true, value: null };
  return l.go(`${id}:redraw`, async (ctx) => {
    const { concept } = await adConcept(l.deps, l.adId);
    await composeImages(l.deps, ctx, l.adId, assetPlan(ctx, concept.format));
    if (s.format === "video") await rejoinFilm(l.deps, ctx, l.adId);
    return null;
  });
}

// ---------- One sentence ----------

interface Read { changed: { path: string; before: string | null; after: string | null }[]; visualNote: string | null; scriptNote: string | null; claims: string[]; preference: string | null; reply: string }
const SELECTED = /\n\[selected: ([\w.*]+)\]$/;
async function readRequest(l: Line, ctx: GenContext, asked: string, o: { from: SavedCopy; note: string | null }): Promise<Read> {
  const ad = must(await l.deps.db.from("ads").select("*").eq("id", l.adId).single());
  const shared = m.shared(ctx);
  const instruction = asked.replace(SELECTED, "");
  const r = await l.deps.ai.llm.object({
    task: "ad_edit", promptKey: "ad_edit", schema: AdEditLlm, schemaName: "AdEditLlm", cacheable: shared.cacheable, ctx: callCtx(ctx, l.adId),
    vars: {
      ...shared.vars, instruction: o.note ? `${instruction}\n\n(Our check turned down the last try: ${o.note})` : instruction, selected: SELECTED.exec(asked)?.[1] ?? "Nothing", ad: JSON.stringify({ platforms: o.from.platforms, ...(o.from.frames?.length ? { frames: o.from.frames } : {}), overlay: o.from.overlay }), locks: ad.locks.join("\n") || "None.", platforms: m.platformText(ctx, ad.format as AdFormat), banned: m.bannedText(ctx),
      visual: ad.visual_spec ? `${describeLook(ad.visual_spec as never)}${scriptOf(ad) ? `\nThe video: ${scriptOf(ad)?.shots.map((x) => `${x.visual} Said: "${x.voiceover}"`).join(" ")}` : ""}` : "There is no picture.",
    },
  });
  const e = adEditFromLlm(r.object, { copy: o.from, locks: ad.locks });
  const fitted = e.changed.length ? (await fitCopy(l.deps, ctx, l.adId, e.copy)).copy : o.from;
  if (e.changed.length) ok(await l.deps.db.from("ads").update({ copy: asJson(withFrames(fitted, e.copy)), ...(e.changed.some((c) => c.path === "overlay.headline") ? { name: nameFor(fitted.overlay.headline) } : {}) }).eq("id", l.adId));
  await usePrompts(l.deps, l.adId, [r.promptVersion]);
  return { changed: e.changed.map((c) => ({ ...c, after: valueAt(fitted, c.path) ?? c.after })), visualNote: e.visualNote, scriptNote: e.scriptNote, claims: e.newClaims, preference: e.preference, reply: e.reply };
}

async function editBySentence(l: Line, s: Started, o: Opened, instruction: string, key: string, tell: Tell): Promise<Outcome> {
  const from = s.before.copy as unknown as SavedCopy, asked = instruction.replace(SELECTED, "");
  let note: string | null = null, read: Read | null = null;
  for (let n = 0; n < 2; n++) {
    const tried = await l.go(`read:${n}`, (ctx) => readRequest(l, ctx, instruction, { from, note }));
    if (!tried.ok) return leftAlone(tried.plain);
    read = tried.value;
    if (!read.changed.length) break;
    const { changed, claims } = read;
    const seen = await l.go(`read:${n}:check`, async (ctx) => {
      const c = await checkWords(l.deps, ctx, l.adId, { approved: [asked, ...claims] });
      await usePrompts(l.deps, l.adId, [c.version]);
      const mine = changed.map((x) => (x.after ?? "").toLowerCase());
      const untrue = c.verdict.claims.filter((x) => !x.supported).map((x) => x.claim.toLowerCase());
      // What was already in the ad passed before; only the new words are judged here
      const blamed = c.hard.length > 0 && (untrue.some((u) => mine.some((t) => t.includes(u) || trigramSimilarity(t, u) > 0.5)) || c.verdict.policyRisks.some((r) => r.severity === "high"));
      if (!blamed) await saveVerdict(l.deps, l.adId, c.grade === "fail" ? { ...c, verdict: { ...c.verdict, pass: true } } : c, n);
      return { blamed, note: c.note.slice(0, 2000), why: c.verdict.claims.find((x) => !x.supported)?.claim ?? null };
    });
    if (!seen.ok || !seen.value.blamed) break;
    if (n === 1) return { changed: false, reply: seen.value.why ? `We could not back up "${seen.value.why}" with anything we know about your brand, so the ad stays as it was. If it is true, add it to your brand facts and try again.` : "That wording would be turned down by the platform, so the ad stays as it was." };
    note = seen.value.note;
  }
  const r = read as Read;
  if (!r.changed.length && !r.visualNote && !r.scriptNote) return { changed: false, reply: r.reply };
  const extras: string[] = [];
  let pictureNotice = s.before.error;

  if (r.visualNote && s.format !== "text") {
    if (o.ownOnly) extras.push("Your settings only allow your own photos, so the picture stayed the same.");
    else {
      await l.steps.run("say:picture", () => tell("picture", "Changing the picture"));
      const visual = r.visualNote;
      const drawn = await changePicture(l, o, visual);
      if (!drawn.ok) {
        if (!r.changed.length) return leftAlone(drawn.plain);
        extras.push(`The picture stayed the same. ${drawn.plain ?? ""}`.trim());
      } else pictureNotice = null;
    }
  }
  if (s.format === "video" && (r.scriptNote || (r.visualNote && !o.ownOnly))) {
    await l.steps.run("say:film", () => tell("film", "Filming it again"));
    const said = [r.scriptNote, r.visualNote].filter(Boolean).join(" ");
    await l.go("script", async (ctx) => { await usePrompts(l.deps, l.adId, [await writeScript(l.deps, ctx, l.adId, { note: `Change only this: ${said}` })]); return null; });
    pictureNotice = (await filmFor(l, said)) ?? pictureNotice;
  }
  const drawn = await redraw(l, s, "edit");
  if (!drawn.ok) return leftAlone(drawn.plain);
  await wrapUp(l, { tag: key, notice: pictureNotice });
  await l.go("edit:record", async (ctx) => {
    const visual = r.visualNote && pictureNotice === null ? [{ path: "visual", before: null, after: r.visualNote }] : [];
    await recordEdits(l.deps, ctx, l.adId, { key, instruction: asked, by: null, changes: [...r.changed, ...visual, ...(r.scriptNote ? [{ path: "script", before: null, after: r.scriptNote }] : [])] });
    const learned = await learnTaste(l.deps, ctx, l.adId, { key, instruction: asked, preference: r.preference });
    if (learned) await tell("learned", `We will remember this for new ads: ${learned}`, "info");
    return null;
  });
  return { changed: true, reply: [r.reply, ...extras].join(" "), claims: r.claims };
}

/** Redraws the picture with one change, has it looked at, and gives it one more go if the change broke something. */
async function changePicture(l: Line, o: Opened, note: string): Promise<{ ok: boolean; plain: string | null }> {
  const planned = await l.go("picture:spec", async (ctx) => { await usePrompts(l.deps, l.adId, [await writeSpec(l.deps, ctx, l.adId, { note: `Change only this: ${note}` })]); return null; });
  if (!planned.ok) return planned;
  if (o.positions > 1) { const cards = await drawDrafts(l, o, { note }); if (!cards.ok || !cards.made) return { ok: false, plain: cards.plain ?? cards.notice }; }
  const made = await drawFinals(l, o, { round: 0, note, change: true });
  if (!made.made) return { ok: false, plain: made.plain };
  const checked = await finishAd(l, o, { retriesLeft: 0, used: 0, approved: [], tag: "picture:", owner: true });
  return checked.grade === "fail" ? { ok: false, plain: "The new picture did not show your product as it is." } : { ok: true, plain: null };
}

// ---------- New opening, new pictures, new take ----------

async function newOpening(l: Line, s: Started, o: Opened, reason: string | null, key: string): Promise<Outcome> {
  const hook = await l.go("hook", async (ctx) => {
    const ad = must(await l.deps.db.from("ads").select("locks").eq("id", l.adId).single());
    const { hooks, version } = await writeHooks(l.deps, ctx, l.adId, { count: 1, reason });
    await usePrompts(l.deps, l.adId, [version]);
    return useHook(l.deps, ctx, l.adId, hooks[0] as (typeof hooks)[number], (path) => isLocked(path, ad.locks));
  });
  if (!hook.ok) return leftAlone(hook.plain);
  const opening = hook.value;
  if (!opening) return { changed: false, reply: "The opening is locked, so nothing changed. Unlock it to try again." };
  const words = await settleWords(l, o, { written: true });
  if (!words.ok) return leftAlone(words.plain);
  let notice = s.before.error;
  if (s.format === "video") {
    await l.go("hook:script", async (ctx) => { await usePrompts(l.deps, l.adId, [await writeScript(l.deps, ctx, l.adId, { note: `Change only the opening. The first two seconds now say or show: "${opening.after}".` })]); return null; });
    notice = await filmFor(l, `The film now opens with: "${opening.after}"`);
  }
  const checked = await finishAd(l, o, { retriesLeft: 0, used: words.used, approved: [], tag: "hook:", keepPicture: true });
  if (checked.grade === "fail") return leftAlone(checked.plain);
  await wrapUp(l, { tag: key, notice });
  await l.go("hook:record", async (ctx) => { await recordEdits(l.deps, ctx, l.adId, { key, instruction: reason, by: null, changes: [opening] }); return null; });
  return { changed: true, reply: `New opening: "${opening.after}"` };
}

async function picturesAgain(l: Line, s: Started, o: Opened): Promise<Outcome> {
  let notice: string | null = null;
  if (s.waiting.photoCame) {
    const planned = await l.go("again:spec", async (ctx) => { await usePrompts(l.deps, l.adId, [await writeSpec(l.deps, ctx, l.adId, { note: "There was no photo of the product when this was planned, so it was left out. There is one now. Plan the picture again around the product, exactly as it looks in the photo." })]); return null; });
    if (!planned.ok) return leftAlone(planned.plain);
  }
  if (s.waiting.pictures) {
    const drafts = await drawDrafts(l, o);
    if (!drafts.ok || !drafts.made) return leftAlone(drafts.notice ? "New pictures still cannot be made." : drafts.plain);
    const final = await drawFinals(l, o, { round: 0 });
    const checked = await finishAd(l, o, { retriesLeft: 0, used: 0, approved: [], tag: "again:" });
    if (checked.grade === "fail") return leftAlone("The new pictures did not pass our checks.");
    notice = checked.notice ?? final.notice;
  }
  if (s.format === "video") {
    const film = await filmFor(l, null);
    if (film && !s.waiting.pictures) return leftAlone("The video still cannot be made.");
    notice = film ?? notice;
  }
  await wrapUp(l, { tag: `again:${s.version}`, notice });
  return { changed: true, reply: notice ?? (s.waiting.pictures ? "The new pictures are in." : "The video is ready.") };
}

/** The same idea made again from the words up. Locked parts keep their exact words, and a locked picture stays. */
export async function freshTake(l: Line, s: Pick<Started, "format" | "before" | "version">, o: Opened, note: string, hook?: { hook: string; overlay: string; hookType: string; factIds: string[]; why: string }): Promise<Outcome> {
  const locks = await l.go("locks", async () => must(await l.deps.db.from("ads").select("locks").eq("id", l.adId).single()).locks);
  if (!locks.ok) return leftAlone(locks.plain);
  const holds = (path: string) => isLocked(path, locks.value);
  const newPicture = o.masters.length > 0 && !holds("visual") && !o.ownOnly;
  let notice = s.before.error;
  const rewriteWords = async (): Promise<Attempt<null>> => l.go("fresh:copy", async (ctx) => {
    if (hook) await useHook(l.deps, ctx, l.adId, hook, holds);
    else await usePrompts(l.deps, l.adId, await writeCopy(l.deps, ctx, l.adId, { note }));
    return null;
  });
  const redrawPicture = async (): Promise<Attempt<null>> => {
    if (!newPicture) return { ok: true, value: null };
    const spec = await l.go("fresh:spec", async (ctx) => { await usePrompts(l.deps, l.adId, [await writeSpec(l.deps, ctx, l.adId, { note })]); return null; });
    if (!spec.ok) return spec;
    const drafts = await drawDrafts(l, o);
    if (!drafts.ok) return { ok: false, kind: "error", plain: drafts.plain ?? "No new picture could be made." };
    notice = drafts.notice ?? (await drawFinals(l, o, { round: 0 })).notice;
    return { ok: true, value: null };
  };
  const done = await l.steps.parallel([rewriteWords, redrawPicture]);
  const broken = done.find((d) => !d.ok);
  if (broken && !broken.ok) return leftAlone(broken.plain);
  if (s.format === "video" && !holds("script")) {
    const script = await l.go("fresh:script", async (ctx) => { await usePrompts(l.deps, l.adId, [await writeScript(l.deps, ctx, l.adId, { note })]); return null; });
    if (!script.ok) return leftAlone(script.plain);
  }
  const words = await settleWords(l, o, { written: true });
  if (!words.ok) return leftAlone(words.plain);
  const checked = await finishAd(l, o, { retriesLeft: words.retriesLeft, used: words.used, approved: [], tag: "fresh:", keepPicture: !newPicture });
  if (checked.grade === "fail") return leftAlone(checked.plain);
  notice = checked.notice ?? notice;
  if (s.format === "video") notice = (await filmFor(l, null)) ?? notice;
  await wrapUp(l, { tag: `fresh:${s.version}`, notice });
  return { changed: true, reply: "The new version is ready." };
}

// ---------- What we learn from edits ----------

export async function recordEdits(deps: GenDeps, ctx: Pick<GenContext, "workspace">, adId: string, i: { key: string; instruction: string | null; by: string | null; changes: { path: string; before: string | null; after: string | null }[] }): Promise<void> {
  if (!i.changes.length) return;
  ok(await deps.db.from("ad_edits").upsert(i.changes.map((c) => ({ id: stableId("edit", i.key, adId, c.path), workspace_id: ctx.workspace.id, ad_id: adId, field: c.path, instruction: i.instruction, before: c.before, after: c.after, edited_by: i.by })), { onConflict: "id", ignoreDuplicates: true }));
  await enqueueMemory(i.changes.map((c) => ({ workspaceId: ctx.workspace.id, kind: "edit" as const, idempotencyKey: `edit:${i.key}:${adId}:${c.path}`, payload: { adId, field: c.path, instruction: i.instruction, before: c.before, after: c.after } })));
}

const MAX_RULES = 12;
/** One wish is a wish; the same wish on a second or third ad is a taste, and new ads start from it. */
export async function learnTaste(deps: GenDeps, ctx: GenContext, adId: string, i: { key: string; instruction: string; preference: string | null }): Promise<string | null> {
  const id = stableId("taste", i.key, adId);
  const earlier = (ok(await deps.db.from("ad_edits").select("id, ad_id, instruction, after, ads!inner (brand_id)").eq("workspace_id", ctx.workspace.id).eq("field", TASTE).eq("ads.brand_id", ctx.brand.brand.id).neq("id", id).order("created_at", { ascending: false }).limit(100)) ?? []);
  ok(await deps.db.from("ad_edits").upsert({ id, workspace_id: ctx.workspace.id, ad_id: adId, field: TASTE, instruction: i.instruction, after: i.preference }, { onConflict: "id", ignoreDuplicates: true }));
  const text = (e: { instruction: string | null; after: Json | null }) => (typeof e.after === "string" ? e.after : (e.instruction ?? ""));
  const mine = i.preference ?? i.instruction;
  const vectors = earlier.length ? await embed(deps, [mine, ...earlier.map(text)]) : null;
  const near = (a: number[] | undefined, b: number[] | undefined) => { if (!a || !b) return 0; const dot = a.reduce((s, x, k) => s + x * (b[k] ?? 0), 0); return dot / (Math.hypot(...a) * Math.hypot(...b) || 1); };
  const alike = earlier.filter((e, k) => e.ad_id !== adId && (trigramSimilarity(text(e), mine) >= 0.5 || near(vectors?.[0], vectors?.[k + 1]) >= 0.8));
  const ads = new Set(alike.map((e) => e.ad_id)).size;
  if (ads < (i.preference ? 1 : 2)) return null;
  const rule = i.preference ?? `The owner has asked for this on ${ads + 1} ads: "${i.instruction.slice(0, 160)}".`;
  const brand = must(await deps.db.from("brands").select("creative_settings").eq("id", ctx.brand.brand.id).single());
  const settings = (brand.creative_settings ?? {}) as { voicePreferences?: { rule: string; learnedFrom: string; at: string }[] };
  const had = settings.voicePreferences ?? [];
  if (had.some((p) => trigramSimilarity(p.rule, rule) >= 0.6 || p.rule.includes(i.instruction))) return null;
  ok(await deps.db.from("brands").update({ creative_settings: { ...settings, voicePreferences: [...had, { rule, learnedFrom: `Edits to ${ads + 1} ads`, at: new Date().toISOString() }].slice(-MAX_RULES) } }).eq("id", ctx.brand.brand.id));
  forgetContext(ctx.campaign.id);
  return rule;
}
