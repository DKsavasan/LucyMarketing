import { describe, expect, it } from "vitest";
import type { GalleryGroup } from "@/server/generation/loaders.ts";
import type { AdCard, IdeaView, StudyView } from "@/server/generation/views.ts";
import { canUndo, changedCards, lastChange, partName, type Edit } from "./changed.ts";
import type { Audience } from "./load.ts";
import { phaseOf, slotsOf, totalsOf } from "./slots.ts";
import { busiest, firstSentence } from "./words.ts";

const edit = (o: Partial<Edit>): Edit => ({ field: "overlay.headline", instruction: "Shorter", before: "Old", after: "New", at: "2026-12-12T10:00:00Z", ...o });
const idea = (id: string, o: Partial<IdeaView> = {}): IdeaView => ({ id, hook: id, offer: "", angle: "", framework: "", format: "image", visualIdea: "", status: "candidate", explores: false, score: null, reason: null, ...o });
const ad = (id: string, o: Partial<AdCard> = {}): AdCard => ({ id, name: id, version: 1, basedOnAdId: null, campaignId: "c", groupId: "g", format: "image", status: "generating", stage: "picture", headline: id, copy: null, frames: [], media: [], platforms: [], buttons: {}, why: [], explores: false, judge: null, changedSinceTest: false, notice: null, error: null, locks: [], isLive: false, createdAt: id, updatedAt: id, ...o });
const study = (round: 1 | 2, status = "complete"): StudyView => ({ id: `s${round}`, round, status, progress: 1, simulated: true, panel: { matched: 40, quality: 1 }, confidence: null, caveats: [], warning: null });
const group = (o: Partial<GalleryGroup>): GalleryGroup => ({ id: "g", name: "Students", description: "", isTest: false, picked: [], runnerUps: [], inProgress: [], setAside: [], ideas: [], studies: [], ...o });
const audience: Audience = { reactions: {}, ideaOf: { a1: "i1", a2: "i2" }, order: { i1: 0, i2: 1, i3: 2 }, minds: {} };

describe("what the last request changed", () => {
  it("finds its words and picture, and nothing else", () => {
    const change = lastChange([edit({}), edit({ field: "visual", before: null, after: "Calmer" }), edit({ field: "overlay.sub", at: "2026-12-12T09:00:00Z", instruction: "Earlier" })]);
    expect(change).toMatchObject({ instruction: "Shorter", visual: true, words: [{ path: "overlay.headline", before: "Old", after: "New" }] });
    expect(canUndo(change, "image")).toBe(true);
  });
  it("leaves alone what was typed or undone afterwards", () => {
    expect(lastChange([edit({ instruction: null, before: "New", after: "Mine", at: "2026-12-12T11:00:00Z" }), edit({})])).toBeNull();
  });
  it("does not offer to take back filmed scenes", () => {
    expect(canUndo(lastChange([edit({ field: "visual", before: null, after: "Calmer" })]), "video")).toBe(false);
  });
  it("names parts the way people do", () => {
    expect([partName("platforms.meta.body"), partName("overlay.headline"), partName("frames.1.headline")]).toEqual(["Text on Meta", "Headline on the picture", "Headline on card 2"]);
  });
  it("marks only the cards that are different", () => {
    const first = lastChange([edit({ field: "frames.0.headline" })])!, offer = lastChange([edit({ field: "overlay.price" })])!, feed = lastChange([edit({ field: "platforms.meta.body" })])!, drawn = lastChange([edit({ field: "visual", before: null, after: "Calmer" })])!;
    expect([first, offer, feed, drawn].map((c) => changedCards(c, 4))).toEqual([[0], [3], [], [0, 1, 2, 3]]);
    expect(partName("overlay.price", 3)).toBe("Price on the last card");
  });
});

describe("the row of ideas and ads", () => {
  it("keeps one place per idea from first words to finished ad", () => {
    const before = slotsOf(group({ ideas: [idea("i1"), idea("i2"), idea("i3")], studies: [study(1, "running")] }), audience);
    const after = group({ inProgress: [ad("a1"), ad("a2")], ideas: [idea("i3", { status: "runner_up" })], studies: [study(1)] }), slots = slotsOf(after, audience);
    expect(before.map((s) => s.id)).toEqual(["i1", "i2", "i3"]);
    expect(slots.map((s) => [s.id, s.ad?.id ?? null, s.dropped])).toEqual([["i1", "a1", false], ["i2", "a2", false], ["i3", null, true]]);
  });
  it("keeps an idea that was chosen before its ad exists", () => {
    const g = group({ ideas: [idea("i1", { status: "selected" }), idea("i3", { status: "runner_up" })], studies: [study(1)] });
    expect(slotsOf(g, audience).map((s) => [s.id, s.dropped])).toEqual([["i1", false], ["i3", true]]);
  });
  it("names the moment by the group furthest behind", () => {
    const writing = group({}), making = group({ ideas: [idea("i3", { status: "runner_up" })], inProgress: [ad("a1")], studies: [study(1)] });
    expect([phaseOf(writing), phaseOf(making), phaseOf(group({ studies: [study(1), study(2, "running")] }))]).toEqual(["writing", "making", "picking"]);
    expect(totalsOf([writing, making], [[], slotsOf(making, audience)])).toMatchObject({ phase: "writing", ads: 1, drawn: 0 });
  });
});

it("ends a sentence at its full stop, not inside a price", () => {
  expect(firstSentence("It costs £4.50 and fits. It also folds.")).toBe("It costs £4.50 and fits.");
});

it("opens on the platform most ads run on, and keeps the order of the campaign when two are even", () => {
  const runs = (...platforms: AdCard["platforms"]) => ad(platforms.join(), { platforms });
  expect(busiest(["meta", "tiktok", "x"], [runs("tiktok"), runs("tiktok", "x"), runs("meta")])).toBe("tiktok");
  expect(busiest(["meta", "tiktok"], [runs("tiktok"), runs("meta")])).toBe("meta");
  expect(busiest(["reddit", "x"], [runs()])).toBe("reddit");
  expect(busiest([], [])).toBe("meta");
});
