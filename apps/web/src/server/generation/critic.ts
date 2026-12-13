import "server-only";
import sharp from "sharp";
import { bannedMatcher, copyTexts, CriticFastLlm, criticFromLlm, CriticLlm, MILD_CLAIMS, unsupportedNumbers, type AspectRatio, type CriticVerdict, type VideoScript, type VisualSpec } from "@marketone/core";
import { ok, type Row } from "@marketone/core/db";
import type { ImageInput } from "@marketone/integrations";
import { getMedia } from "@/server/media.ts";
import { memo } from "@/server/memo.ts";
import type { GenContext, GenDeps } from "./context.ts";
import { copyOf } from "./copy.ts";
import { metaOf } from "./asset-meta.ts";
import { buttonLabel } from "./limits.ts";
import { adConcept, callCtx, specText, type PromptUse } from "./look.ts";
import * as m from "./material.ts";
import { subjectPhotos, unseenProduct } from "./photos.ts";
import { asJson } from "./record.ts";
import { masters } from "./render.ts";

/**
 * pass: ready to show. weak: true and safe, with something a person may want to look at. fail: a hard fault, which is the only thing that stops an ad:
 * an invented price or figure, a claim the facts contradict, something every platform would turn down, or a picture that shows another product.
 * A weak ad is repaired once and then let through with a note.
 */
export type Grade = "pass" | "weak" | "fail";
export type Part = "words" | "script" | "picture";
export interface Check { grade: Grade; /** Everything worth making again. */ redo: Part[]; /** The parts with a hard fault. */ hard: Part[]; note: string; version: PromptUse; verdict: CriticVerdict; /** Claims and figures that must not stay. */ untrue: string[]; /** The ad's own words that nothing backs, for the owner to look at. */ unproven: string[] }

export const scriptLines = (s: VideoScript | null): string[] => s?.shots.flatMap((x) => [x.voiceover, x.caption]).filter(Boolean) ?? [];
export const scriptOf = (ad: Pick<Row<"ads">, "video_script">): VideoScript | null => ad.video_script as unknown as VideoScript | null;

