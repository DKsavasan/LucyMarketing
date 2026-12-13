import { z } from "zod";
import { BusinessModel, type BrandCard, type BuyerBrief, type CreativeSettings, type Positioning } from "../domain/brand.ts";
import { AdTraits, VideoScript, VisualSpec, type AdCopy, type ConceptDraft, type CriticVerdict } from "../domain/campaign.ts";
import type { BroxItem, BroxQuestionKey, BroxTwinAnswer } from "../domain/brox.ts";
import { AdFormat, Goal, Platform } from "../domain/platforms.ts";
import { graphemeLength, words } from "../engine/text.ts";

/**
 * What the model returns for each prompt in supabase/prompts/creative, and the functions that turn it into domain types.
 * The `*Llm` schemas stay inside what structured outputs accept: closed objects, no optional keys, no records, no numeric or
 * length limits. Those limits are applied here, in the `*FromLlm` functions.
 * The model cites facts, phrases and ads by short refs (F1, P2, A). The sheets below make the refs and turn them back into ids.
 */

// ---------- Sheets: numbered lists the model can cite ----------

export interface RefSheet { text: string; refs: string[]; /** Accepts a ref ("F3", "[f3]") or a real id. */ idFor(ref: string | null | undefined): string | null; refFor(id: string): string | null }

export function refSheet<T>(rows: readonly T[], o: { label: (i: number) => string; id: (row: T) => string; line: (row: T) => string }): RefSheet {
  const refs = rows.map((_, i) => o.label(i));
  const ids = rows.map(o.id);
  const toId = new Map(refs.map((r, i) => [r.toUpperCase(), ids[i]!]));
  return {
    refs, text: rows.length ? rows.map((r, i) => `[${refs[i]}] ${o.line(r)}`).join("\n") : "None.",
    idFor(ref) {
      if (!ref) return null;
      const clean = ref.trim().replace(/^\[|\]$/g, "").trim();
      return toId.get(clean.toUpperCase()) ?? (ids.includes(clean) ? clean : null);
    },
    refFor(id) { const i = ids.indexOf(id); return i < 0 ? null : refs[i]!; },
  };
}

export interface FactLike { id: string; kind: string; text: string; value?: string | null; quote?: string | null; attribution?: string | null; rating?: number | null }
export const factSheet = (facts: readonly FactLike[]): RefSheet => refSheet(facts, {
  label: (i) => `F${i + 1}`, id: (f) => f.id,
  line: (f) => [`(${f.kind}) ${f.text}`, f.value && !f.text.includes(f.value) ? `Value: ${f.value}.` : "", f.quote ? `Exact words: "${f.quote}"${f.attribution ? ` (${f.attribution})` : ""}` : "", f.rating != null ? `Rating: ${f.rating}.` : ""].filter(Boolean).join(" "),
});

/** idFor returns the phrase itself, because domain types store the buyer's words and not an id. */
export const phraseSheet = (phrases: readonly { text: string; kind: string }[]): RefSheet =>
  refSheet(phrases, { label: (i) => `P${i + 1}`, id: (p) => p.text, line: (p) => `(${p.kind}) "${p.text}"` });

const letter = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : `${String.fromCharCode(64 + Math.floor(i / 26))}${String.fromCharCode(65 + (i % 26))}`);
/** Ads as a twin sees them. Shuffle the items first: refs follow the order given. The intended message is left out on purpose. */
export const itemSheet = (items: readonly BroxItem[]): RefSheet => refSheet(items, {
  label: letter, id: (i) => i.itemId,
  line: (i) => [`Seen on ${i.platform}`, `Headline: ${i.headline}`, `Text: ${i.body}`, i.offer ? `Offer: ${i.offer}` : "", i.button ? `Button: ${i.button}` : "", `Picture: ${i.visualDescription}`, i.script ? `What is said and shown: ${i.script}` : ""].filter(Boolean).join("\n"),
});

export interface FrameworkLike { key: string; name: string; description: string; when_to_use: string; slots: unknown; hook_types: string[]; example?: string | null }
export const FrameworkSlot = z.object({ key: z.string(), ask: z.string(), source: z.enum(["fact", "phrase", "product", "objection", "number"]), required: z.boolean() });
export type FrameworkSlot = z.infer<typeof FrameworkSlot>;
export const frameworkSlots = (slots: unknown): FrameworkSlot[] => z.array(FrameworkSlot).catch([]).parse(slots);
export const frameworkSheet = (rows: readonly FrameworkLike[]): string => rows.map((f) =>
  [`${f.key} (${f.name}): ${f.description}`, `Use when: ${f.when_to_use}`, `Hook types: ${f.hook_types.join(", ")}`, ...frameworkSlots(f.slots).map((s) => `- ${s.key}${s.required ? "" : " (optional)"}, from ${s.source}: ${s.ask}`), f.example ? `Example from another business: ${f.example}` : ""].filter(Boolean).join("\n")).join("\n\n");

/** One row of the playbooks table. */
export const PlaybookAngle = z.object({ key: z.string(), label: z.string(), goals: z.array(Goal), idea: z.string(), needs: z.string() });
export type PlaybookAngle = z.infer<typeof PlaybookAngle>;
export const Playbook = z.object({
  key: z.string(), label: z.string(), match: z.object({ businessModel: z.array(BusinessModel).optional(), goals: z.array(Goal).optional(), stage: z.array(z.string()).optional() }),
  angles: z.array(PlaybookAngle), formats: z.partialRecord(Platform, z.array(AdFormat)), proof_to_find: z.array(z.string()), pitfalls: z.array(z.string()),
  seasonality: z.array(z.object({ when: z.string(), months: z.array(z.number()), why: z.string() })),
});
export type Playbook = z.infer<typeof Playbook>;

