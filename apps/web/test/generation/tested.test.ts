import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { must, ok } from "@marketone/core/db";
import { browser } from "../support/session.ts";
import { admin, hasLocalDb, makePerson, removePeople, type Person } from "../support/db.ts";
import { resetAnswers } from "./answers.ts";
import { answers, campaignJob, stateOf } from "./campaign.ts";
import { Runner } from "./runner.ts";
import { bench, makeCampaign, makeShop, type Bench } from "./shop.ts";
import type { SavedCopy } from "@/server/generation/copy.ts";

vi.mock("@/inngest/client.ts", async (original) => ({ ...(await original<object>()), send: vi.fn(async () => {}) }));
vi.mock("@/server/learning/recall.ts", () => ({ recallFor: async () => ({ recall: null, lessons: [], similar: [], text: "" }) }));

type Who = import("@/server/generation/review.ts").Who;
const edit = (o: { changes?: { path: string; value: string }[]; visualNote?: string | null }) => ({ changes: [], visualNote: null, scriptNote: null, newClaims: [], preference: null, reply: "Done.", ...o });

describe.skipIf(!hasLocalDb)("a carousel's cards, and the score of an ad that was changed", () => {
  let me: Person, campaignId: string, who: Who, b: Bench, cards: string, drawn: { frames: { headline: string }[]; closing: { headline: string } }[] = [];
  const read = async (id: string) => must(await admin.from("ads").select("*").eq("id", id).single());
  const copyOf = async (id: string) => (await read(id)).copy as unknown as SavedCopy;
  const use = async (over: Record<string, unknown> = {}) => {
    b = await bench(me.workspaceId, await answers(over)); drawn = [];
    const { carousel } = b.deps.image;
    b.deps = { ...b.deps, image: { ...b.deps.image, carousel: (i) => { drawn.push(i); return carousel(i); } } };
  };
  const redo = async (adId: string, o: Partial<{ instruction: string; hookOnly: boolean; asNewVersion: boolean }> = {}) => {
    const { redoAd } = await import("@/server/generation/edit.ts");
    return new Runner().run((steps) => redoAd(b.deps, steps, { workspaceId: me.workspaceId, campaignId, adId, instruction: null, asNewVersion: false, hookOnly: false, key: randomUUID(), ...o }));
  };
  const undo = async (adId: string) => (await import("@/components/ads/undo.ts")).takeBack(b.deps, who, adId, randomUUID());
  const scored = async () => (await stateOf(campaignId)).ads.filter((a) => a.judge_score !== null && a.status === "ready");

  beforeAll(async () => {
    resetAnswers();
    me = await makePerson("tested");
    const shop = await makeShop(me.workspaceId);
    ({ campaignId } = await makeCampaign(shop, { platforms: { meta: ["image", "carousel"] } }));
    await use();
    const runner = new Runner();
    await runner.run(campaignJob(runner, b.deps, { workspaceId: me.workspaceId, campaignId }));
    cards = (await stateOf(campaignId)).ads.find((a) => a.format === "carousel" && a.judge_score !== null)!.id;
    ok(await admin.from("ads").update({ status: "ready" }).eq("id", cards));
    who = { workspace: must(await admin.from("workspaces").select("*").eq("id", me.workspaceId).single()), user: { id: me.id, email: me.email } as Who["user"], db: admin };
    await browser.signIn(me);
  }, 120_000);
  afterAll(removePeople);
  beforeEach(async () => { await use(); });

  it("changes the words on the card that was meant and draws them", async () => {
    const before = await copyOf(cards);
    await use({ ad_edit: edit({ changes: [{ path: "frames.0.headline", value: "Hear it once" }, { path: "frames.1.headline", value: "Then forget it" }] }) });
    expect((await redo(cards, { instruction: "Make the first cards shorter" })).changed).toBe(true);
    const shown = JSON.parse(b.calls.find((c) => c.promptKey === "ad_edit")!.vars.ad!) as SavedCopy, after = await copyOf(cards);
    expect(shown.frames).toEqual(before.frames);
    expect(after.frames!.map((f) => f.headline)).toEqual(["Hear it once", "Then forget it", ...before.frames!.slice(2).map((f) => f.headline)]);
    expect(after.overlay).toEqual(before.overlay);
    expect(drawn.at(-1)!.frames.slice(0, 2).map((f) => f.headline)).toEqual(["Hear it once", "Then forget it"]);
    await undo(cards);
    expect((await copyOf(cards)).frames).toEqual(before.frames);
    expect(drawn.at(-1)!.frames[0]!.headline).toBe(before.frames![0]!.headline);
  });

  it("puts a new opening on the first card and leaves the offer on the last", async () => {
    const before = await copyOf(cards), { name } = await read(cards);
    expect((await redo(cards, { hookOnly: true })).reply).toContain("New opening 1");
    const after = await copyOf(cards);
    expect(after.frames!.map((f) => f.headline)).toEqual(["New opening 1", ...before.frames!.slice(1).map((f) => f.headline)]);
    expect(after.overlay).toEqual(before.overlay);
    ok(await admin.from("ads").update({ copy: before as never, name, tested: null, judge_score: 3 }).eq("id", cards));
  });

  it("keeps a locked card through a whole new take", async () => {
    const before = await copyOf(cards);
    ok(await admin.from("ads").update({ locks: ["frames.1.headline"], copy: { ...before, frames: before.frames!.map((f, i) => (i === 1 ? { ...f, headline: "Mine" } : f)) } as never }).eq("id", cards));
    const { adId } = await redo(cards, { asNewVersion: true });
    expect((await copyOf(adId)).frames!.map((f) => f.headline).slice(0, 2)).toEqual(["Card 1", "Mine"]);
    ok(await admin.from("ads").update({ locks: [], copy: before as never }).eq("id", cards));
  });

  it("takes the score away while an ad is not the one people were shown, and gives it back when the change is undone", async () => {
    const { loadAd, loadGallery } = await import("@/server/generation/loaders.ts"), { loadAudience } = await import("@/components/ads/load.ts"), { editField } = await import("@/server/generation/review.ts");
    const ad = (await scored())[0]!, score = ad.judge_score!, order = async () => (await loadGallery(campaignId)).groups[0]!.picked.map((a) => a.id), was = await order();
    const seen = async () => ({ saved: (await read(ad.id)).judge_score, card: (await loadAd(ad.id)).ad.judge?.score ?? null, changed: (await loadAd(ad.id)).ad.changedSinceTest, reaction: (await loadAudience(campaignId)).reactions[ad.id]?.score ?? null });
    const full = await seen();
    expect(full).toMatchObject({ saved: score, card: score, changed: false });
    expect(full.reaction).not.toBeNull();

    await use({ ad_edit: edit({ changes: [{ path: "platforms.meta.body", value: "Forty seconds, then coffee." }] }) });
    await redo(ad.id, { instruction: "Shorter" });
    expect(await seen()).toEqual({ saved: null, card: null, changed: true, reaction: null });
    expect((await loadAd(ad.id)).ad.why).toEqual([]);
    expect(await order()).toEqual(was);
    // A second change does not make the first one the version that was tested
    const typed = await read(ad.id);
    await editField(b.deps, who, { adId: ad.id, field: "overlay.sub", value: "Typed by hand", key: randomUUID() });
    expect((await seen()).changed).toBe(true);
    await editField(b.deps, who, { adId: ad.id, field: "overlay.sub", value: (typed.copy as unknown as SavedCopy).overlay.sub!, key: randomUUID() });
    await undo(ad.id);
    expect(await seen()).toEqual(full);

    await use({ ad_edit: edit({ visualNote: "Show it in a garden." }) });
    await redo(ad.id, { instruction: "Show it outside" });
    expect((await seen()).changed).toBe(true);
    await undo(ad.id);
    expect(await seen()).toEqual(full);
  });

  it("keeps the score when a change did not work out, and counts a test that came after the change", async () => {
    const { finaliseGroup } = await import("@/server/generation/finalise.ts"), { loadContext } = await import("@/server/generation/context.ts");
    const ad = (await scored())[0]!, ids = (await stateOf(campaignId)).ads.filter((a) => a.status === "ready").map((a) => a.id);
    await use({ ad_edit: edit({}) });
    expect((await redo(ad.id, { instruction: "Do something" })).changed).toBe(false);
    expect(await read(ad.id)).toMatchObject({ judge_score: ad.judge_score, tested: null });

    await use({ ad_edit: edit({ changes: [{ path: "overlay.headline", value: "Grind at six" }] }) });
    await redo(ad.id, { instruction: "Say six" });
    const again = async () => finaliseGroup(b.deps, await loadContext(b.deps, campaignId), ad.group_id, ids);
    await again();
    expect((await read(ad.id)).judge_score).toBeNull();
    const old = (await stateOf(campaignId)).scores.find((s) => s.ad_id === ad.id && s.round === 2)!;
    ok(await admin.from("judge_scores").update({ created_at: new Date(Date.now() + 1000).toISOString() }).eq("id", old.id));
    await again();
    expect(await read(ad.id)).toMatchObject({ judge_score: Number(old.score), tested: null });
  });
});