const MONEY_OR_SHARE = /(?:\p{Sc}\s?\d[\d.,]*|\d[\d.,]*\s?(?:\p{Sc}|%))/gu;
/** What code can settle without asking a model: banned wording, and prices or percentages no fact or brief contains. */
export function wordCheck(ctx: GenContext, texts: string[], sources: string[] = m.allowedSources(ctx)): { hits: { match: string; scope: string; reason: string | null }[]; inventedAmounts: string[]; looseNumbers: string[] } {
  const quotes = [...ctx.brand.facts.map((f) => f.quote ?? ""), ...ctx.brand.products.map((p) => p.name), ctx.brand.card.name].filter((q) => q.length > 2);
  const cleaned = texts.map((t) => quotes.reduce((s, q) => s.split(q).join(" "), t));
  const own = ctx.brand.settings.wordsToAvoid.map((phrase) => ({ phrase, kind: "phrase", scope: "generic", reason: "The owner never uses this word." }));
  const matcher = bannedMatcher([...ctx.banned.filter((b) => b.scope !== "visual"), ...own]);
  // Customers may say what a brand should not, also when only part of their sentence is used
  const reviews = ctx.brand.facts.map((f) => (f.quote ?? "").toLowerCase()).filter(Boolean);
  const hits = cleaned.flatMap((t) => matcher.find(t)).filter((h) => !reviews.some((q) => q.includes(h.match.toLowerCase()))).map(({ match, scope, reason }) => ({ match, scope, reason }));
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

const plainWords = (t: string): string => (t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(" ");
/** Whether a source says it word for word. Sharing words is not enough when the checker sees a contradiction: "waterproof" and "not waterproof" share theirs. */
const isQuoted = (claim: string, sources: string[]): boolean => { const c = ` ${plainWords(claim)} `; return c.trim().includes(" ") && sources.some((s) => ` ${plainWords(s)} `.includes(c)); };

/**
 * The words alone, on the small model, before a picture is paid for. `approved` holds claims the owner typed in themselves.
 * It only speaks up about hard faults: a claim nothing backs, banned wording, an invented price, a real policy risk. It is a poor judge of taste,
 * so whether an ad is special enough is left to the strong model, which sees the finished ad.
 */
export async function checkWords(deps: GenDeps, ctx: GenContext, adId: string, o: { approved?: string[] } = {}): Promise<Check> {
  const { ad, concept } = await adConcept(deps, adId);
  const sources = await sourcesOf(deps, ctx, o.approved), { spoken, words } = textsOf(ctx, ad, sources);
  const shared = m.shared(ctx);
  const r = await deps.ai.llm.object({
    task: "critic_fast", promptKey: "critic_fast", schema: CriticFastLlm, schemaName: "CriticFastLlm", cacheable: shared.cacheable, ctx: callCtx(ctx, adId),
    vars: { ...shared.vars, ad: adAsText(ctx, ad), campaign: briefText(ctx, o.approved), rivals: m.rivalsText(ctx), platforms: m.platformText(ctx, concept.format), flagged: flaggedText(words), specialRules: m.specialRules(ctx) },
  });
  return judge(ctx, { ...r.object, cliches: [] }, { facts: shared.facts, words, spoken, said: adAsText(ctx, ad), sources, platforms: m.targetPlatforms(ctx, concept.format), version: r.promptVersion });
}

const pages = memo<string[]>(60_000, 50);
/** Everything a claim may rest on: the facts, the brief, what the owner confirmed, and every line of their own website. Only compared with, never shown to a model. */
export async function sourcesOf(deps: Pick<GenDeps, "db">, ctx: GenContext, approved: string[] = []): Promise<string[]> {
  const site = await pages.get(ctx.brand.brand.id, async () => {
    const rows = ok(await deps.db.from("web_pages").select("title, markdown, summary").eq("brand_id", ctx.brand.brand.id).eq("workspace_id", ctx.workspace.id).is("competitor_id", null).limit(60)) ?? [];
    return [...new Set(rows.flatMap((p) => [p.title ?? "", p.summary ?? "", ...(p.markdown ?? "").split(/\n+|(?<=[.!?])\s+/)]).map((t) => t.replace(/[#*_>|[\]]+/g, " ").replace(/\s+/g, " ").trim()).filter((t) => t.length > 2 && t.length < 600))];
  });
  const card = [ctx.brand.card.oneLiner, ctx.brand.card.whatTheySell];
  return [...m.allowedSources(ctx), m.campaignText(ctx), ...card, ...approved, ...site].filter(Boolean);
}

/** Prices and percentages that come from nowhere, found without a model. */
export async function inventedFigures(deps: GenDeps, ctx: GenContext, adId: string, approved: string[] = []): Promise<string[]> {
  return textsOf(ctx, (await adConcept(deps, adId)).ad, await sourcesOf(deps, ctx, approved)).words.inventedAmounts;
}

function textsOf(ctx: GenContext, ad: Row<"ads">, sources: string[]): { spoken: string[]; words: ReturnType<typeof wordCheck> } {
  const copy = copyOf(ad), spoken = scriptLines(scriptOf(ad)), frames = (copy.frames ?? []).flatMap((f) => [f.headline, f.sub ?? ""]).filter(Boolean);
  return { spoken, words: wordCheck(ctx, [...copyTexts(copy), ...frames, ...spoken], sources) };
}

/** The finished ad as people will see it, next to the product photo, on the strong model. */
export async function checkAd(deps: GenDeps, ctx: GenContext, adId: string, o: { approved?: string[]; film?: boolean } = {}): Promise<Check> {
  const { ad, concept } = await adConcept(deps, adId);
  const sources = await sourcesOf(deps, ctx, o.approved), { spoken, words } = textsOf(ctx, ad, sources);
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
      ...shared.vars, images: !files.length ? "None. This ad is text only." : listImages(finished.length, o.film ? "Frame" : finished.length > 1 ? "Card" : null, photos.length, unseenProduct(ctx) !== null), ad: adAsText(ctx, ad), campaign: briefText(ctx, o.approved), rivals: m.rivalsText(ctx),
      spec: !files.length ? "Text only, no picture." : ownPhoto ? "The business's own product photo, used as it is, with the words drawn over it by our engine. No scene was asked for, so a photo that shows something other than the words is fine." : specText(ad.visual_spec as unknown as VisualSpec),
      platforms: m.platformText(ctx, concept.format), flagged: flaggedText(words), specialRules: m.specialRules(ctx),
    },
  });
  // The brand's own photo cannot misrepresent its own product, and there is no other picture to put in its place
  const seen = ownPhoto && r.object.visual ? { ...r.object, visual: { problems: r.object.visual.problems.map((p) => ({ ...p, severity: "minor" as const })), productIntact: true, brandColours: true, garbledText: false, believable: true } } : r.object;
  return judge(ctx, seen, { facts: shared.facts, words, spoken, said: adAsText(ctx, ad), sources, platforms: m.targetPlatforms(ctx, concept.format), version: r.promptVersion });
}

/** A quick look at a raw picture on the small model, before the costly version is made from it. */
export async function checkPicture(deps: GenDeps, ctx: GenContext, adId: string, assetPath: string, aspect: AspectRatio): Promise<{ ok: boolean; productChanged: boolean; note: string; version: PromptUse }> {
  const { ad, concept } = await adConcept(deps, adId);
  const photos = subjectPhotos(ctx, `${concept.visualIdea} ${concept.offer}`, 1);
  const r = await deps.ai.llm.object({
    task: "critic_fast", promptKey: "critic", schema: CriticLlm, schemaName: "CriticLlm", ctx: callCtx(ctx, adId), images: await pictures([assetPath, ...photos.map((p) => p.storage_path as string)]),
    vars: {
      brandContext: m.brandText(ctx), facts: "Not needed for this check.", images: listImages(1, "A photo before any words are drawn on it, so judge only the photo", photos.length, unseenProduct(ctx) !== null), ad: "No words yet.", spec: `${specText(ad.visual_spec as unknown as VisualSpec)}\nShape: ${aspect}`,
      campaign: m.campaignText(ctx), rivals: "Not needed for this check.", platforms: m.targetPlatforms(ctx, concept.format).join(", "), flagged: "Nothing.", specialRules: m.specialRules(ctx),
    },
  });
  const v = r.object.visual;
  if (!v) return { ok: true, productChanged: false, note: "", version: r.promptVersion };
  const spoilt = v.problems.filter((p) => p.severity === "spoils_it");
  // Brand colours can still come from the panel and logo, so a photo alone is not failed for missing them
  const good = v.productIntact && !v.garbledText && v.believable && !spoilt.length;
  const note = good ? "" : [r.object.note.trim(), ...pictureFaults(v)].filter(Boolean).join(" ");
  return { ok: good, productChanged: !v.productIntact, note, version: r.promptVersion };
}

/** What to put right in a picture, in words. Never empty for one that was turned down: without a reason the same picture would be asked for again. */
function pictureFaults(v: NonNullable<CriticLlm["visual"]>): string[] {
  const told = v.problems.filter((p) => p.severity === "spoils_it"), seen = told.length ? told : v.problems;
  return [...seen.map((p) => `${p.what} (${p.where})`), v.productIntact ? "" : "The product no longer matches its photo. Copy it exactly.", v.garbledText ? "Remove every made-up word and letter, and leave that surface plain." : "", v.believable ? "" : "It does not look like a real photo."].filter(Boolean);
}

interface Evidence { facts: ReturnType<typeof m.shared>["facts"]; words: ReturnType<typeof wordCheck>; spoken: string[]; /** The whole ad as text. */ said: string; sources: string[]; platforms: string[]; version: PromptUse }
/**
 * The model says what it noticed; what that means for the ad is decided here. A claim counts only when the ad makes it and nothing the owner or their
 * website says backs it. It stops the ad when a buyer would be misled: a fact says otherwise, a figure from nowhere, an award, a guarantee, a result, a rival.
 * A detail of the product counts too while the owner asks for facts only. A turn of phrase is sent back once and then left for the owner to judge. Taste never stops an ad.
 */
export function judge(ctx: Pick<GenContext, "settings" | "special" | "brand">, c: CriticFastLlm | CriticLlm, e: Evidence): Check {
  const { words, sources } = e;
  const strict = ctx.brand.settings.claimStrictness === "strict" || ctx.special.length > 0;
  // A misleading claim may be reported in other words than the ad's; a mild one has to be in there
  const open = c.claims.filter((x) => !x.supported && (!MILD_CLAIMS.includes(x.kind) || isInAd(x.claim, e.said)) && !(x.kind === "contradicts_a_fact" ? isQuoted : isBacked)(x.claim, sources));
  const untrue = [...open.filter((x) => !MILD_CLAIMS.includes(x.kind) || (strict && x.kind === "product_detail") || unsupportedNumbers(x.claim, sources).length > 0).map((x) => x.claim)];
  for (const amount of words.inventedAmounts) if (!untrue.some((x) => x.includes(amount))) untrue.push(amount);
  const unproven = open.map((x) => x.claim).filter((x) => !untrue.includes(x));
  const risks = c.policyRisks.filter((r) => r.severity === "high"), everywhere = risks.filter((r) => r.platform === null || e.platforms.every((p) => p === r.platform));

  const full = criticFromLlm(c, { facts: e.facts, banned: words.hits, minSpecificity: ctx.settings.specificityFloor });
  const reviews = ctx.brand.facts.map((f) => (f.quote ?? "").toLowerCase()).filter(Boolean);
  const bannedPhrases = full.bannedPhrases.filter((p) => !reviews.some((q) => q.includes(p.toLowerCase())));
  // Nearly any ad could be copied by a rival, so that alone is only said about one with little else in it
  const dull = full.specificity < ctx.settings.specificityFloor, copied = !c.swapTest.pass && full.specificity <= ctx.settings.specificityFloor;

  const visual = "visual" in c ? c.visual : null, spoilt = visual?.problems.filter((p) => p.severity === "spoils_it") ?? [];
  const broken = visual !== null && (!visual.productIntact || visual.garbledText), plain = visual !== null && !broken && (!visual.believable || spoilt.length > 0);

  const script = e.spoken.join("\n").toLowerCase(), inScript = (t: string) => script.length > 0 && script.includes(t.toLowerCase());
  const partsOf = (wrong: string[], general: boolean): Part[] => [...(wrong.some((t) => !inScript(t)) || (general && !wrong.length) ? ["words" as const] : []), ...(wrong.some(inScript) ? ["script" as const] : [])];
  const hard: Part[] = [...(broken ? ["picture" as const] : []), ...partsOf(untrue, everywhere.length > 0)];
  const soft: Part[] = [...(plain ? ["picture" as const] : []), ...partsOf([...unproven, ...bannedPhrases], dull || copied || risks.length > everywhere.length)];
  const redo = [...new Set([...hard, ...soft])];
  const grade: Grade = hard.length ? "fail" : soft.length ? "weak" : "pass";
  const note = !redo.length ? "" : [
    c.note.trim(), ...untrue.map((x) => `Nothing backs "${x}". Cut it or use a fact.`), ...unproven.map((x) => `No fact says "${x}". Say it with a fact, or leave it out.`), bannedPhrases.length ? `Do not use: ${bannedPhrases.map((p) => `"${p}"`).join(", ")}.` : "",
    ...risks.map((r) => `${r.platform ?? "Any platform"} would object: ${r.risk}`), copied ? `A rival could run this: ${c.swapTest.reason}` : "", ...(visual && (broken || plain) ? pictureFaults(visual).map((f) => `Picture: ${f}`) : []),
  ].filter(Boolean).join("\n");
  const claims = [...full.claims.filter((x) => untrue.includes(x.claim) || isInAd(x.claim, e.said)).map((x) => ({ ...x, supported: !untrue.includes(x.claim) && !unproven.includes(x.claim) })), ...untrue.filter((x) => !c.claims.some((y) => y.claim === x)).map((claim) => ({ claim, supported: false, factId: null }))];
  return {
    grade, redo, hard, note, version: e.version, untrue, unproven,
    // What is kept is what the owner sees about this ad, so only what was held against it
    verdict: { ...full, pass: grade === "pass", claims, bannedPhrases, swapTest: copied ? full.swapTest : { ...full.swapTest, pass: true }, policyRisks: full.policyRisks.filter((r) => r.severity === "high"), note: grade === "pass" ? "" : note, visual: full.visual && { ...full.visual, artifacts: spoilt.map((p) => `${p.what} (${p.where})`) } },
  };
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

const listImages = (made: number, label: string | null, photos: number, unseen: boolean): string => [
  ...Array.from({ length: made }, (_, i) => `${i + 1}. ${label ? (made > 1 ? `${label} ${i + 1} of the finished ad.` : `${label}.`) : "The finished ad."}`),
  ...Array.from({ length: photos }, (_, i) => `${made + i + 1}. ${unseen ? "A photo of the business, not of the product." : "The real product photo."}`), unseen ? "There is no photo of the product. A picture that shows it, or something a buyer would take for it, is invented." : photos ? "" : "There is no product photo to compare with.",
].filter(Boolean).join("\n");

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