const list = (items: readonly string[] | null | undefined): string => (items?.length ? items.join("; ") : "none");
const lean = (value: number, low: string, high: string): string => (value < 35 ? low : value > 65 ? high : `between ${low} and ${high}`);
export function brandSheet(b: { card: BrandCard; positioning?: Positioning | null; settings?: CreativeSettings | null }): string {
  const { card, positioning: p, settings: s } = b;
  return [
    `Name: ${card.name}`, `What they sell: ${card.whatTheySell}`, `In one line: ${card.oneLiner}`, `For: ${list(card.whoItsFor)}`,
    p ? `Promise: ${p.promise}\nPrice level: ${p.priceTier}\nWhat sets them apart: ${list(p.differentiators)}` : "",
    `Voice: ${list(card.voice.adjectives)}. ${card.voice.summary}`, `Voice, do: ${list(card.voice.do)}`, `Voice, do not: ${list(card.voice.dont)}`, `Lines from their own site: ${list(card.voice.examples.map((e) => `"${e}"`))}`,
    `Colours: ${list(card.colors.map((c) => `${c.hex} ${c.role}`))}`,
    s ? `Tone: ${lean(s.tonePlayful, "serious", "playful")}, ${lean(s.toneBold, "calm", "bold")}\nWords to use: ${list(s.wordsToUse)}\nWords to avoid: ${list(s.wordsToAvoid)}\nEvery ad must mention: ${list(s.mustMention)}\nClaims: ${s.claimStrictness}\nPeople in pictures: ${s.realPeople ? "allowed" : "not allowed"}\nPhotos: ${s.ownPhotosOnly ? "only the brand's own photos" : "new scenes allowed"}\nLearned from the owner's edits: ${list(s.voicePreferences.map((v) => v.rule))}` : "",
  ].filter(Boolean).join("\n");
}
export const audienceSheet = (g: { name: string; description: string; brief: BuyerBrief }): string => [
  `${g.name}: ${g.description}`, `Situation: ${g.brief.situation}`, `What they want done: ${g.brief.jobToBeDone}`, `Pains: ${list(g.brief.pains)}`, `Result they want: ${g.brief.desiredResult}`, `Objections: ${list(g.brief.objections)}`, `How they say it: ${list(g.brief.phrases.map((p) => `"${p}"`))}`,
].join("\n");

export interface PlatformCopyRules { platform: Platform; name: string; feedStyle?: string | null; limits: { field: string; max: number }[]; buttons: string[]; notes?: string[] }
export const platformSheet = (rows: readonly PlatformCopyRules[]): string => rows.map((r) =>
  [`${r.platform} (${r.name})`, r.feedStyle ? `Feed: ${r.feedStyle}` : "", `Limits in characters: ${r.limits.length ? r.limits.map((l) => `${l.field} ${l.max}`).join(", ") : "none given"}`, `Buttons allowed: ${r.buttons.length ? r.buttons.join(", ") : "any short label"}`, ...(r.notes ?? [])].filter(Boolean).join("\n")).join("\n\n");

/** For the `banned` and `visualBans` vars. Patterns are left out: the prompts describe those shapes in words, and bannedMatcher() checks them afterwards. */
export const bannedSheet = (rows: readonly { phrase: string; kind: string; scope: string }[], scope: "generic" | "visual"): string =>
  rows.filter((r) => r.scope === scope && r.kind === "phrase").map((r) => r.phrase).join("; ") || "None.";

export const conceptSheet = (c: ConceptDraft, facts: RefSheet): string => [
  `Angle: ${c.angle}`, `Framework: ${c.frameworkKey}`, `Hook: ${c.hook}`, `Offer: ${c.offer}`, `Button: ${c.button}`, `Format: ${c.format}`, `Picture idea: ${c.visualIdea}`,
  `Facts it stands on: ${c.factIds.map((id) => facts.refFor(id) ?? id).join(", ")}`, c.buyerPhrase ? `Buyer phrase: "${c.buyerPhrase}"` : "", c.answersObjection ? `Answers the objection: ${c.answersObjection}` : "",
  ...Object.entries(c.slots).map(([k, v]) => `${k}: ${v}`),
].filter(Boolean).join("\n");

// ---------- Concepts ----------

export const ConceptLlm = z.object({
  frameworkKey: z.string().describe("A key from the frameworks list"),
  angle: z.string().describe("A key from the angles list. A new snake_case key is allowed only when explores is true"),
  slots: z.array(z.object({ key: z.string(), value: z.string() })).describe("The framework's slots, filled"),
  hook: z.string().describe("The first words the buyer reads or hears"),
  offer: z.string().describe("What the buyer gets and on what terms, in one line"),
  button: z.string(),
  visualIdea: z.string().describe("What the camera sees: subject, place, moment, light"),
  format: AdFormat,
  factRefs: z.array(z.string()).describe("Refs of the facts used, such as F3"),
  phraseRef: z.string().nullable().describe("Ref of the buyer phrase used, such as P2"),
  answersObjection: z.string().nullable(),
  explores: z.boolean().describe("True when it tries something this brand has not tried"),
});
export type ConceptLlm = z.infer<typeof ConceptLlm>;
export const ConceptsLlm = z.object({ concepts: z.array(ConceptLlm) });
export type ConceptsLlm = z.infer<typeof ConceptsLlm>;

