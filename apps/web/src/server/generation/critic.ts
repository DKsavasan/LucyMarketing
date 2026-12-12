import "server-only";
import sharp from "sharp";
import { bannedMatcher, copyTexts, CriticFastLlm, criticFromLlm, CriticLlm, unsupportedNumbers, type AspectRatio, type CriticVerdict, type VideoScript, type VisualSpec } from "@marketone/core";
import { ok, type Row } from "@marketone/core/db";
import type { ImageInput } from "@marketone/integrations";
import { getMedia } from "@/server/media.ts";
import type { GenContext, GenDeps } from "./context.ts";
import { copyOf } from "./copy.ts";
import { metaOf } from "./asset-meta.ts";
import { buttonLabel } from "./limits.ts";
import { adConcept, callCtx, specText, type PromptUse } from "./look.ts";
import * as m from "./material.ts";
import { subjectPhotos } from "./photos.ts";
import { asJson } from "./record.ts";
import { masters } from "./render.ts";

/**
 * pass: ready to show. weak: true and safe, but not as specific as we want. fail: untrue, risky, or the picture misrepresents the product.
 * A weak ad may fill a gap when nothing better is left; a failed one never runs.
 */
export type Grade = "pass" | "weak" | "fail";
export interface Check { grade: Grade; redo: ("words" | "script" | "picture")[]; note: string; version: PromptUse; verdict: CriticVerdict }

export const scriptLines = (s: VideoScript | null): string[] => s?.shots.flatMap((x) => [x.voiceover, x.caption]).filter(Boolean) ?? [];
export const scriptOf = (ad: Pick<Row<"ads">, "video_script">): VideoScript | null => ad.video_script as unknown as VideoScript | null;

const MONEY_OR_SHARE = /(?:\p{Sc}\s?\d[\d.,]*|\d[\d.,]*\s?(?:\p{Sc}|%))/gu;
/** What code can settle without asking a model: banned wording, and prices or percentages no fact or brief contains. */
export function wordCheck(ctx: GenContext, texts: string[], approved: string[] = []): { hits: { match: string; scope: string; reason: string | null }[]; inventedAmounts: string[]; looseNumbers: string[] } {
  const quotes = [...ctx.brand.facts.map((f) => f.quote ?? ""), ...ctx.brand.products.map((p) => p.name), ctx.brand.card.name].filter((q) => q.length > 2);
  const cleaned = texts.map((t) => quotes.reduce((s, q) => s.split(q).join(" "), t));
  const own = ctx.brand.settings.wordsToAvoid.map((phrase) => ({ phrase, kind: "phrase", scope: "generic", reason: "The owner never uses this word." }));
  const matcher = bannedMatcher([...ctx.banned.filter((b) => b.scope !== "visual"), ...own]);
  const hits = cleaned.flatMap((t) => matcher.find(t)).map(({ match, scope, reason }) => ({ match, scope, reason }));
  const sources = [...m.allowedSources(ctx), ...approved];
  const all = texts.join("\n");
  const inventedAmounts = [...new Set(all.match(MONEY_OR_SHARE) ?? [])].filter((x) => unsupportedNumbers(x, sources).length > 0);
  const looseNumbers = unsupportedNumbers(all, sources).filter((n) => !inventedAmounts.some((a) => a.includes(n)));
  return { hits, inventedAmounts, looseNumbers };
}

const flaggedText = (w: ReturnType<typeof wordCheck>): string => [
  ...w.hits.map((h) => `"${h.match}" (${h.scope}${h.reason ? `: ${h.reason}` : ""})`),
  ...w.inventedAmounts.map((a) => `"${a}" is in no fact and not in the brief.`), ...w.looseNumbers.map((n) => `The number ${n} is in no fact and not in the brief. It may only set a scene, never state something about the business.`),
].join("\n") || "Nothing.";

