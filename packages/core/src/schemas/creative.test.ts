import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AdCopy, AdTraits, BroxTwinAnswer, ConceptDraft, CriticVerdict, GOALS, ModelTask, PLATFORMS, VisualSpec, type BroxItem } from "../domain/index.ts";
import { bannedMatcher } from "../engine/text.ts";
import * as creative from "./creative.ts";
import {
  CREATIVE_SCHEMAS, FrameworkSlot, Playbook, adEditFromLlm, bannedSheet, conceptFromLlm, conceptSheet, conceptsFromLlm, copyFromLlm, copyTexts, criticFromLlm, factSheet, frameworkSheet, hooksFromLlm, isLocked,
  itemSheet, normalizeHex, phraseSheet, pickShortened, referenceQueryFromLlm, referenceSheet, scriptFromLlm, specFromLlm, studySheet, studySummaryFromLlm, traitsFromLlm, twinAnswersFromLlm, twinFromLlm, whyFromLlm,
  type ConceptLlm, type CriticLlm, type TwinAnswerLlm, type VisualSpecLlm,
} from "./creative.ts";

const root = join(import.meta.dirname, "../../../..");
const seed = readFileSync(join(root, "supabase/seeds/50_creative.sql"), "utf8");
const block = <T>(tag: string): T => JSON.parse(seed.split(`$${tag}$`)[1]!) as T;

const facts = factSheet([
  { id: "11111111-1111-4111-8111-111111111111", kind: "delivery", text: "Repairs dropped off before 10 are ready the same day" },
  { id: "22222222-2222-4222-8222-222222222222", kind: "review", text: "Review about the brakes", quote: "Stops on a coin now", attribution: "Ada", rating: 5 },
]);
const phrases = phraseSheet([{ text: "I need it to get to work", kind: "phrase" }]);
const frameworks = [{ key: "use_case_moment", slots: [{ key: "moment", ask: "When", source: "phrase", required: true }, { key: "detail", ask: "Spec", source: "fact", required: false }] }];
const concept: ConceptLlm = {
  frameworkKey: "use_case_moment", angle: "moment", slots: [{ key: "moment", value: "Tuesday, flat tyre" }], hook: "In by 10, ride it home tonight", offer: "Same-day repair", button: "Book now", visualIdea: "Bike on the counter",
  format: "image", factRefs: ["f1", "[F2]", "F9"], phraseRef: "P1", answersObjection: null, explores: false,
};

describe("schemas", () => {
  const walk = (node: unknown, visit: (n: Record<string, unknown>) => void): void => {
    if (Array.isArray(node)) { node.forEach((n) => walk(n, visit)); return; }
    if (node && typeof node === "object") { visit(node as Record<string, unknown>); Object.values(node).forEach((n) => walk(n, visit)); }
  };
  it.each(Object.entries(CREATIVE_SCHEMAS))("%s stays inside what structured outputs accept", (_key, schema) => {
    const json = z.toJSONSchema(schema) as Record<string, unknown>;
    let unions = 0;
    expect(json.type).toBe("object");
    walk(json, (n) => {
      if (n.type === "object") { expect(n.additionalProperties).toBe(false); expect([...(n.required as string[])].sort()).toEqual(Object.keys(n.properties as object).sort()); }
      if (n.anyOf) unions++;
      for (const bad of ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "minLength", "maxLength", "minItems", "maxItems", "pattern", "propertyNames", "default", "oneOf", "allOf"]) expect(n).not.toHaveProperty(bad);
    });
    expect(unions).toBeLessThanOrEqual(16);
  });
});