export interface ConceptSources { facts: RefSheet; phrases: RefSheet; frameworks: readonly { key: string; slots: unknown }[] }
export type ConceptResult = { ok: true; concept: ConceptDraft } | { ok: false; hook: string; reason: string };
export function conceptFromLlm(c: ConceptLlm, s: ConceptSources): ConceptResult {
  const fail = (reason: string): ConceptResult => ({ ok: false, hook: c.hook, reason });
  const framework = s.frameworks.find((f) => f.key === c.frameworkKey);
  if (!framework) return fail(`Unknown framework ${c.frameworkKey}`);
  const factIds = resolveRefs(c.factRefs, s.facts);
  if (!factIds.length) return fail("It cites no fact from the facts bank");
  const slots: Record<string, string> = {};
  for (const { key, value } of c.slots) if (value.trim()) slots[key] = value.trim();
  const missing = frameworkSlots(framework.slots).filter((x) => x.required && !slots[x.key]).map((x) => x.key);
  if (missing.length) return fail(`Empty slots: ${missing.join(", ")}`);
  return { ok: true, concept: {
    angle: c.angle.trim(), frameworkKey: c.frameworkKey, hook: plainText(c.hook), offer: plainText(c.offer), button: plainText(c.button), visualIdea: c.visualIdea.trim(), format: c.format,
    factIds, buyerPhrase: s.phrases.idFor(c.phraseRef), answersObjection: blankToNull(c.answersObjection), explores: c.explores, slots,
  } };
}
/** Keeps the usable concepts and says why the others were dropped. `enoughExplores` is checked against the share asked for. */
export function conceptsFromLlm(r: ConceptsLlm, s: ConceptSources, want: { count: number; exploreShare: number }): { concepts: ConceptDraft[]; dropped: { hook: string; reason: string }[]; enough: boolean; enoughExplores: boolean } {
  const concepts: ConceptDraft[] = []; const dropped: { hook: string; reason: string }[] = []; const hooks = new Set<string>();
  for (const raw of r.concepts) {
    const result = conceptFromLlm(raw, s);
    if (!result.ok) { dropped.push({ hook: result.hook, reason: result.reason }); continue; }
    const same = loose(result.concept.hook);
    if (hooks.has(same)) { dropped.push({ hook: raw.hook, reason: "Same hook as another concept" }); continue; }
    hooks.add(same); concepts.push(result.concept);
  }
  const explores = concepts.filter((c) => c.explores).length;
  return { concepts, dropped, enough: concepts.length >= want.count, enoughExplores: explores >= Math.ceil(concepts.length * want.exploreShare) };
}

// ---------- Design references and the picture ----------

export const ReferenceQueryLlm = z.object({
  query: z.string().describe("Natural language search for the layout, light and mood wanted"),
  category: z.string().nullable().describe("One value from the category list"),
  styles: z.array(z.string()), colors: z.array(z.string()), typography: z.array(z.string()), moods: z.array(z.string()), industries: z.array(z.string()),
  backupQuery: z.string().describe("A shorter, broader search used without filters when the first finds too little"),
  lookFor: z.string().describe("What to take from a good result, in one sentence"),
});
export type ReferenceQueryLlm = z.infer<typeof ReferenceQueryLlm>;
export interface PanoFacets { categories: string[]; styles: string[]; colors: string[]; typography: string[]; moods: string[]; industries: string[] }
export interface ReferenceSearch { query: string; category?: string; styles?: string[]; colors?: string[]; typography?: string[]; moods?: string[]; industries?: string[] }
/** Returns searches from narrow to broad. Values that are not real facet values are removed, because PANO matches filters exactly. */
export function referenceQueryFromLlm(q: ReferenceQueryLlm, facets: PanoFacets): { searches: ReferenceSearch[]; lookFor: string } {
  const known = (values: string[], allowed: string[]): string[] => [...new Set(values.flatMap((v) => allowed.find((a) => loose(a) === loose(v)) ?? []))];
  const category = known(q.category ? [q.category] : [], facets.categories)[0];
  const base: ReferenceSearch = { query: q.query.trim(), ...(category ? { category } : {}) };
  const narrow: ReferenceSearch = { ...base };
  for (const key of ["styles", "colors", "typography", "moods", "industries"] as const) { const v = known(q[key], facets[key]); if (v.length) narrow[key] = v; }
  const broad: ReferenceSearch = { query: q.backupQuery.trim() || base.query, ...(category ? { category } : {}) };
  const searches = [narrow, base, broad].filter((x, i, all) => x.query && all.findIndex((y) => JSON.stringify(y) === JSON.stringify(x)) === i);
  return { searches, lookFor: q.lookFor.trim() };
}

export interface ReferenceLike { id: string; title: string; summary: string; layout?: string | null; hierarchy?: string | null; takeaway?: string | null; styles?: string[]; moods?: string[]; typography?: string[]; palette?: string[] }
export const referenceSheet = (rows: readonly ReferenceLike[]): RefSheet => refSheet(rows, {
  label: (i) => `R${i + 1}`, id: (r) => r.id,
  line: (r) => [`${r.title}. ${r.summary}`, r.layout ? `Layout: ${r.layout}` : "", r.hierarchy ? `Order of attention: ${r.hierarchy}` : "", r.takeaway ? `Worth taking: ${r.takeaway}` : "", r.typography?.length ? `Type: ${r.typography.join(", ")}` : "", r.moods?.length ? `Mood: ${r.moods.join(", ")}` : "", r.styles?.length ? `Style: ${r.styles.join(", ")}` : ""].filter(Boolean).join(" "),
});

