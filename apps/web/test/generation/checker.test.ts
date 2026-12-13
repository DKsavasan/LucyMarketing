import { describe, expect, it } from "vitest";
import type { CriticFastLlm, CriticLlm } from "@marketone/core";
import type { LlmClient } from "@marketone/integrations";
import { captionText, coveredText, safeAreaFor } from "@/server/generation/aspects.ts";
import { judge, wordCheck } from "@/server/generation/critic.ts";
import { cleanCopy, nameLetters, namesAnAd, shortName, withoutLabels } from "@/server/generation/labels.ts";
import { subjectPhotos, unseenProduct } from "@/server/generation/photos.ts";
import { warmFirst } from "@/server/generation/warm.ts";

const FACTS = [{ text: "The Northmill One costs £189", value: null, quote: null, rating: null }, { text: "It has 38 grind settings", value: null, quote: null, rating: null }, { text: "A customer review", value: null, quote: "A game changer, and quieter than my kettle", rating: 5 }];
const SITE = ["Every burr is cut from hardened steel in our own workshop.", "The hopper is not dishwasher safe."];
const context = (o: { strict?: boolean } = {}) => ({
  settings: { specificityFloor: 5 }, special: [], banned: [{ phrase: "game changer", kind: "phrase", scope: "generic", reason: "Everyone says it" }],
  brand: { settings: { claimStrictness: o.strict ? "strict" : "standard", wordsToAvoid: [], mustMention: [] }, facts: FACTS, products: [], card: { name: "Northmill" } },
}) as unknown as Parameters<typeof wordCheck>[0] & Parameters<typeof judge>[0];

const SAID = "38 settings, one dial. Burrs cut from hardened steel in our own workshop. It grinds a little cooler than you expect.";
const good = { details: ["38 settings"], specificity: 8, swapTest: { pass: true, reason: "" }, cliches: [], claims: [], policyRisks: [], note: "" } as unknown as CriticFastLlm;
const claim = (text: string, kind: CriticFastLlm["claims"][number]["kind"], supported = false) => ({ claim: text, supported, source: null, kind });
const sheet = { text: "", idFor: () => null } as unknown as Parameters<typeof judge>[2]["facts"];
const check = (over: Partial<CriticLlm>, o: { said?: string; strict?: boolean; platforms?: string[] } = {}) => {
  const ctx = context(o), said = o.said ?? SAID, sources = [...FACTS.flatMap((f) => [f.text, f.quote ?? ""]).filter(Boolean), ...SITE];
  return judge(ctx, { ...good, ...over } as CriticFastLlm, { facts: sheet, words: wordCheck(ctx, [said], sources), spoken: [], said, sources, platforms: o.platforms ?? ["meta", "tiktok"], version: { templateKey: "critic", version: 2 } });
};

describe("what may stop an ad", () => {
  it("lets through what the website says, also when the checker missed it", () => {
    expect(check({ claims: [claim("Burrs cut from hardened steel in our own workshop", "product_detail")] })).toMatchObject({ grade: "pass", unproven: [] });
  });
  it("leaves a loose detail to the owner and names the exact words", () => {
    const c = check({ claims: [claim("It grinds a little cooler than you expect", "loose_wording")] });
    expect(c).toMatchObject({ grade: "weak", hard: [], redo: ["words"], unproven: ["It grinds a little cooler than you expect"] });
  });
  it("stops an award, a guarantee, a result or a word about a rival that nothing backs", () => {
    for (const [text, kind] of [["Voted best in Britain", "award_or_ranking"], ["Guaranteed for life", "certificate_or_guarantee"], ["Sleep better from day one", "health_or_money_result"], ["Others skip the last step", "about_a_rival"]] as const)
      expect(check({ claims: [claim(text, kind)] }, { said: `${SAID} ${text}.` }), text).toMatchObject({ grade: "fail", hard: ["words"] });
  });
  it("does not take shared words for proof when a source says the opposite", () => {
    const said = `${SAID} The hopper is dishwasher safe.`;
    expect(check({ claims: [claim("The hopper is dishwasher safe", "contradicts_a_fact")] }, { said })).toMatchObject({ grade: "fail", hard: ["words"] });
  });
  it("finds a price from nowhere without a model", () => {
    expect(check({}, { said: `${SAID} Now £149.` })).toMatchObject({ grade: "fail", hard: ["words"] });
    expect(check({}, { said: `${SAID} £189.` }).grade).toBe("pass");
  });
  it("never stops an ad for taste, and lets customers use words a brand should not", () => {
    expect(check({ specificity: 2, cliches: ["one dial"], swapTest: { pass: false, reason: "Any grinder could say it" } })).toMatchObject({ grade: "weak", hard: [] });
    expect(check({}, { said: `${SAID} "A game changer, and quieter than my kettle"` }).grade).toBe("pass");
  });
  it("stops an ad for rules only when no platform would take it", () => {
    const risk = (platform: "tiktok" | null) => [{ platform, risk: "Shows a fight", severity: "high" as const }];
    expect(check({ policyRisks: risk("tiktok") as never }).grade).toBe("weak");
    expect(check({ policyRisks: risk(null) as never }).grade).toBe("fail");
  });
  it("stops a picture of another product, not one with a small flaw", () => {
    const look = { problems: [], productIntact: true, brandColours: true, garbledText: false, believable: true };
    const seen = (visual: object) => check({ seen: "A grinder", visual: { ...look, ...visual } } as never);
    expect(seen({ productIntact: false })).toMatchObject({ grade: "fail", hard: ["picture"] });
    expect(seen({ problems: [{ what: "Odd shadow", where: "left", severity: "minor" }] }).grade).toBe("pass");
    expect(seen({ believable: false })).toMatchObject({ grade: "weak", hard: [] });
    // The next try is drawn from the note, so it is there even when the checker left its own empty
    expect(seen({ garbledText: true, problems: [{ what: "Made-up words on the box", where: "right", severity: "minor" }] }).note).toMatch(/Made-up words on the box \(right\)[^]*Remove every made-up word/);
    for (const fault of [{ productIntact: false }, { garbledText: true }, { believable: false }]) expect(seen(fault).note, JSON.stringify(fault)).not.toBe("");
  });
  it("holds back a product detail without a source while the owner wants facts only, never ordinary wording", () => {
    const said = "It grinds a little cooler than you expect";
    expect(check({ claims: [claim(said, "product_detail")] }, { strict: true }).grade).toBe("fail");
    expect(check({ claims: [claim(said, "product_detail")] }).grade).toBe("weak");
    expect(check({ claims: [claim(said, "loose_wording")] }, { strict: true }).grade).toBe("weak");
  });
});