const telling = (t: string): string[] => (t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 3 || /\p{N}/u.test(w)).map((w) => w.slice(0, 6));
const overlap = (claim: string, text: string): number => { const has = new Set(telling(text)), mine = telling(claim); return mine.length ? mine.filter((w) => has.has(w)).length / mine.length : 1; };
/** Whether the ad makes this claim at all. The small model sometimes objects to one it only read about in the facts. */
export const isInAd = (claim: string, ad: string): boolean => overlap(claim, ad) >= 0.5;
/** Whether one source says nearly the same, with every figure in it. */
export const isBacked = (claim: string, sources: string[]): boolean => sources.some((s) => s.length > 0 && telling(claim).length > 1 && overlap(claim, s) >= 0.65 && unsupportedNumbers(claim, [s]).length === 0);

/**
 * The words alone, on the small model, before a picture is paid for. `approved` holds claims the owner typed in themselves.
 * It only speaks up about hard faults: a claim nothing backs, banned wording, an invented price, a real policy risk. It is a poor judge of taste,
 * so whether an ad is special enough is left to the strong model, which sees the finished ad.
 */
export async function checkWords(deps: GenDeps, ctx: GenContext, adId: string, o: { approved?: string[] } = {}): Promise<Check> {
  const { ad, concept } = await adConcept(deps, adId);
  const { spoken, words } = textsOf(ctx, ad, o.approved);
  const shared = m.shared(ctx);
  const r = await deps.ai.llm.object({
    task: "critic_fast", promptKey: "critic_fast", schema: CriticFastLlm, schemaName: "CriticFastLlm", cacheable: shared.cacheable, ctx: callCtx(ctx, adId),
    vars: { ...shared.vars, ad: adAsText(ctx, ad), campaign: briefText(ctx, o.approved), rivals: m.rivalsText(ctx), platforms: m.platformText(ctx, concept.format), flagged: flaggedText(words), specialRules: m.specialRules(ctx) },
  });
  const said = adAsText(ctx, ad), sources = [...m.allowedSources(ctx), ...(o.approved ?? [])];
  const claims = r.object.claims.filter((c) => c.supported || (isInAd(c.claim, said) && !isBacked(c.claim, sources)));
  const dull = r.object.specificity < ctx.settings.specificityFloor;
  return judge(ctx, { ...r.object, claims, cliches: [], swapTest: dull ? r.object.swapTest : { ...r.object.swapTest, pass: true }, note: dull ? r.object.note : "" }, shared.facts, words, spoken, r.promptVersion);
}

function textsOf(ctx: GenContext, ad: Row<"ads">, approved: string[] = []): { spoken: string[]; words: ReturnType<typeof wordCheck> } {
  const copy = copyOf(ad), spoken = scriptLines(scriptOf(ad)), frames = (copy.frames ?? []).flatMap((f) => [f.headline, f.sub ?? ""]).filter(Boolean);
  return { spoken, words: wordCheck(ctx, [...copyTexts(copy), ...frames, ...spoken], approved) };
}

/** The finished ad as people will see it, next to the product photo, on the strong model. */
export async function checkAd(deps: GenDeps, ctx: GenContext, adId: string, o: { approved?: string[]; film?: boolean } = {}): Promise<Check> {
  const { ad, concept } = await adConcept(deps, adId);
  const { spoken, words } = textsOf(ctx, ad, o.approved);
  const files = ad.format === "text" ? [] : ok(await deps.db.from("assets").select("*").eq("ad_id", adId).eq("status", "ready").in("kind", o.film ? ["poster"] : ["image", "carousel_frame"]).order("position")) ?? [];
  const aspect = files[0]?.aspect;
  const finished = (o.film ? files.filter((f) => f.position > 0) : files).filter((f) => f.aspect === aspect && f.storage_path).slice(0, 5);
  const photos = files.length ? subjectPhotos(ctx, `${concept.visualIdea} ${concept.offer}`, 1) : [];
  const shared = m.shared(ctx);
  const behind = o.film ? [] : (ok(await deps.db.from("assets").select("*").eq("ad_id", adId).eq("kind", "raw_image").eq("status", "ready")) ?? []);
  const ownPhoto = behind.length > 0 && masters(behind)[0] !== undefined && metaOf(masters(behind)[0] as Row<"assets">).stage === "own_photo";
  const r = await deps.ai.llm.object({
    task: "critic", promptKey: "critic", schema: CriticLlm, schemaName: "CriticLlm", cacheable: shared.cacheable, ctx: callCtx(ctx, adId), images: await pictures([...finished.map((f) => f.storage_path as string), ...photos.map((p) => p.storage_path as string)]),
    vars: {
      ...shared.vars, images: !files.length ? "None. This ad is text only." : listImages(finished.length, o.film ? "Frame" : finished.length > 1 ? "Card" : null, photos.length), ad: adAsText(ctx, ad), campaign: briefText(ctx, o.approved), rivals: m.rivalsText(ctx),
      spec: !files.length ? "Text only, no picture." : ownPhoto ? "The business's own product photo, used as it is, with the words drawn over it by our engine. No scene was asked for, so a photo that shows something other than the words is fine." : specText(ad.visual_spec as unknown as VisualSpec),
      platforms: m.platformText(ctx, concept.format), flagged: flaggedText(words), specialRules: m.specialRules(ctx),
    },
  });
  // The brand's own photo cannot misrepresent its own product, and there is no other picture to put in its place
  const seen = ownPhoto && r.object.visual ? { ...r.object, visual: { problems: r.object.visual.problems.map((p) => ({ ...p, severity: "minor" as const })), productIntact: true, brandColours: true, garbledText: false, believable: true } } : r.object;
  return judge(ctx, seen, shared.facts, words, spoken, r.promptVersion);
}