const overlay = VisualSpec.shape.overlay.shape;
export const VisualSpecLlm = z.object({
  subject: z.string().describe("The product or person, named, with what must stay true to the photo"),
  scene: z.string().describe("The real place and moment, with two or three ordinary objects that belong there"),
  composition: z.string().describe("Where the subject sits, how large it is, what is cropped, where the space for text is"),
  focalPoint: z.string(), lighting: z.string().describe("Source, direction, time of day, hardness"), camera: z.string().describe("Distance, height, lens feel, depth of field"),
  mood: z.array(z.string()), palette: z.array(z.object({ hex: z.string().describe("Six-digit hex"), role: z.string() })),
  overlay: z.object({ template: overlay.template, textZone: overlay.textZone, textColor: z.string(), panelColor: z.string().nullable(), headlineScale: overlay.headlineScale }),
  negatives: z.array(z.string()), finish: z.string().describe("What makes it look photographed and not generated"),
  frames: z.array(z.string()).describe("Carousel only: what each photo shows, in order. Empty for a single image or video"),
  borrowed: z.array(z.object({ reference: z.string().describe("Ref such as R1"), takeaway: z.string().describe("The one idea taken from it") })),
});
export type VisualSpecLlm = z.infer<typeof VisualSpecLlm>;

const NEUTRALS = ["#ffffff", "#111111"];
export function normalizeHex(value: string | null | undefined): string | null {
  const m = value?.trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i)?.[1]?.toLowerCase();
  if (!m) return null;
  return `#${m.length === 3 ? [...m].map((c) => c + c).join("") : m}`;
}
const rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const nearest = (hex: string, allowed: string[]): string => {
  const from = rgb(hex);
  const distance = (h: string) => rgb(h).reduce((sum, v, i) => sum + (v - from[i]!) ** 2, 0);
  return allowed.reduce((best, h) => (distance(h) < distance(best) ? h : best));
};
/** Text and panel colours are locked to the brand's own colours, white or near-black. */
export function specFromLlm(s: VisualSpecLlm, o: { brandColors: readonly string[]; references?: RefSheet }): { spec: VisualSpec; frames: string[]; takeaways: { referenceId: string; takeaway: string }[] } {
  const allowed = [...o.brandColors.flatMap((c) => normalizeHex(c) ?? []), ...NEUTRALS];
  const lock = (value: string | null): string | null => { const hex = normalizeHex(value); return hex && nearest(hex, allowed); };
  const spec: VisualSpec = {
    subject: s.subject, scene: s.scene, composition: s.composition, focalPoint: s.focalPoint, lighting: s.lighting, camera: s.camera, mood: s.mood, negatives: s.negatives, finish: s.finish,
    palette: s.palette.flatMap((p) => { const hex = normalizeHex(p.hex); return hex ? [{ hex, role: p.role }] : []; }),
    overlay: { template: s.overlay.template, textZone: s.overlay.textZone, textColor: lock(s.overlay.textColor) ?? NEUTRALS[1]!, panelColor: lock(s.overlay.panelColor), headlineScale: s.overlay.headlineScale },
  };
  const takeaways = s.borrowed.flatMap((b) => { const referenceId = o.references?.idFor(b.reference); return referenceId ? [{ referenceId, takeaway: b.takeaway }] : []; });
  return { spec, frames: s.frames.filter((f) => f.trim()), takeaways };
}

export const ImagePromptLlm = z.object({
  prompt: z.string().describe("The full prompt for the image model"),
  negatives: z.array(z.string()).describe("Short phrases for models that accept a negative prompt. The prompt must work without them"),
  altText: z.string().describe("One plain sentence saying what the finished picture shows"),
});
export type ImagePromptLlm = z.infer<typeof ImagePromptLlm>;

// ---------- Video ----------

export const VideoScriptLlm = z.object({
  hookFrame: z.string().describe("The very first frame, already in motion"),
  shots: z.array(z.object({ seconds: z.number(), visual: z.string(), motion: z.string(), voiceover: z.string(), caption: z.string() })),
  musicMood: z.string(), voice: z.string(),
});
export type VideoScriptLlm = z.infer<typeof VideoScriptLlm>;
/** Keeps the shots inside what the video models accept and the whole inside `maxSeconds`. */
export function scriptFromLlm(s: VideoScriptLlm, o: { maxSeconds: number }): VideoScript {
  const shots: VideoScript["shots"] = []; let left = o.maxSeconds;
  for (const shot of s.shots.slice(0, 5)) {
    if (left < 2) break;
    const seconds = Math.min(10, left, Math.max(2, Math.round(shot.seconds)));
    shots.push({ seconds, visual: shot.visual, motion: shot.motion, voiceover: plainText(shot.voiceover), caption: plainText(shot.caption) }); left -= seconds;
  }
  return VideoScript.parse({ hookFrame: s.hookFrame, shots, musicMood: s.musicMood, voice: s.voice });
}

// ---------- Copy ----------

