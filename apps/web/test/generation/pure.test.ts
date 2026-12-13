import sharp from "sharp";
import { describe, expect, it } from "vitest";
import type { AdCopy, AdFormat, BroxItemResult } from "@marketone/core";
import type { RuleRow } from "@marketone/connectors";
import { kept, pickMasters } from "@/server/generation/aspects.ts";
import { planCalls } from "@/server/generation/concepts.ts";
import { keepLocked, nameFor, replaceOpening } from "@/server/generation/copy.ts";
import { stableId } from "@/server/generation/ids.ts";
import { applyLimits, buttonLabel, cutToFit, nearestButton } from "@/server/generation/limits.ts";
import { blend, judgeWeight, keptBackReason, pastResult, pick, score, type Candidate, type GradeRow } from "@/server/generation/rank.ts";
import { isBacked, isInAd } from "@/server/generation/critic.ts";
import { drawOwnPhoto, isCutout, ownPhotoLayout } from "@/server/generation/own-photo.ts";
import { factsAbout, factsFor } from "@/server/generation/material.ts";
import { generationSettings } from "@/server/generation/settings.ts";
import { isField, isLock } from "@/server/generation/review.ts";

const item = (s: number, understood = 0.9): BroxItemResult => ({ ref: "x", rank: 1, score: s, questions: { stopping: s, relevance: s, believability: s, clarity: s, intent: s, brandFit: s }, understoodCorrectly: understood, topReasons: ["It names the dial."], objections: ["Too dear."], quotes: [], themes: [] }) as unknown as BroxItemResult;
const idea = (id: string, s: number, o: Partial<Candidate> = {}): Candidate => ({ id, angle: id, framework: id, format: "image", explores: false, hook: id, judge: item(s), past: null, ...o });
const grade = (o: Partial<GradeRow> = {}): GradeRow => ({ sector: "retail", platform: "all", round: 2, comparisons: 20, weight: 0.6, created_at: "2026-11-01", ...o });

describe("how much the audience test counts", () => {
  it("starts from what is known about the sector and is taken over by graded campaigns", () => {
    const start = judgeWeight({ sectorPrior: 0.7, grades: [], platforms: ["meta"], round: 2 });
    expect(start).toBeCloseTo(0.4);
    expect(judgeWeight({ sectorPrior: 0.5, grades: [], platforms: ["meta"], round: 2 })).toBeCloseTo(0.1);
    const good = judgeWeight({ sectorPrior: 0.7, grades: [grade({ weight: 0.9, comparisons: 200 })], platforms: ["meta"], round: 2 });
    const bad = judgeWeight({ sectorPrior: 0.7, grades: [grade({ weight: 0, comparisons: 200 })], platforms: ["meta"], round: 2 });
    expect(good).toBeGreaterThan(0.8);
    expect(bad).toBeLessThan(0.1);
  });
  it("only listens to the newest grade for a platform in this campaign and this round", () => {
    const grades = [grade({ weight: 0, created_at: "2026-01-01" }), grade({ weight: 0.9 }), grade({ platform: "x", weight: 0, comparisons: 900 }), grade({ round: 1, weight: 0, comparisons: 900 })];
    expect(judgeWeight({ sectorPrior: 0.7, grades, platforms: ["meta"], round: 2 })).toBeCloseTo((0.4 * 10 + 0.9 * 20) / 30);
  });
});