/** A quick look at a raw picture on the small model, before the costly version is made from it. */
export async function checkPicture(deps: GenDeps, ctx: GenContext, adId: string, assetPath: string, aspect: AspectRatio): Promise<{ ok: boolean; productChanged: boolean; note: string; version: PromptUse }> {
  const { ad, concept } = await adConcept(deps, adId);
  const photos = subjectPhotos(ctx, `${concept.visualIdea} ${concept.offer}`, 1);
  const r = await deps.ai.llm.object({
    task: "critic_fast", promptKey: "critic", schema: CriticLlm, schemaName: "CriticLlm", ctx: callCtx(ctx, adId), images: await pictures([assetPath, ...photos.map((p) => p.storage_path as string)]),
    vars: {
      brandContext: m.brandText(ctx), facts: "Not needed for this check.", images: listImages(1, "A photo before any words are drawn on it, so judge only the photo", photos.length), ad: "No words yet.", spec: `${specText(ad.visual_spec as unknown as VisualSpec)}\nShape: ${aspect}`,
      campaign: m.campaignText(ctx), rivals: "Not needed for this check.", platforms: m.targetPlatforms(ctx, concept.format).join(", "), flagged: "Nothing.", specialRules: m.specialRules(ctx),
    },
  });
  const v = r.object.visual;
  if (!v) return { ok: true, productChanged: false, note: "", version: r.promptVersion };
  const spoilt = v.problems.filter((p) => p.severity === "spoils_it");
  // Brand colours can still come from the panel and logo, so a photo alone is not failed for missing them
  const good = v.productIntact && !v.garbledText && v.believable && !spoilt.length;
  const note = good ? "" : [r.object.note.trim(), ...spoilt.map((p) => `${p.what} (${p.where})`), v.productIntact ? "" : "The product no longer matches its photo. Copy it exactly.", v.garbledText ? "Remove every made-up word or letter." : "", v.believable ? "" : "It does not look like a real photo."].filter(Boolean).join(" ");
  return { ok: good, productChanged: !v.productIntact, note, version: r.promptVersion };
}

