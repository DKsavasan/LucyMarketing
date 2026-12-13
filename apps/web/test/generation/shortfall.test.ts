import { describe, expect, it } from "vitest";
import { batchKey, batchOf } from "@/server/generation/batch.ts";
import { sameTelling } from "@/server/generation/concepts.ts";
import { ADD_PHOTO, wantsPhoto } from "@/server/generation/photos.ts";
import { pick, score, type Candidate } from "@/server/generation/rank.ts";
import { countAds, gapNote, NO_FILM, shortfallText, type Shortfall } from "@/server/generation/shortfall.ts";
import { STOPPED } from "@/server/generation/stopped.ts";

const gap = (o: Partial<Shortfall> = {}): Shortfall => ({ wanted: 3, ready: 1, failed: 0, errors: [], repeats: 0, facts: 12, again: false, stopped: null, plain: null, ...o });

describe("why there are fewer ads than planned", () => {
  it("says nothing when every ad is there", () => { expect(shortfallText(gap({ ready: 3, repeats: 4 }))).toBeNull(); });
  it("names the few facts behind ideas that were all alike", () => {
    expect(shortfallText(gap({ repeats: 11, facts: 1 }))).toBe("1 of the 3 ads you planned is ready. The other ideas came out nearly the same, because we know only one thing about what you sell. Add another fact on your brand page, and the next ones have something new to say.");
    expect(shortfallText(gap({ ready: 2, repeats: 3 }))).toBe("2 of the 3 ads you planned are ready. The other ideas came out nearly the same. Add another fact on your brand page, and the next ones have something new to say.");
  });
  it("passes on what went wrong with the ads that broke", () => {
    expect(shortfallText(gap({ failed: 2, errors: ["The image service is out of credit.", STOPPED] }))).toBe("1 of the 3 ads you planned is ready. The others could not be finished. The image service is out of credit.");
  });
  it("gives a reason whatever the cause", () => { expect(shortfallText(gap())).toMatch(/There were not enough good ideas for the rest\.$/); });
  it("does not say the same thing twice after a try that changed nothing", () => {
    const first = shortfallText(gap({ repeats: 11, facts: 1 })), second = shortfallText(gap({ repeats: 14, facts: 1, again: true }));
    expect(second).not.toBe(first);
    expect(second).toMatch(/We tried again and found nothing new to say\./);
  });
  it("never repeats the title it stands under when nothing came out", () => {
    for (const s of [gap({ ready: 0 }), gap({ ready: 0, failed: 1 }), gap({ ready: 0, failed: 4 }), gap({ ready: 0, facts: 1, repeats: 8 })]) expect(shortfallText(s)).not.toMatch(/No ads could be finished|for this group/);
    expect(shortfallText(gap({ ready: 0, failed: 4 }))).toBe("None of the 4 ads we started could be finished. Your plan is saved, so you can try again.");
  });
});

describe("the note above the ads", () => {
  const ad = (group_id: string, status: string, error: string | null = null) => ({ group_id, status, error, based_on_ad_id: null });
  const made = (ads: ReturnType<typeof ad>[]) => countAds({ adsPerGroup: 3, groupIds: ["a"], ads, concepts: [{ group_id: "a", status: "rejected" }], facts: 1 });
  const base = { status: "review", launched: false, declined: 0, hasFilm: false };

  it("counts each group on its own", () => {
    const c = countAds({ adsPerGroup: 2, groupIds: ["a", "b"], ads: [...["ready", "ready", "ready", "approved"].map((s) => ad("a", s)), ad("b", "ready"), ad("b", "failed", "Broke")], concepts: [], facts: 5 });
    expect(c).toMatchObject({ wanted: 4, ready: 3, failed: 1, errors: ["Broke"] });
  });
  it("offers to make the missing ads also when nobody wrote down why", () => {
    expect(gapNote({ ...base, saved: null, made: made([ad("a", "ready")]) })).toMatchObject({ canMake: true, text: expect.stringMatching(/^1 of the 3 ads you planned is ready\./) });
  });
  it("keeps up with ads that were added later, and goes when nothing is missing", () => {
    const saved = shortfallText(gap({ repeats: 11, facts: 1 }))!;
    expect(gapNote({ ...base, saved, made: made([ad("a", "ready"), ad("a", "approved")]) })?.text).toMatch(/^2 of the 3 ads you planned are ready\. The other ideas/);
    expect(gapNote({ ...base, saved, made: made(["ready", "ready", "approved"].map((s) => ad("a", s))) })).toBeNull();
    expect(gapNote({ ...base, saved, declined: 1, made: made([ad("a", "ready"), ad("a", "ready")]) })).toBeNull();
  });
  it("keeps the line about a missing video until there is one, and never offers more ads for a launch that failed", () => {
    const all = made(["ready", "ready", "ready"].map((s) => ad("a", s)));
    expect(gapNote({ ...base, saved: `${NO_FILM} None of the ideas worked as a video.`, made: all })).toMatchObject({ canMake: true });
    expect(gapNote({ ...base, saved: `${NO_FILM} None of the ideas worked as a video.`, made: all, hasFilm: true })).toBeNull();
    expect(gapNote({ ...base, status: "failed", launched: true, saved: "No platform accepted the campaign.", made: made([ad("a", "ready")]) })).toEqual({ text: "No platform accepted the campaign.", canMake: false });
  });
});

describe("ideas about the same fact", () => {
  const idea = (hook: string, frameworkKey: string, angle: string) => ({ hook, frameworkKey, angle }) as Parameters<typeof sameTelling>[0];
  it("are another idea when they open and argue differently", () => {
    expect(sameTelling(idea("A candle for £14", "demo", "price"), idea("Worth knowing: a candle for £14", "offer_stack", "price"))).toBe(false);
    expect(sameTelling(idea("A candle for £14", "demo", "price"), idea("a candle, for £14!", "offer_stack", "proof"))).toBe(true);
    expect(sameTelling(idea("A candle for £14", "demo", "price"), idea("£14 buys the candle", "demo", "price"))).toBe(true);
  });
  it("wait until the ones that stand on their own have had their place", () => {
    const c = (id: string, judge: number, close = false): Candidate => ({ id, angle: id, framework: id, format: "image", explores: false, hook: id, close, past: null, judge: { score: judge, understoodCorrectly: 0.9 } as Candidate["judge"] });
    const scored = score([c("own", 3.6), c("other", 3.5), c("twin", 3.9, true)], { weight: 0.5, understoodFloor: 0.5 });
    expect(pick(scored, { count: 2, exploreShare: 0, mustCover: [] }).map((s) => s.candidate.id)).toEqual(["own", "other"]);
    expect(pick(scored, { count: 3, exploreShare: 0, mustCover: [] })).toHaveLength(3);
  });
});

it("knows the notes a photo settles, and which jobs came from one press", () => {
  expect([wantsPhoto(`We have no photo of the mug. ${ADD_PHOTO}`), wantsPhoto("The video is missing."), wantsPhoto(null)]).toEqual([true, false, false]);
  expect([batchOf(batchKey("b1", "ad-1")), batchOf(batchKey("b1", "ad-2")), batchOf("6f1c"), batchOf(undefined)]).toEqual(["b1", "b1", null, null]);
});