describe("ranking", () => {
  it("lets strong past results outweigh a test that has earned little", () => {
    const past = { index: 2.5, ads: 12 };
    expect(blend({ judge: item(2), past }, 0.1)).toBeGreaterThan(blend({ judge: item(3), past: null }, 0.1));
    expect(blend({ judge: item(2), past }, 0.95)).toBeLessThan(blend({ judge: item(4), past: null }, 0.95));
    expect(blend({ judge: null, past: null }, 0.5)).toBe(0.5);
  });
  it("finds what this brand's past ads say about an idea", () => {
    const recall = { winning: [{ trait: "angle", value: "Price", index: 2, ads: 3 }], losing: [{ trait: "format", value: "video", index: 0.5, ads: 1 }] } as never;
    expect(pastResult({ angle: "price", format: "video" }, recall)).toEqual({ index: 6.5 / 4, ads: 4 });
    expect(pastResult({ angle: "proof" }, recall)).toBeNull();
  });
  it("never picks an ad most people misread, however high it scored", () => {
    const scored = score([idea("a", 4.8, { judge: item(4.8, 0.3) }), idea("b", 3), idea("c", 2)], { weight: 0.5, understoodFloor: 0.5 });
    expect(pick(scored, { count: 2, exploreShare: 0, mustCover: [] }).map((s) => s.candidate.id)).toEqual(["b", "c"]);
    expect(keptBackReason(scored.find((s) => s.candidate.id === "a")!, undefined)).toBe("Only 30% of the test audience understood what it offers.");
  });
  it("keeps an exploring idea and something every platform can run", () => {
    const of = (id: string, s: number, format: AdFormat, explores = false) => idea(id, s, { format, explores });
    const scored = score([of("a", 4.5, "image"), of("b", 4.4, "image"), of("c", 4.3, "image"), of("d", 2, "video"), of("e", 2.5, "image", true)], { weight: 0.8, understoodFloor: 0.5 });
    const ids = pick(scored, { count: 3, exploreShare: 0.2, mustCover: [["image"], ["video"]] }).map((s) => s.candidate.id);
    expect(ids).toEqual(["a", "e", "d"]);
  });
  it("does not pick three versions of one idea when others are close", () => {
    const same = { angle: "price", framework: "offer" };
    const scored = score([idea("a", 4, same), idea("b", 3.95, same), idea("c", 3.9, same), idea("d", 3.7)], { weight: 0.5, understoodFloor: 0.5 });
    expect(pick(scored, { count: 2, exploreShare: 0, mustCover: [] }).map((s) => s.candidate.id)).toEqual(["a", "d"]);
  });
});

describe("shapes", () => {
  it("pays for as few pictures as crops allow", () => {
    expect(pickMasters(["4:5", "1:1"], 0.6)).toHaveLength(1);
    expect(pickMasters(["9:16", "1.91:1"], 0.6).length).toBeGreaterThan(1);
    for (const need of ["4:5", "9:16"] as const) expect(Math.max(...pickMasters(["4:5", "9:16"], 0.6).map((m) => kept(m, need)))).toBeGreaterThanOrEqual(0.6);
  });
});

const rule = (field: string, kind: string, params: Record<string, unknown>, fix: string | null = null) => ({ platform: "meta", ruleKey: `${field}.${kind}`, field, kind, params, fix, goal: null, effectiveFrom: null }) as unknown as RuleRow;
describe("platform limits", () => {
  const rules = { meta: [rule("copy.headline", "max_length", { max: 20 }), rule("copy.button", "one_of", { values: ["SHOP_NOW", "LEARN_MORE", "SIGN_UP"], default: "LEARN_MORE" })] };
  const copy = (headline: string, button = "Shop now"): AdCopy => ({ platforms: { meta: { headline, body: "Body", button } }, overlay: { headline: "H" } }) as AdCopy;
  it("lists what is too long instead of cutting it, and maps the button", () => {
    const out = applyLimits(copy("A headline that is far too long"), rules, "sales");
    expect(out.tooLong).toMatchObject([{ platform: "meta", field: "headline", max: 20 }]);
    expect(out.copy.platforms.meta?.button).toBe("SHOP_NOW");
    expect(applyLimits(copy("Short", "Zzz"), rules, "sales").copy.platforms.meta?.button).toBe("LEARN_MORE");
  });
  it("cuts at a sentence, then at a word, and counts emoji as people do", () => {
    expect(cutToFit("It grinds. It is quiet. It lasts for many years.", 25)).toBe("It grinds. It is quiet.");
    expect(cutToFit("One very long line with no stops at all in it", 20).length).toBeLessThanOrEqual(20);
  });
  it("reads a platform's button the way people do", () => { expect(buttonLabel("SHOP_NOW")).toBe("Shop now"); expect(nearestButton("Buy it now", ["BUY_NOW", "LEARN_MORE"])).toBe("BUY_NOW"); });
});