export const CopyLlm = z.object({
  platforms: z.array(z.object({ platform: Platform, headline: z.string(), body: z.string(), button: z.string() })),
  overlay: z.object({ headline: z.string().describe("The words on the picture"), sub: z.string().nullable(), price: z.string().nullable(), button: z.string().nullable() }),
  frames: z.array(z.object({ headline: z.string(), sub: z.string().nullable() })).describe("Carousel only: the words on each frame, in order"),
  factRefs: z.array(z.string()).describe("Every fact the text relies on"),
});
export type CopyLlm = z.infer<typeof CopyLlm>;
export interface CopyResult { copy: AdCopy; frames: { headline: string; sub: string | null }[]; factIds: string[]; /** Asked for but not written. */ missing: Platform[] }
export function copyFromLlm(c: CopyLlm, o: { platforms: readonly Platform[]; facts: RefSheet; brandName?: string | null; displayUrl?: string | null }): CopyResult {
  const platforms: AdCopy["platforms"] = {};
  for (const p of c.platforms) {
    if (!o.platforms.includes(p.platform) || platforms[p.platform]) continue;
    platforms[p.platform] = { headline: plainText(p.headline), body: plainText(p.body), button: plainText(p.button), brandName: o.brandName ?? null, displayUrl: o.displayUrl ?? null };
  }
  return {
    copy: { platforms, overlay: { headline: plainText(c.overlay.headline), sub: blankToNull(c.overlay.sub), price: blankToNull(c.overlay.price), button: blankToNull(c.overlay.button) } },
    frames: c.frames.map((f) => ({ headline: plainText(f.headline), sub: blankToNull(f.sub) })), factIds: resolveRefs(c.factRefs, o.facts), missing: o.platforms.filter((p) => !platforms[p]),
  };
}

export const HookRewriteLlm = z.object({ hooks: z.array(z.object({
  hook: z.string(), hookType: AdTraits.shape.hookType, overlay: z.string().describe("The same idea as words on the picture"), factRefs: z.array(z.string()), why: z.string().describe("What it does that the old hook did not"),
})) });
export type HookRewriteLlm = z.infer<typeof HookRewriteLlm>;
export const hooksFromLlm = (r: HookRewriteLlm, facts: RefSheet) => r.hooks.filter((h) => h.hook.trim()).map((h) => ({ hook: plainText(h.hook), hookType: h.hookType, overlay: plainText(h.overlay), factIds: resolveRefs(h.factRefs, facts), why: h.why }));

export const ShortenLlm = z.object({ versions: z.array(z.string()).describe("From longest to shortest"), lost: z.string().nullable().describe("Meaning that had to go, or null") });
export type ShortenLlm = z.infer<typeof ShortenLlm>;
/** The longest version that fits, or null. Pass `measure` when a platform counts characters its own way. */
export function pickShortened(r: ShortenLlm, limit: number, measure: (text: string) => number = graphemeLength): string | null {
  const fits = r.versions.map(plainText).filter((v) => v && measure(v) <= limit);
  return fits.length ? fits.reduce((best, v) => (measure(v) > measure(best) ? v : best)) : null;
}

// ---------- The critic ----------

/** Text to run through bannedMatcher(). `allow` holds exact customer quotes and product names, which may contain banned words. */
export const copyTexts = (copy: AdCopy, allow: readonly string[] = []): string[] =>
  [...Object.values(copy.platforms).flatMap((p) => (p ? [p.headline, p.body] : [])), copy.overlay.headline, copy.overlay.sub, copy.overlay.price]
    .filter((t): t is string => !!t?.trim()).map((t) => allow.reduce((text, a) => (a.trim() ? text.split(a).join(" ") : text), t));

/** The last two are for the owner to judge. The others would mislead a buyer, so nothing here backing them is enough to stop the ad. */
export const CLAIM_KINDS = ["contradicts_a_fact", "award_or_ranking", "certificate_or_guarantee", "health_or_money_result", "customers_or_numbers", "about_a_rival", "product_detail", "loose_wording"] as const;
export const MILD_CLAIMS: readonly (typeof CLAIM_KINDS)[number][] = ["product_detail", "loose_wording"];
const criticText = {
  details: z.array(z.string()).describe("Every concrete detail found: numbers, names, places, exact terms, buyer words"),
  specificity: z.number().describe("0 to 10"),
  swapTest: z.object({ pass: z.boolean().describe("False when a rival could run it after changing only the name"), reason: z.string() }),
  cliches: z.array(z.string()).describe("Exact words copied from the ad"),
  claims: z.array(z.object({
    claim: z.string().describe("The ad's own words"), supported: z.boolean(), source: z.string().nullable().describe("A fact ref such as F4, BRIEF when the campaign brief states it, or null"),
    kind: z.enum(CLAIM_KINDS).describe("What an unbacked claim is. contradicts_a_fact when a fact or the brief says otherwise. loose_wording for opinions and everyday phrases nobody would check"),
  })),
  policyRisks: z.array(z.object({ platform: Platform.nullable(), risk: z.string(), severity: z.enum(["low", "high"]) })),
  note: z.string().describe("The instruction for the next try. Empty when nothing needs to change"),
};
export const CriticFastLlm = z.object(criticText);
export type CriticFastLlm = z.infer<typeof CriticFastLlm>;
const { details: _details, ...criticShort } = criticText;
export const CriticLlm = z.object({
  seen: z.string().describe("What is actually in the picture, in two sentences at most, before judging it"),
  visual: z.object({
    problems: z.array(z.object({ what: z.string(), where: z.string(), severity: z.enum(["minor", "spoils_it"]) })),
    productIntact: z.boolean(), brandColours: z.boolean(), garbledText: z.boolean(), believable: z.boolean().describe("Would a buyer take it for a real photo or a real designed ad"),
  }).nullable().describe("Null when no picture was given"),
  ...criticShort,
});
export type CriticLlm = z.infer<typeof CriticLlm>;
/** The pass mark is decided here and not by the model, so the bar is the same for every ad. `minSpecificity` comes from the caller. */
export function criticFromLlm(c: CriticFastLlm | CriticLlm, o: { facts: RefSheet; /** What bannedMatcher() found. Only the generic scope fails an ad here; give policy hits to the critic to check. */ banned: readonly { match: string; scope: string }[]; minSpecificity: number }): CriticVerdict {
  const visual = "visual" in c ? c.visual : null;
  const claims = c.claims.map((x) => { const factId = o.facts.idFor(x.source); return { claim: x.claim, supported: x.supported && (factId !== null || x.source?.trim().toUpperCase() === "BRIEF"), factId }; });
  const bannedPhrases = [...new Set([...o.banned.filter((h) => h.scope === "generic").map((h) => h.match), ...c.cliches])];
  const specificity = Math.min(10, Math.max(0, c.specificity));
  const visualOk = !visual || (visual.productIntact && visual.brandColours && visual.believable && !visual.garbledText && !visual.problems.some((p) => p.severity === "spoils_it"));
  return {
    pass: !bannedPhrases.length && specificity >= o.minSpecificity && c.swapTest.pass && claims.every((x) => x.supported) && !c.policyRisks.some((r) => r.severity === "high") && visualOk,
    bannedPhrases, specificity, swapTest: c.swapTest, claims, policyRisks: c.policyRisks, note: c.note.trim(),
    visual: visual && { artifacts: [...visual.problems.map((p) => `${p.what} (${p.where})`), ...(visual.believable ? [] : ["Does not look like a real photo"])], productIntact: visual.productIntact, brandColours: visual.brandColours, garbledText: visual.garbledText },
  };
}