describe("prompt files", () => {
  const dir = join(root, "supabase/prompts/creative");
  const files = readdirSync(dir).filter((f) => f.endsWith(".md"));
  // A prompt that answers in plain words says "schema: text" and has nothing to check its answer against
  const answersInWords = (f: string) => /^schema: text$/m.test(readFileSync(join(dir, f), "utf8"));
  it("has one file per schema", () => expect(files.filter((f) => !answersInWords(f)).map((f) => f.replace(".md", "")).sort()).toEqual(Object.keys(CREATIVE_SCHEMAS).sort()));
  it.each(files)("%s is well formed", (file) => {
    const text = readFileSync(join(dir, file), "utf8");
    const m = /^---\n([\s\S]*?)\n---\n# System\n([\s\S]+?)\n# Template\n([\s\S]+)$/.exec(text)!;
    expect(m).not.toBeNull();
    const front = Object.fromEntries(m[1]!.split("\n").map((l) => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 1).trim()]));
    expect(Object.keys(front)).toEqual(["key", "task", "version", "schema", "vars", "notes"]);
    expect(front.key).toBe(file.replace(".md", ""));
    expect(ModelTask.options).toContain(front.task);
    expect((creative as Record<string, unknown>)[front.schema!]).toBe(CREATIVE_SCHEMAS[front.key as keyof typeof CREATIVE_SCHEMAS]);
    const used = [...new Set([...text.matchAll(/\{\{(\w+)\}\}/g)].map((x) => x[1]!))].sort();
    expect(front.vars!.split(",").map((v) => v.trim()).sort()).toEqual(used);
    expect(m[2]).not.toMatch(/\{\{/);
    expect(text).not.toMatch(/[—–]/);
    expect(text.match(/^# /gm)).toHaveLength(2);
  });
});

describe("seed rows", () => {
  it("frameworks use known hook types, goals, platforms and slot sources", () => {
    const rows = block<Record<string, unknown>[]>("frameworks");
    expect(rows.length).toBeGreaterThanOrEqual(12);
    for (const r of rows) {
      z.object({ key: z.string(), name: z.string(), description: z.string(), when_to_use: z.string(), example: z.string(), slots: z.array(FrameworkSlot).min(3), hook_types: z.array(AdTraits.shape.hookType).min(1), best_goals: z.array(z.enum(GOALS)).min(1), best_platforms: z.array(z.enum(PLATFORMS)).min(1) }).strict().parse(r);
    }
  });
  it("playbooks parse and cover every business model and goal", () => {
    const rows = z.array(Playbook.strict()).parse(block("playbooks"));
    for (const model of ["online_shop", "software", "local_service", "app", "lead_generation", "marketplace", "media", "nonprofit", "other"]) expect(rows.some((r) => (r.match.businessModel as string[] | undefined)?.includes(model))).toBe(true);
    for (const goal of GOALS) expect(rows.some((r) => !r.match.businessModel && r.match.goals?.includes(goal))).toBe(true);
    for (const r of rows) expect(Object.keys(r.formats).sort()).toEqual([...PLATFORMS].sort());
  });

  const groups = block<{ scope: string; kind: string; reason: string; items: string[] }[]>("banned");
  const rows = groups.flatMap((g) => g.items.map((phrase) => ({ phrase, kind: g.kind, scope: g.scope, reason: g.reason })));
  const matcher = bannedMatcher(rows);
  it("every pattern compiles and the list is long enough and has no repeats", () => {
    expect(matcher.invalid).toEqual([]);
    expect(rows.filter((r) => r.scope === "generic").length).toBeGreaterThanOrEqual(120);
    expect(new Set(rows.map((r) => r.phrase)).size).toBe(rows.length);
    expect(bannedSheet(rows, "visual")).toContain("glowing orbs");
  });
  it.each([
    "Unlock your potential", "Elevate your mornings", "A real game-changer", "It’s not just a lamp, it’s a lifestyle", "This isn't just a bag", "Not just a shoe but a statement", "Say goodbye to stains", "In today’s fast-paced world, time matters",
    "Revolutionize your workflow", "A seamless experience", "Fast. Simple. Reliable.", "No fees. No stress. Just coffee.", "Tired of slow drains?", "Coffee, reimagined.", "Less waiting, more riding", "Where comfort meets style", "Ready to start saving?", "The result? Clean floors", "Great mugs — now here", "Look no further", "Introducing the new kettle",
    "It's not about the shoe. It's about the run",
  ])("fails %s", (text) => expect(matcher.find(text, ["generic"])).not.toEqual([]));
  it.each([
    "In by 10, ride it home tonight.", "Unlock the front door with your phone", "Seamless leggings from 39", "Payroll for ten people, 29 a month", "The lid has a scratch. We took a photo of it.", "Money-back guarantee for 30 days", "Not for race bikes", "It isn't waterproof, so keep it inside", "4,212 kilometres before the sole wore through",
    "Nine lessons. That is the average here before someone takes the test.", "Dry, warm and back in the box by six",
  ])("lets %s through", (text) => expect(matcher.find(text, ["generic", "policy"])).toEqual([]));
  it.each([
    "Are you overweight?", "Results guaranteed", "We guarantee results in two weeks", "Lose 10 kg by summer", "Your skin before and after", "Last chance, ends tonight", "Only 3 left", "Earn $500 a day from home", "Clinically proven", "The #1 app for runners", "Because you’re over 50", "Cures your back pain", "Approved by Facebook", "You have won a prize",
  ])("flags the claim in %s", (text) => expect(matcher.find(text, ["policy"])).not.toEqual([]));
  it("the framework examples follow our own rules", () => {
    for (const f of block<{ key: string; example: string }[]>("frameworks")) expect({ key: f.key, hits: matcher.find(f.example, ["generic", "policy"]).map((h) => h.match) }).toEqual({ key: f.key, hits: [] });
  });
});

describe("concepts", () => {
  it("turns refs into ids and slots into a record", () => {
    const r = conceptFromLlm(concept, { facts, phrases, frameworks });
    if (!r.ok) throw new Error(r.reason);
    expect(ConceptDraft.parse(r.concept)).toMatchObject({ factIds: ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"], buyerPhrase: "I need it to get to work", slots: { moment: "Tuesday, flat tyre" } });
    expect(conceptSheet(r.concept, facts)).toContain("F1, F2");
  });
  it("drops concepts with no fact, an unknown framework, an empty slot or a repeated hook, and checks the explores share", () => {
    const r = conceptsFromLlm({ concepts: [concept, { ...concept, factRefs: ["F7"] }, { ...concept, frameworkKey: "nope" }, { ...concept, slots: [{ key: "moment", value: " " }] }, { ...concept, hook: "In by 10: ride it home tonight!" }, { ...concept, hook: "A second way in", explores: true }] }, { facts, phrases, frameworks }, { count: 2, exploreShare: 0.2 });
    expect(r.concepts).toHaveLength(2); expect(r.dropped).toHaveLength(4); expect(r.enough).toBe(true); expect(r.enoughExplores).toBe(true);
  });
  it("writes sheets a model can cite", () => {
    expect(facts.text).toContain('[F2] (review) Review about the brakes Exact words: "Stops on a coin now" (Ada) Rating: 5.');
    expect(facts.idFor("11111111-1111-4111-8111-111111111111")).toBe("11111111-1111-4111-8111-111111111111");
    expect(factSheet([]).text).toBe("None.");
    expect(frameworkSheet(block("frameworks"))).toContain("- detail, from fact: One spec that matters right then");
  });
});

describe("picture", () => {
  const spec: VisualSpecLlm = {
    subject: "s", scene: "s", composition: "c", focalPoint: "f", lighting: "l", camera: "c", mood: ["calm"], palette: [{ hex: "0A6", role: "door" }, { hex: "teal", role: "x" }],
    overlay: { template: "top_headline", textZone: "top", textColor: "#fafafa", panelColor: "#00616d", headlineScale: "l" }, negatives: [], finish: "grain", frames: [" "], borrowed: [{ reference: "R1", takeaway: "large type" }, { reference: "R8", takeaway: "x" }],
  };
  it("locks overlay colours to the brand, white or near-black", () => {
    const r = specFromLlm(spec, { brandColors: ["#00606B", "#FFCC00"], references: referenceSheet([{ id: "ref-1", title: "Poster", summary: "Big type" }]) });
    expect(VisualSpec.parse(r.spec).overlay).toMatchObject({ textColor: "#ffffff", panelColor: "#00606b" });
    expect(r.spec.palette).toEqual([{ hex: "#00aa66", role: "door" }]);
    expect(r.takeaways).toEqual([{ referenceId: "ref-1", takeaway: "large type" }]);
    expect(r.frames).toEqual([]);
    expect(normalizeHex("rgb(1,2,3)")).toBeNull();
  });
  it("keeps only real facet values and widens step by step", () => {
    const r = referenceQueryFromLlm({ query: "low object, big wall", category: "ad-creatives", styles: ["Minimal", "Nope"], colors: [], typography: [], moods: ["calm"], industries: [], backupQuery: "quiet poster", lookFor: "space" }, { categories: ["ad-creatives"], styles: ["minimal"], colors: [], typography: [], moods: ["Calm"], industries: [] });
    expect(r.searches).toEqual([{ query: "low object, big wall", category: "ad-creatives", styles: ["minimal"], moods: ["Calm"] }, { query: "low object, big wall", category: "ad-creatives" }, { query: "quiet poster", category: "ad-creatives" }]);
  });
  it("keeps a script inside its length", () => {
    const shot = { visual: "v", motion: "m", voiceover: "This came out — really", caption: "c" };
    const r = scriptFromLlm({ hookFrame: "h", musicMood: "m", voice: "v", shots: [{ ...shot, seconds: 1 }, { ...shot, seconds: 14 }, { ...shot, seconds: 6 }, { ...shot, seconds: 5 }] }, { maxSeconds: 15 });
    expect(r.shots.map((s) => s.seconds)).toEqual([2, 10, 3]);
    expect(r.shots[0]!.voiceover).toBe("This came out, really");
  });
});

const copy: AdCopy = AdCopy.parse({ platforms: { meta: { headline: "Old", body: "Body", button: "Shop now" }, reddit: { headline: "Title", body: "Text", button: "Learn more" } }, overlay: { headline: "Over", sub: "Sub", price: "29", button: null } });

describe("copy", () => {
  it("maps the platform list to a record, reports what is missing and ignores what was not asked for", () => {
    const r = copyFromLlm({ platforms: [{ platform: "meta", headline: "A — b", body: "x\n\n\n\ny", button: "Shop now" }, { platform: "x", headline: "n", body: "n", button: "n" }], overlay: { headline: "H", sub: "null", price: null, button: " " }, frames: [], factRefs: ["F1", "F1"] }, { platforms: ["meta", "tiktok"], facts, brandName: "Wheelhouse" });
    expect(AdCopy.parse(r.copy).platforms).toEqual({ meta: { headline: "A, b", body: "x\n\ny", button: "Shop now", brandName: "Wheelhouse", displayUrl: null } });
    expect(r).toMatchObject({ missing: ["tiktok"], factIds: ["11111111-1111-4111-8111-111111111111"], copy: { overlay: { sub: null, price: null, button: null } } });
  });
  it("picks the longest version that fits", () => {
    expect(pickShortened({ versions: ["Throw a bowl this Thursday, 48", "Your first bowl, 48", "Bowl, 48"], lost: null }, 20)).toBe("Your first bowl, 48");
    expect(pickShortened({ versions: ["too long"], lost: null }, 3)).toBeNull();
  });
  it("leaves customer quotes out of the word check", () => expect(copyTexts({ platforms: {}, overlay: { headline: 'She said "a game changer"' } }, ["a game changer"])).toEqual(['She said " "']));
  it("reads rewritten hooks and reasons", () => {
    expect(hooksFromLlm({ hooks: [{ hook: "Nine lessons", hookType: "number", overlay: "Nine", factRefs: ["F2"], why: "w" }] }, facts)[0]!.factIds).toEqual(["22222222-2222-4222-8222-222222222222"]);
    expect(whyFromLlm({ ads: [{ ad: "A", sentences: ["One.", "Two.", "Three."] }, { ad: "Z", sentences: ["x"] }] }, itemSheet([item("ad_1")]))).toEqual({ ad_1: ["One.", "Two."] });
  });
});

describe("edits", () => {
  it("applies only real, unlocked changes", () => {
    const r = adEditFromLlm({ changes: [{ path: "platforms.meta.headline", value: "New" }, { path: "platforms.reddit.headline", value: "New too" }, { path: "overlay.price", value: "" }, { path: "overlay.headline", value: "" }, { path: "platforms.tiktok.body", value: "x" }, { path: "platforms.meta.body", value: "Body" }, { path: "overlay.__proto__", value: "x" }], visualNote: "Warmer light", scriptNote: null, newClaims: [], preference: "null", reply: " Done. " }, { copy, locks: ["platforms.reddit", "visual"] });
    expect(r.changed).toEqual([{ path: "platforms.meta.headline", before: "Old", after: "New" }, { path: "overlay.price", before: "29", after: null }]);
    expect(r.skipped).toEqual([{ path: "platforms.reddit.headline", why: "locked" }, { path: "platforms.tiktok.body", why: "unknown" }, { path: "overlay.__proto__", why: "unknown" }, { path: "visual", why: "locked" }]);
    expect(r).toMatchObject({ visualNote: null, preference: null, reply: "Done." });
    expect(copy.platforms.meta!.headline).toBe("Old");
  });
  it("changes the words on a carousel's own cards, and only on cards it has", () => {
    const cards = { ...copy, frames: [{ headline: "One", sub: null }, { headline: "Two", sub: "Second line" }] };
    const r = adEditFromLlm({ changes: [{ path: "frames.0.headline", value: "First" }, { path: "frames.1.headline", value: "" }, { path: "frames.1.sub", value: "" }, { path: "frames.2.headline", value: "x" }, { path: "frames.0", value: "x" }, { path: "frames.length.headline", value: "x" }], visualNote: null, scriptNote: null, newClaims: [], preference: null, reply: "Done." }, { copy: cards, locks: [] });
    expect(r.changed).toEqual([{ path: "frames.0.headline", before: "One", after: "First" }, { path: "frames.1.sub", before: "Second line", after: null }]);
    expect(r.skipped.map((s) => s.path)).toEqual(["frames.2.headline", "frames.0", "frames.length.headline"]);
    expect(r.copy.frames).toEqual([{ headline: "First", sub: null }, { headline: "Two", sub: null }]);
    expect(cards.frames[0]!.headline).toBe("One");
    expect(adEditFromLlm({ changes: [{ path: "frames.0.headline", value: "First" }], visualNote: null, scriptNote: null, newClaims: [], preference: null, reply: "" }, { copy: cards, locks: ["frames.0.headline"] }).changed).toEqual([]);
    expect(adEditFromLlm({ changes: [{ path: "frames.0.headline", value: "First" }], visualNote: null, scriptNote: null, newClaims: [], preference: null, reply: "" }, { copy, locks: [] }).skipped).toEqual([{ path: "frames.0.headline", why: "unknown" }]);
  });
  it("understands branch and wildcard locks", () => {
    expect(isLocked("platforms.meta.button", ["platforms.*.button"])).toBe(true);
    expect(isLocked("platforms.meta.body", ["platforms.*.button"])).toBe(false);
    expect(isLocked("overlay.sub", ["overlay"])).toBe(true);
    expect(isLocked("overlay", ["overlay.sub"])).toBe(false);
  });
});

describe("critic", () => {
  const good: CriticLlm = {
    seen: "A bike", visual: { problems: [{ what: "odd shadow", where: "left", severity: "minor" }], productIntact: true, brandColours: true, garbledText: false, believable: true },
    specificity: 12, swapTest: { pass: true, reason: "The 10 o'clock rule" }, cliches: [], claims: [{ claim: "Same day", supported: true, source: "F1", kind: "product_detail" }, { claim: "Free check", supported: true, source: "brief", kind: "product_detail" }], policyRisks: [{ platform: null, risk: "r", severity: "low" }], note: "",
  };
  const check = (c: CriticLlm, banned: { match: string; scope: string }[] = []) => CriticVerdict.parse(criticFromLlm(c, { facts, banned, minSpecificity: 6 }));
  it("passes a good ad and clamps the score", () => expect(check(good)).toMatchObject({ pass: true, specificity: 10, claims: [{ factId: "11111111-1111-4111-8111-111111111111" }, { supported: true, factId: null }] }));
  it.each<[string, Partial<CriticLlm>]>([
    ["a claim with a made-up source", { claims: [{ claim: "x", supported: true, source: "F9", kind: "product_detail" }] }], ["a failed swap test", { swapTest: { pass: false, reason: "" } }], ["a low score", { specificity: 5 }], ["a cliche", { cliches: ["world class"] }],
    ["a high policy risk", { policyRisks: [{ platform: "meta", risk: "x", severity: "high" }] }], ["a changed product", { visual: { ...good.visual!, productIntact: false } }], ["a picture nobody believes", { visual: { ...good.visual!, believable: false } }],
  ])("fails %s", (_name, change) => expect(check({ ...good, ...change }).pass).toBe(false));
  it("fails on the word filter's generic finds and leaves policy finds to the critic", () => {
    expect(check(good, [{ match: "unlock", scope: "generic" }]).pass).toBe(false);
    expect(check(good, [{ match: "ends today", scope: "policy" }]).pass).toBe(true);
  });
  it("builds traits from labels and what is already known", () => {
    const t = traitsFromLlm({ hookType: "offer", style: "ugc", angle: "risk", hasPerson: false, hasPrice: true, hasProof: false, realProductPhoto: true, concreteOffer: true }, { format: "image", framework: "demo", copy });
    expect(AdTraits.parse(t)).toMatchObject({ wordCount: 2, framework: "demo", lengthSeconds: null });
  });
});

function item(itemId: string): BroxItem { return { itemId, platform: "meta", headline: `Headline ${itemId}`, body: "Body", visualDescription: "A bike", imageUrls: [], intendedMessage: "Same-day repair" }; }

describe("twins", () => {
  const items = [item("ad_2"), item("ad_1")];
  const sheet = itemSheet(items);
  const r = (score: number, why: string) => ({ score, why });
  const row = (letter: string): TwinAnswerLlm["items"][number] => ({ item: letter, stop: r(4.4, "the ticket on the bell"), understanding: "Same-day repair", relevance: r(0, "no bike"), offer: r(3, "fair"), trust: r(9, "ok"), nextStep: "scroll_past", nextStepWhy: "Busy", intent: r(1, "no"), barrier: "I don’t own a bike, honestly", feelings: ["bored", "fine", "ok", "extra"] });
  const answers = twinAnswersFromLlm({ gutReaction: "meh", items: [row("A"), row("B"), row("B"), row("Q")], best: { item: "B", why: "cheaper" }, worst: { item: "A", why: "dull" } }, { twinRef: "tw_1", items: sheet });
  it("never shows a twin the intended message", () => expect(sheet.text).not.toContain("Same-day repair"));
  it("gives one row per question, with letters turned into ids and scores kept in range", () => {
    answers.forEach((a) => BroxTwinAnswer.parse(a));
    expect(answers).toHaveLength(9 * 2 + 2);
    expect(answers.find((a) => a.itemId === "ad_2" && a.question === "trust")!.score).toBe(5);
    expect(answers.find((a) => a.question === "relevance")!.score).toBe(1);
    expect(answers.filter((a) => a.question === "head_to_head")).toEqual([{ twinRef: "tw_1", itemId: "ad_1", question: "head_to_head", score: 5, answer: "cheaper" }, { twinRef: "tw_1", itemId: "ad_2", question: "head_to_head", score: 1, answer: "dull" }]);
  });
  it("keeps only words people really wrote and counts people per reason", () => {
    const all = [...answers, ...answers.map((a) => ({ ...a, twinRef: "tw_2" }))];
    const study = studySheet(items, all);
    expect(study.answersText).toContain("[T2] stop 4: the ticket on the bell");
    const s = studySummaryFromLlm({
      items: [{ item: "A", reasons: [{ text: "One person", twins: ["T1"] }, { text: "Two people", twins: ["T1", "T2", "T2"] }, { text: "Nobody", twins: ["T9"] }], objections: [], feelings: ["Bored", "bored "], phrases: [{ words: "I don't own a bike", twin: "T1" }, { words: "I love this bike", twin: "T1" }], misreadBy: ["T2", "T7"] }],
      summary: " Sum ", wrongAudience: "None",
    }, study, all);
    expect(s).toEqual({ summary: "Sum", wrongAudience: null, items: [{ itemId: "ad_2", topReasons: ["Two people", "One person"], objections: [], feelings: ["bored"], phrases: ["I don't own a bike"], understoodCorrectly: 0.5 }] });
  });
  it("keeps profiles inside the audience and the scales", () => {
    const t = twinFromLlm({ age: 71.4, gender: "woman", place: "p", household: "h", work: "w", life: "l", money: "m", rightNow: "r", platforms: ["meta"], mediaHabits: "m", adAttitude: "a", scepticism: 8, priceSensitivity: 0, stance: "open", history: "h", taste: "t", speech: "s", background: [{ question: "q1", answer: "a" }, { question: "q1", answer: "b" }, { question: "zz", answer: "c" }] }, { ageMin: 25, ageMax: 44, questions: ["q1"] });
    expect(t).toMatchObject({ age: 44, scepticism: 5, priceSensitivity: 1, background: [{ question: "q1", answer: "a" }] });
  });
});