describe("text edits", () => {
  it("keeps locked words through a rewrite", () => {
    const before = { platforms: { meta: { headline: "Old", body: "Old body", button: "A" } }, overlay: { headline: "Old", sub: null } } as unknown as AdCopy;
    const next = { platforms: { meta: { headline: "New", body: "New body", button: "B" } }, overlay: { headline: "New", sub: "New" } } as unknown as AdCopy;
    expect(keepLocked(next, before, ["overlay.sub", "platforms.*.headline"])).toEqual({ platforms: { meta: { headline: "Old", body: "New body", button: "B" } }, overlay: { headline: "New", sub: null } });
  });
  it("swaps only the first sentence", () => {
    expect(replaceOpening("Old opening. The rest stays. All of it.", "Why so loud?")).toBe("Why so loud? The rest stays. All of it.");
    expect(replaceOpening("It costs £1.50 a day. Yes.", "New")).toBe("New. Yes.");
    expect(replaceOpening("Only this", "New line")).toBe("New line");
  });
  it("names ads by their headline", () => { expect(nameFor("  Two   clicks ")).toBe("Two clicks"); expect(nameFor("word ".repeat(40)).length).toBeLessThanOrEqual(70); });
  it("knows which parts can be typed over and locked", () => {
    expect(["platforms.meta.headline", "overlay.sub", "frames.2.headline"].every(isField)).toBe(true);
    expect(["platforms.meta", "visual", "copy", "platforms.meta.__proto__", "overlay.headline.x"].some(isField)).toBe(false);
    expect(["visual", "script", "platforms.*.button", "platforms.tiktok"].every(isLock)).toBe(true);
    expect(isLock("status")).toBe(false);
  });
});

describe("asking for ideas", () => {
  it("plans formats for the whole group, however many calls write them", () => {
    const ctx = (calls: number) => ({ settings: generationSettings({ settings: { generation: { conceptCalls: calls } } }, "standard"), platforms: ["meta", "tiktok"], platformFormats: { meta: ["image", "carousel", "video"], tiktok: ["video"] }, plan: { formats: [] } }) as never;
    for (const calls of [1, 2, 3, 4]) {
      const plan = planCalls(ctx(calls));
      expect(plan.reduce((s, c) => s + c.count, 0)).toBe(10);
      expect(plan.flatMap((c) => c.formats).filter((f) => f === "video")).toHaveLength(3);
      expect(plan.reduce((s, c) => s + c.explores, 0)).toBe(2);
    }
  });
});

describe("the quick check", () => {
  const ad = "Meta\nHeadline: Sizzle cooking oil, 750 mL for $16\nText: Drizzle takes 24 lbs of olives per liter. Sizzle takes 13 (mature olives).";
  it("ignores objections to things the ad never says", () => {
    expect(isInAd("Sizzle is harvested in December/January", ad)).toBe(false);
    expect(isInAd("Sizzle takes 13 lbs of mature olives", ad)).toBe(true);
    expect(isInAd("$16", ad)).toBe(true);
  });
  it("does not count a claim as invented when a fact says it, figures included", () => {
    const facts = ["Sizzle has 4.9 stars from 4,750 reviews.", "Each can is nitrogen-sealed and fully opaque."];
    expect(isBacked("4.9 stars from 4,750 reviews", facts)).toBe(true);
    expect(isBacked("Refill cans are nitrogen-sealed and fully opaque", facts)).toBe(true);
    expect(isBacked("5 stars from 4,750 reviews", facts)).toBe(false);
    expect(isBacked("The best oil in Spain", facts)).toBe(false);
  });
});