function judge(ctx: GenContext, c: CriticFastLlm | CriticLlm, facts: ReturnType<typeof m.shared>["facts"], words: ReturnType<typeof wordCheck>, spoken: string[], version: PromptUse): Check {
  const verdict = criticFromLlm(c, { facts, banned: words.hits, minSpecificity: ctx.settings.specificityFloor });
  for (const amount of words.inventedAmounts) if (!verdict.claims.some((x) => !x.supported && x.claim.includes(amount))) verdict.claims.push({ claim: amount, supported: false, factId: null });
  if (words.inventedAmounts.length) verdict.pass = false;
  const visual = "visual" in c ? c.visual : null;
  const pictureBroken = visual !== null && (!visual.productIntact || visual.garbledText);
  const pictureDull = visual !== null && !pictureBroken && (!visual.believable || !visual.brandColours || visual.problems.some((p) => p.severity === "spoils_it"));
  const untrue = verdict.claims.some((x) => !x.supported) || verdict.policyRisks.some((x) => x.severity === "high");
  const bland = verdict.bannedPhrases.length > 0 || verdict.specificity < ctx.settings.specificityFloor || !verdict.swapTest.pass;
  const redo: Check["redo"] = [];
  if (pictureBroken || pictureDull) redo.push("picture");
  if (untrue || bland) {
    const wrong = [...verdict.claims.filter((x) => !x.supported).map((x) => x.claim), ...verdict.bannedPhrases].map((t) => t.toLowerCase());
    const said = spoken.join("\n").toLowerCase();
    const inScript = said.length > 0 && wrong.some((w) => said.includes(w));
    if (inScript) redo.push("script");
    if (!inScript || wrong.some((w) => !said.includes(w)) || !wrong.length) redo.push("words");
  }
  const reasons = [
    ...verdict.claims.filter((x) => !x.supported).map((x) => `No fact supports "${x.claim}". Cut it or use a fact.`), verdict.bannedPhrases.length ? `Do not use: ${verdict.bannedPhrases.map((p) => `"${p}"`).join(", ")}.` : "",
    ...verdict.policyRisks.filter((r) => r.severity === "high").map((r) => `${r.platform ?? "Any platform"} would object: ${r.risk}`), verdict.swapTest.pass ? "" : `A rival could run this: ${verdict.swapTest.reason}`,
  ].filter(Boolean);
  return { grade: verdict.pass ? "pass" : untrue || pictureBroken ? "fail" : "weak", redo, note: [verdict.note, ...reasons].filter(Boolean).join("\n"), version, verdict };
}

const briefText = (ctx: GenContext, approved: string[] = []): string => `${m.campaignText(ctx)}${approved.length ? `\nConfirmed by the owner: ${approved.join("; ")}` : ""}`;

export function adAsText(ctx: GenContext, ad: Row<"ads">): string {
  const copy = copyOf(ad), script = scriptOf(ad);
  const name = (p: string) => ctx.platformRows.find((r) => r.key === p)?.name ?? p;
  return [
    ...Object.entries(copy.platforms).map(([p, t]) => `${name(p)}\nHeadline: ${t?.headline}\nText: ${t?.body}\nButton: ${buttonLabel(t?.button ?? "")}`),
    `On the picture: ${[copy.overlay.headline, copy.overlay.sub, copy.overlay.price, copy.overlay.button].filter(Boolean).join(" | ")}`,
    copy.frames?.length ? `On the cards:\n${copy.frames.map((f, i) => `${i + 1}. ${[f.headline, f.sub].filter(Boolean).join(" | ")}`).join("\n")}` : "",
    script ? `In the video:\n${script.shots.map((s, i) => `${i + 1}. Seen: ${s.visual} Said: "${s.voiceover}" On screen: "${s.caption}"`).join("\n")}` : "",
  ].filter(Boolean).join("\n\n");
}

const listImages = (made: number, label: string | null, photos: number): string => [
  ...Array.from({ length: made }, (_, i) => `${i + 1}. ${label ? (made > 1 ? `${label} ${i + 1} of the finished ad.` : `${label}.`) : "The finished ad."}`),
  ...Array.from({ length: photos }, (_, i) => `${made + i + 1}. The real product photo.`), ...(photos ? [] : ["There is no product photo to compare with."]),
].join("\n");

/** Large enough to see a sixth finger, small enough to keep the check quick. */
export async function pictures(paths: string[]): Promise<ImageInput[]> {
  return Promise.all(paths.map(async (path) => {
    const { bytes } = await getMedia(path);
    const small = await sharp(bytes).rotate().resize({ width: 1280, height: 1280, fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 86 }).toBuffer();
    return { data: new Uint8Array(small), mediaType: "image/jpeg" };
  }));
}

export async function saveVerdict(deps: GenDeps, adId: string, c: Check, retries: number): Promise<void> {
  ok(await deps.db.from("ads").update({ critic: asJson(c.verdict), critic_attempts: retries }).eq("id", adId));
}