describe("labels from our own lists", () => {
  it("never reach the words of an ad", () => {
    for (const [from, to] of [["A: Two clicks for espresso", "Two clicks for espresso"], ["Variant B - quieter than the kettle", "Quieter than the kettle"], ["Headline: Grind late, drink now", "Grind late, drink now"], ["Built in Leeds [F4]", "Built in Leeds"], ["38 settings (version 2)", "38 settings"], ["[C] One dose in", "One dose in"]])
      expect(withoutLabels(from as string)).toBe(to);
  });
  it("leaves real words alone", () => {
    for (const text of ["A grinder for life", "Vitamin B for mornings", "Plan B coffee", "I grind at 7", "A/B tested? No, just good", "Why does cafe coffee taste round?", "Version 2 is here"]) expect(withoutLabels(text)).toBe(text);
  });
  it("cleans every place of an ad, and lets cards count", () => {
    const copy = { platforms: { meta: { headline: "B: 38 settings", body: "Hook: One dial. [F2]", button: "SHOP_NOW" } }, overlay: { headline: "Ad A: One dial", sub: "Made in Leeds (F4)", price: "£189", button: "Shop now" }, frames: [{ headline: "1. Tip the beans", sub: null }] };
    const out = cleanCopy(copy as never) as typeof copy;
    expect(out.platforms.meta).toMatchObject({ headline: "38 settings", body: "One dial." });
    expect(out.overlay).toMatchObject({ headline: "One dial", sub: "Made in Leeds", price: "£189" });
    expect(out.frames[0]?.headline).toBe("1. Tip the beans");
  });
  it("turns a letter in a note into what the ad says", () => {
    expect(nameLetters("B is clearer than ad A", "B", new Map([["A", "Two clicks"], ["B", "One dial"]]))).toBe('This ad is clearer than "Two clicks"');
    expect(namesAnAd("B is clearer than the rest")).toBe(true);
    expect(namesAnAd("It says it is quiet, and I have a baby")).toBe(false);
  });
  it("calls a product what a buyer would call it", () => { expect(shortName("Northmill One - Black / 120V")).toBe("Northmill One"); expect(shortName("Mug")).toBe("Mug"); });
});