// ---------- Traits ----------

export const TraitTagLlm = z.object({
  hookType: AdTraits.shape.hookType, style: AdTraits.shape.style, angle: z.string().describe("A key from the angles list"),
  hasPerson: z.boolean(), hasPrice: z.boolean(), hasProof: z.boolean(), realProductPhoto: z.boolean(), concreteOffer: z.boolean(),
});
export type TraitTagLlm = z.infer<typeof TraitTagLlm>;
/** Format, framework, length and word count are known, so they are never asked of the model. */
export function traitsFromLlm(t: TraitTagLlm, known: { format: AdFormat; framework: string; copy: AdCopy; lengthSeconds?: number | null }): AdTraits {
  const longest = Math.max(0, ...Object.values(known.copy.platforms).map((p) => (p ? words(`${p.headline} ${p.body}`).length : 0)));
  return { ...t, format: known.format, framework: known.framework, lengthSeconds: known.lengthSeconds ?? null, wordCount: longest };
}

// ---------- Edits by talking ----------

export const AdEditLlm = z.object({
  changes: z.array(z.object({ path: z.string().describe("A path in the ad, such as platforms.meta.headline, overlay.sub or frames.0.headline"), value: z.string() })).describe("Only the fields that change"),
  visualNote: z.string().nullable().describe("What to change in the picture, or null"),
  scriptNote: z.string().nullable().describe("What to change in the video, or null"),
  newClaims: z.array(z.string()).describe("Things the owner asked to say that are not in the facts"),
  preference: z.string().nullable().describe("A rule worth remembering for this brand's future ads, or null"),
  reply: z.string().describe("One sentence to the owner saying what changed, or why nothing did"),
});
export type AdEditLlm = z.infer<typeof AdEditLlm>;
/** Locks are paths too: "overlay.headline" locks one field, "platforms.meta" a branch, "platforms.*.button" every platform's button, "visual" the picture and "script" the video. */
export function isLocked(path: string, locks: readonly string[]): boolean {
  const parts = path.split(".");
  return locks.some((lock) => { const l = lock.split("."); return l.length <= parts.length && l.every((p, i) => p === "*" || p === parts[i]); });
}
/** A carousel keeps the words of its own cards next to the copy. The overlay is its last card. */
type CopyWithCards = AdCopy & { frames?: { headline: string; sub: string | null }[] };
export interface AdEditResult<C extends AdCopy = AdCopy> { copy: C; changed: { path: string; before: string | null; after: string | null }[]; skipped: { path: string; why: "locked" | "unknown" }[]; visualNote: string | null; scriptNote: string | null; newClaims: string[]; preference: string | null; reply: string }
const EDITABLE: Record<string, { keys: string[]; required: string[] }> = {
  platforms: { keys: ["headline", "body", "button", "brandName", "displayUrl"], required: ["headline", "body", "button"] },
  overlay: { keys: ["headline", "sub", "price", "button"], required: ["headline"] },
  frames: { keys: ["headline", "sub"], required: ["headline"] },
};
export function adEditFromLlm<C extends CopyWithCards>(e: AdEditLlm, o: { copy: C; locks: readonly string[] }): AdEditResult<C> {
  const copy = structuredClone(o.copy); const changed: AdEditResult["changed"] = []; const skipped: AdEditResult["skipped"] = [];
  for (const { path, value } of e.changes) {
    const parts = path.split("."), [root = "", a = "", b] = parts;
    const target = root === "platforms" ? copy.platforms[a as Platform] : root === "overlay" ? copy.overlay : root === "frames" && /^\d+$/.test(a) ? copy.frames?.[Number(a)] : undefined;
    const key = root === "overlay" ? a : b, rule = EDITABLE[root];
    if (!target || !rule || !key || !rule.keys.includes(key) || parts.length !== (root === "overlay" ? 2 : 3)) { skipped.push({ path, why: "unknown" }); continue; }
    if (isLocked(path, o.locks)) { skipped.push({ path, why: "locked" }); continue; }
    const fields = target as unknown as Record<string, string | null | undefined>;
    const required = rule.required.includes(key);
    const before = fields[key] ?? null; const after = blankToNull(value);
    if ((required && after === null) || before === after) continue;
    fields[key] = after; changed.push({ path, before, after });
  }
  const note = (value: string | null, lock: string): string | null => {
    const text = blankToNull(value);
    if (text && isLocked(lock, o.locks)) { skipped.push({ path: lock, why: "locked" }); return null; }
    return text;
  };
  return { copy, changed, visualNote: note(e.visualNote, "visual"), scriptNote: note(e.scriptNote, "script"), skipped, newClaims: e.newClaims, preference: blankToNull(e.preference), reply: e.reply.trim() };
}