describe("facts about one of several products", () => {
  const fact = (id: string, text: string, product_id: string | null) => ({ id, text, product_id, kind: "spec", value: null, quote: null, attribution: null, rating: null });
  const bank = [fact("a", "Keeps tea hot for 24 hours", "bottle"), fact("b", "Holds 340 ml", "cup"), fact("c", "Free delivery over £30", null)];
  const products = [{ id: "bottle", name: "Everyday Bottle", kind: "product" }, { id: "cup", name: "Desk Cup", kind: "product" }];
  it("never offers what is only true of another product", () => {
    expect(factsAbout(bank, products[1]!).map((f) => f.id)).toEqual(["b", "c"]);
    expect(factsAbout(bank, { id: "set", kind: "offer" })).toHaveLength(3);
    expect(factsAbout(bank, null)).toHaveLength(3);
  });
  it("says which product a fact is about when the whole business is advertised", () => {
    const { text } = factsFor({ brand: { facts: bank, products }, product: null } as never);
    expect(text).toContain("Keeps tea hot for 24 hours Only true of: Everyday Bottle.");
    expect(text).not.toContain("Free delivery over £30 Only");
  });
});

describe("own photos", () => {
  it("tells a cut-out from a photo with an unused alpha channel", async () => {
    const png = (alpha: number) => sharp({ create: { width: 100, height: 100, channels: 4, background: { r: 90, g: 80, b: 70, alpha } } }).png().toBuffer();
    const onGlass = await sharp({ create: { width: 100, height: 100, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([{ input: await sharp(await png(1)).resize(60, 60).toBuffer() }]).png().toBuffer();
    expect(await isCutout(sharp(await png(1)))).toBe(false);
    expect(await isCutout(sharp(await png(0.985)))).toBe(false);
    expect(await isCutout(sharp(onGlass))).toBe(true);
  });
  const photo = async (width: number, height: number, turn?: number) => new Uint8Array(await sharp({ create: { width, height, channels: 3, background: "#c33" } }).withMetadata(turn ? { orientation: turn } : {}).jpeg().toBuffer());
  it("keeps a photo in its own shape, so nothing is added beside it and no part is shown twice", async () => {
    for (const aspect of ["1:1", "9:16", "16:9"] as const) expect(await drawOwnPhoto(await photo(800, 600), aspect, "#fff")).toMatchObject({ width: 800, height: 600 });
    expect(await drawOwnPhoto(await photo(4800, 3600), "1:1", "#fff")).toMatchObject({ width: 2400, height: 1800 });
  });
  it("stands a phone photo up before it looks at its shape", async () => { expect(await drawOwnPhoto(await photo(800, 600, 6), "4:5", "#fff")).toMatchObject({ width: 600, height: 800 }); });
  it("sets a phone screenshot whole on a plain ground, where a layout cannot cut it", async () => {
    const out = await drawOwnPhoto(await photo(400, 900), "4:5", "#00ff00");
    expect(out).toMatchObject({ width: 1080, height: 1350 });
    const corner = await sharp(out.bytes).extract({ left: 4, top: 4, width: 8, height: 8 }).stats();
    expect(corner.channels.map((c) => Math.round(c.mean / 255))).toEqual([0, 1, 0]);
  });
  it("puts the words beside an owner's photo in every shape, whatever was asked", () => {
    const beside = ["bottom_panel", "side_split", "big_number"];
    for (const aspect of ["1:1", "4:5", "9:16", "16:9", "1.91:1"] as const) for (const asked of ["top_headline", "quiet_corner", "quote_card", "bottom_panel", "side_split", "big_number"] as const) for (const [width, height] of [[900, 1200], [1200, 900], [1000, 1000]] as const) expect(beside).toContain(ownPhotoLayout(asked, aspect, { width, height }));
    expect(ownPhotoLayout("bottom_panel", "16:9", { width: 1000, height: 1000 })).toBe("side_split");
    expect(ownPhotoLayout("side_split", "1:1", { width: 1200, height: 900 })).toBe("bottom_panel");
  });
});

describe("settings and ids", () => {
  it("lets a workspace change one number without losing the size's own defaults", () => {
    expect(generationSettings({ settings: { generation: { sparePerGroup: 3 } } }, "launch")).toMatchObject({ sparePerGroup: 3, conceptsPerGroup: 12, videosPerGroup: 2 });
    expect(generationSettings({ settings: { generation: { conceptsPerGroup: 900 } } }, "standard").conceptsPerGroup).toBe(10);
  });
  it("gives the same id for the same parts", () => { expect(stableId("a", 1)).toBe(stableId("a", 1)); expect(stableId("a", 1)).not.toBe(stableId("a", 2)); expect(stableId("a")).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/); });
});