describe("parts of a picture the app covers", () => {
  const platformRows = [
    { key: "tiktok", safe_area: { top: 0.12, bottom: 0.34, left: 0.11, right: 0.11, buttons: { width: 0.17, height: 0.56 } } }, { key: "snapchat", safe_area: { top: 0.08, bottom: 0.17, left: 0.06, right: 0.06, buttons: { width: 0, height: 0 } } },
    { key: "meta", safe_area: { top: 0.14, bottom: 0.35, left: 0.06, right: 0.06, buttons: { width: 0.12, height: 0.5 } } }, { key: "x", safe_area: null },
  ] as unknown as Parameters<typeof safeAreaFor>[0]["platformRows"];
  it("takes the strictest edge of the apps one file runs in", () => {
    expect(safeAreaFor({ platformRows }, ["tiktok", "meta"])).toEqual({ top: 0.14, bottom: 0.35, left: 0.11, right: 0.11, buttons: { width: 0.17, height: 0.56 } });
    expect(safeAreaFor({ platformRows }, ["snapchat"])).toMatchObject({ bottom: 0.17 });
    expect(safeAreaFor({ platformRows }, ["x"])).toBeNull();
  });
  it("tells the photographer too, only for tall pictures", () => {
    expect(coveredText({ platformRows }, [{ aspect: "9:16", platforms: ["tiktok"] }])).toContain("34%");
    expect(coveredText({ platformRows }, [{ aspect: "1:1", platforms: ["meta"] }])).toBe("");
  });
  it("says where the captions of a film really land, which is higher where an app covers more", () => {
    expect(captionText({ platformRows }, "9:16", [{ aspect: "9:16", platforms: ["tiktok", "meta"] }])).toMatch(/from 52% to 63%.*between 14% and 52%/);
    expect(captionText({ platformRows }, "9:16", [{ aspect: "9:16", platforms: ["x"] }])).toContain("to 74%");
    expect(captionText({ platformRows }, "1:1", [])).toContain("from 77% to 88%");
  });
});

describe("photos of what is on sale", () => {
  const photo = (id: string, product_id: string | null, meta = {}) => ({ id, product_id, kind: product_id ? "product_photo" : "photo", description: "", tags: [], width: 1200, height: 1200, storage_path: id, usable: true, consent: true, mime: "image/jpeg", meta });
  const boots = { id: "boots", name: "Fell Boots - Brown", kind: "product", category: null, meta: {} }, sandals = { ...boots, id: "sandals", name: "Shore Sandals" }, app = { ...boots, id: "app", name: "Trail planner app" };
  const ctx = (photos: ReturnType<typeof photo>[], o: { product?: typeof boots | null; products?: (typeof boots)[] } = {}) => ({
    photos, product: o.product === undefined ? boots : o.product, brand: { products: o.products ?? [boots, sandals], card: { name: "Harrow" }, settings: { realPeople: false }, brand: { positioning: {}, described: null } },
  }) as unknown as Parameters<typeof subjectPhotos>[0];
  const ids = (c: ReturnType<typeof ctx>) => subjectPhotos(c, "boots on a hill").map((p) => p.id);
  it("never stands another product in for the one being sold", () => {
    expect(ids(ctx([photo("s1", "sandals")]))).toEqual([]);
    expect(ids(ctx([photo("s1", "sandals"), photo("b1", "boots")]))).toEqual(["b1"]);
  });
  it("knows when nothing shows the product, and uses only what the owner added in its place", () => {
    const found = photo("site", null), added = photo("shop", null, { uploadedBy: "owner" });
    expect(unseenProduct(ctx([photo("s1", "sandals"), found]))).toBe("Fell Boots");
    expect(ids(ctx([found]))).toEqual([]);
    expect(ids(ctx([found, added]))).toEqual(["shop"]);
    expect(unseenProduct(ctx([photo("b1", "boots")]))).toBeNull();
  });
  it("takes uploads as photos of the only thing on sale, and asks for none of an app", () => {
    expect(unseenProduct(ctx([photo("up", null, { uploadedBy: "owner" })], { products: [boots] }))).toBeNull();
    expect(unseenProduct(ctx([], { product: app }))).toBeNull();
    expect(unseenProduct(ctx([], { product: null }))).toBeNull();
  });
});

describe("sharing one long context", () => {
  const call = (cacheable?: string, promptKey = "copy") => ({ task: "copy", promptKey, cacheable }) as unknown as Parameters<LlmClient["object"]>[0];
  const client = () => {
    const open: (() => void)[] = [];
    const llm = { object: () => new Promise((done) => open.push(() => done({ object: {} }))) } as unknown as LlmClient;
    return { llm, open };
  };
  const tick = () => new Promise((r) => setTimeout(r, 5));
  it("sends the first call ahead and the others once its context is stored", async () => {
    const { llm, open } = client(), warm = warmFirst(llm);
    const all = [1, 2, 3].map(() => warm.object(call("a long brand context, one")));
    await tick();
    expect(open).toHaveLength(1);
    open[0]?.();
    await tick();
    expect(open).toHaveLength(3);
    open.forEach((done) => done());
    await Promise.all(all);
  });
  it("does not hold up other work, or wait for ever", async () => {
    const { llm, open } = client(), warm = warmFirst(llm, { leadMs: 10 });
    void warm.object(call("a long brand context, two")); void warm.object(call("a long brand context, two")); void warm.object(call("a long brand context, two", "critic")); void warm.object(call());
    await tick();
    expect(open).toHaveLength(3);
    await new Promise((r) => setTimeout(r, 30));
    expect(open).toHaveLength(4);
  });
});