// ---------- The plain chatbot version, and the reasons ----------

export const GenericBaselineLlm = z.object({ headline: z.string(), body: z.string(), button: z.string(), imagePrompt: z.string() });
export type GenericBaselineLlm = z.infer<typeof GenericBaselineLlm>;

export const WhyPickedLlm = z.object({ ads: z.array(z.object({ ad: z.string().describe("Ref of the ad, such as A"), sentences: z.array(z.string()).describe("One or two plain sentences") })) });
export type WhyPickedLlm = z.infer<typeof WhyPickedLlm>;
export function whyFromLlm(r: WhyPickedLlm, ads: RefSheet): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const a of r.ads) { const id = ads.idFor(a.ad); if (id) out[id] = a.sentences.map(plainText).filter(Boolean).slice(0, 2); }
  return out;
}

// ---------- Audience twins ----------

export const TwinStance = z.enum(["looking_now", "open", "happy_with_current", "not_interested", "put_off"]);
export const TwinProfileLlm = z.object({
  age: z.number(), gender: z.string(), place: z.string().describe("Town or kind of area, and country"), household: z.string(), work: z.string(),
  life: z.string().describe("What is going on in their life, in two or three sentences"), money: z.string().describe("What is tight, what is easy, how they decide to spend"), rightNow: z.string().describe("What this week looks like"),
  platforms: z.array(Platform), mediaHabits: z.string().describe("When, where and how they scroll"), adAttitude: z.string().describe("What makes them skip, what has ever made them buy"),
  scepticism: z.number().describe("1 trusts easily, 5 trusts nothing"), priceSensitivity: z.number().describe("1 hardly looks at price, 5 price decides"),
  stance: TwinStance.describe("Where they stand on this kind of product"), history: z.string().describe("What they have bought, tried or been let down by here"),
  taste: z.string(), speech: z.string().describe("How they talk, with one line in their own words"),
  background: z.array(z.object({ question: z.string().describe("The key of the background question"), answer: z.string() })),
});
export type TwinProfileLlm = z.infer<typeof TwinProfileLlm>;
export const TwinProfilesLlm = z.object({ twins: z.array(TwinProfileLlm) });
export type TwinProfilesLlm = z.infer<typeof TwinProfilesLlm>;
export function twinFromLlm(t: TwinProfileLlm, o: { ageMin: number; ageMax: number; questions: readonly string[] }): TwinProfileLlm {
  return {
    ...t, age: Math.round(o.ageMax >= 65 ? Math.max(o.ageMin, t.age) : Math.min(o.ageMax, Math.max(o.ageMin, t.age))), scepticism: oneToFive(t.scepticism), priceSensitivity: oneToFive(t.priceSensitivity),
    background: t.background.filter((b, i, all) => o.questions.includes(b.question) && all.findIndex((x) => x.question === b.question) === i),
  };
}

const rated = z.object({ score: z.number().describe("1 to 5"), why: z.string() });
export const TwinAnswerLlm = z.object({
  gutReaction: z.string().describe("What went through your head while scrolling past all of them, before thinking"),
  items: z.array(z.object({
    item: z.string().describe("The ad's letter"),
    stop: rated, understanding: z.string().describe("What this ad offers, in one sentence, as you understood it"), relevance: rated, offer: rated, trust: rated,
    nextStep: z.enum(["tap", "save", "look_up_later", "scroll_past"]), nextStepWhy: z.string(), intent: rated, barrier: z.string(), feelings: z.array(z.string()).describe("Three words"),
  })),
  best: z.object({ item: z.string(), why: z.string() }), worst: z.object({ item: z.string(), why: z.string() }),
});
export type TwinAnswerLlm = z.infer<typeof TwinAnswerLlm>;
const NEXT_STEP = { tap: "Tap through", save: "Save it", look_up_later: "Look it up later", scroll_past: "Scroll past" } as const;
/** One row per ad and question. head_to_head rows carry score 5 for the pick and 1 for the least likely; other ads get none. */
export function twinAnswersFromLlm(a: TwinAnswerLlm, o: { twinRef: string; items: RefSheet }): BroxTwinAnswer[] {
  const out: BroxTwinAnswer[] = []; const done = new Set<string>();
  for (const i of a.items) {
    const itemId = o.items.idFor(i.item);
    if (!itemId || done.has(itemId)) continue;
    done.add(itemId);
    const add = (question: BroxQuestionKey, answer: string, score: number | null = null) => out.push({ twinRef: o.twinRef, itemId, question, score, answer: answer.trim() });
    for (const q of ["stop", "relevance", "offer", "trust", "intent"] as const) add(q, i[q].why, oneToFive(i[q].score));
    add("understanding", i.understanding); add("next_step", `${NEXT_STEP[i.nextStep]}. ${i.nextStepWhy}`.trim()); add("barrier", i.barrier); add("feeling", i.feelings.slice(0, 3).join(", "));
  }
  const best = o.items.idFor(a.best.item); const worst = o.items.idFor(a.worst.item);
  if (o.items.refs.length > 1) {
    if (best) out.push({ twinRef: o.twinRef, itemId: best, question: "head_to_head", score: 5, answer: a.best.why.trim() });
    if (worst && worst !== best) out.push({ twinRef: o.twinRef, itemId: worst, question: "head_to_head", score: 1, answer: a.worst.why.trim() });
  }
  return out;
}

export const StudySummaryLlm = z.object({
  items: z.array(z.object({
    item: z.string().describe("The ad's letter"),
    reasons: z.array(z.object({ text: z.string(), twins: z.array(z.string()).describe("Refs such as T4 of everyone who said this") })),
    objections: z.array(z.object({ text: z.string(), twins: z.array(z.string()) })),
    feelings: z.array(z.string()).describe("Most common first, one word each"),
    phrases: z.array(z.object({ words: z.string().describe("Copied exactly from the answer"), twin: z.string() })),
    misreadBy: z.array(z.string()).describe("Refs of people whose understanding does not match the intended message"),
  })),
  summary: z.string(), wrongAudience: z.string().nullable().describe("Why this group may be the wrong one to pay for, or null"),
});
export type StudySummaryLlm = z.infer<typeof StudySummaryLlm>;

export interface StudySheet { itemsText: string; answersText: string; items: RefSheet; twins: RefSheet }
export function studySheet(items: readonly BroxItem[], answers: readonly BroxTwinAnswer[]): StudySheet {
  const itemRefs = refSheet(items, { label: letter, id: (i) => i.itemId, line: (i) => `${i.headline}. ${i.body}\nPicture: ${i.visualDescription}\nMeant to say: ${i.intendedMessage}` });
  const twins = refSheet([...new Set(answers.map((a) => a.twinRef))], { label: (i) => `T${i + 1}`, id: (t) => t, line: (t) => t });
  const answersText = items.map((item) => {
    const rows = answers.filter((a) => a.itemId === item.itemId);
    const people = [...new Set(rows.map((r) => r.twinRef))].map((ref) => `[${twins.refFor(ref)}] ${rows.filter((r) => r.twinRef === ref).map((r) => `${r.question}${r.score != null ? ` ${r.score}` : ""}: ${r.answer}`).join(" | ")}`);
    return `Ad ${itemRefs.refFor(item.itemId)}\n${people.join("\n") || "No answers."}`;
  }).join("\n\n");
  return { itemsText: itemRefs.text, answersText, items: itemRefs, twins };
}
export interface StudySummary { summary: string; wrongAudience: string | null; items: { itemId: string; topReasons: string[]; objections: string[]; feelings: string[]; phrases: string[]; understoodCorrectly: number }[] }
/** A phrase survives only when that person really wrote it about that ad. Reasons and objections are ordered by how many people gave them. */
export function studySummaryFromLlm(s: StudySummaryLlm, sheet: StudySheet, answers: readonly BroxTwinAnswer[]): StudySummary {
  const items = s.items.flatMap((i) => {
    const itemId = sheet.items.idFor(i.item);
    if (!itemId) return [];
    const rows = answers.filter((a) => a.itemId === itemId); const people = new Set(rows.map((r) => r.twinRef));
    const real = (refs: string[]) => new Set(refs.flatMap((r) => { const id = sheet.twins.idFor(r); return id && people.has(id) ? [id] : []; }));
    const ranked = (groups: { text: string; twins: string[] }[]) => groups.map((g) => ({ text: plainText(g.text), n: real(g.twins).size })).filter((g) => g.n > 0 && g.text).sort((x, y) => y.n - x.n).map((g) => g.text);
    const phrases = i.phrases.filter((p) => { const twin = sheet.twins.idFor(p.twin); const said = loose(p.words); return !!said && rows.some((r) => r.twinRef === twin && loose(r.answer).includes(said)); }).map((p) => p.words.trim());
    return [{ itemId, topReasons: ranked(i.reasons), objections: ranked(i.objections), feelings: [...new Set(i.feelings.map((f) => f.trim().toLowerCase()).filter(Boolean))], phrases: [...new Set(phrases)], understoodCorrectly: people.size ? 1 - real(i.misreadBy).size / people.size : 0 }];
  });
  return { summary: s.summary.trim(), wrongAudience: blankToNull(s.wrongAudience), items };
}

// ---------- Shared ----------

/** Prompt key to output schema, as named in each prompt's front matter. */
export const CREATIVE_SCHEMAS = {
  concepts: ConceptsLlm, reference_query: ReferenceQueryLlm, visual_spec: VisualSpecLlm, image_prompt: ImagePromptLlm, video_script: VideoScriptLlm, copy: CopyLlm,
  critic_fast: CriticFastLlm, critic: CriticLlm, trait_tag: TraitTagLlm, ad_edit: AdEditLlm, hook_rewrite: HookRewriteLlm, shorten: ShortenLlm, generic_baseline: GenericBaselineLlm,
  why_picked: WhyPickedLlm, twin_profile: TwinProfilesLlm, twin_answer: TwinAnswerLlm, study_summary: StudySummaryLlm,
} as const;
export type CreativePromptKey = keyof typeof CREATIVE_SCHEMAS;

/** Long dashes become a comma, spaces are tidied, line breaks are kept. */
function plainText(text: string): string {
  return text.replace(/\s*—\s*/g, ", ").replace(/[ \t\u00a0]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
function blankToNull(text: string | null): string | null { const t = text ? plainText(text) : ""; return t && !/^(?:null|none|n\/a)$/i.test(t) ? t : null; }
function resolveRefs(refs: readonly string[], sheet: RefSheet): string[] { return [...new Set(refs.flatMap((r) => sheet.idFor(r) ?? []))]; }
function loose(text: string): string { return text.toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}' ]+/gu, " ").replace(/\s+/g, " ").trim(); }
function oneToFive(n: number): number { return Math.min(5, Math.max(1, Math.round(Number.isFinite(n) ? n : 1))); }
