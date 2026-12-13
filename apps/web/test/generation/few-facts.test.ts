import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { must, ok } from "@marketone/core/db";
import type { LlmDoubleCall } from "@marketone/integrations";
import { admin, hasLocalDb, makePerson, removePeople, type Person } from "../support/db.ts";
import { browser } from "../support/session.ts";
import { forgetContext, loadContext } from "@/server/generation/context.ts";
import { claimNotes } from "@/server/generation/claims.ts";
import { redoAd } from "@/server/generation/edit.ts";
import { putMedia } from "@/server/media.ts";
import { resetAnswers } from "./answers.ts";
import { answers, campaignJob, stateOf } from "./campaign.ts";
import { Runner } from "./runner.ts";
import { bench, makeCampaign, makeShop, type Bench, type Shop } from "./shop.ts";

const sent = vi.hoisted(() => [] as { name: string; data: { adId?: string }; id?: string }[]);
vi.mock("@/inngest/client.ts", async (original) => ({ ...(await original<object>()), send: async (name: string, data: object, o?: { id?: string }) => { sent.push({ name, data, id: o?.id }); } }));
vi.mock("@/server/learning/recall.ts", () => ({ recallFor: async () => ({ recall: null, lessons: [], similar: [], text: "" }) }));

const LEADS = ["", "Worth knowing: ", "Before you choose: ", "One thing to check: ", "The short version: ", "What you get: "];
/** A writer with one fact to go on: every idea says it again behind other first words. */
const oneNote = async (leads = LEADS) => {
  const all = await answers(), write = all.concepts as (c: LlmDoubleCall) => { concepts: { hook: string; offer: string }[] };
  let n = 0;
  return { ...all, concepts: (c: LlmDoubleCall) => ({ concepts: write(c).concepts.map((x) => ({ ...x, hook: `${leads[n++ % leads.length]}The Northmill One costs £189.`, offer: "The Northmill One costs £189" })) }) };
};
const readyIn = (s: Awaited<ReturnType<typeof stateOf>>) => s.ads.filter((a) => a.status === "ready");

describe.skipIf(!hasLocalDb)("a brand with one fact", () => {
  let me: Person, shop: Shop;
  beforeAll(async () => { me = await makePerson("one-fact"); });
  afterAll(removePeople);
  beforeEach(async () => {
    resetAnswers(); sent.length = 0;
    shop = await makeShop(me.workspaceId);
    ok(await admin.from("facts").delete().eq("brand_id", shop.brandId).neq("id", shop.factIds[0]!));
  });
  const run = (b: Bench, campaignId: string) => { const r = new Runner(); return r.run(campaignJob(r, b.deps, { workspaceId: me.workspaceId, campaignId })); };
  const errorOf = async (campaignId: string) => must(await admin.from("campaigns").select("error").eq("id", campaignId).single()).error;

  it("still gets every ad it planned, each one built another way", async () => {
    const { campaignId } = await makeCampaign(shop, { platforms: { meta: ["image"] } });
    const b = await bench(me.workspaceId, await oneNote());
    expect((await run(b, campaignId)).ready).toBe(3);
    const s = await stateOf(campaignId), used = readyIn(s).map((a) => s.concepts.find((c) => c.id === a.concept_id)!);
    expect(new Set(used.map((c) => (c.draft as { hook: string }).hook)).size).toBe(3);
    expect(new Set(used.map((c) => `${c.framework_key} ${(c.draft as { angle: string }).angle}`)).size).toBe(3);
    expect(s.campaign.error).toBeNull();
  }, 180_000);

  it("says why when only one idea is left, writes new ones on the next try, and says something else when that finds nothing", async () => {
    const { campaignId } = await makeCampaign(shop, { platforms: { meta: ["image"] } });
    const b = await bench(me.workspaceId, await oneNote([""]));
    expect((await run(b, campaignId)).ready).toBe(1);
    const first = await errorOf(campaignId), wrote = b.calls.filter((c) => c.promptKey === "concepts").length;
    expect(first).toMatch(/^1 of the 3 ads you planned is ready\. The other ideas came out nearly the same, because we know only one thing about what you sell\./);
    expect((await run(b, campaignId)).ready).toBe(1);
    expect(b.calls.filter((c) => c.promptKey === "concepts").length).toBeGreaterThan(wrote);
    expect(await errorOf(campaignId)).toMatch(/We tried again and found nothing new to say\./);

    const better = await bench(me.workspaceId, await answers());
    expect((await run(better, campaignId)).ready).toBe(3);
    expect(await errorOf(campaignId)).toBeNull();
    const s = await stateOf(campaignId);
    // The audience only reads what it has not read before
    const read = s.scores.filter((x) => x.round === 1).map((x) => x.concept_id);
    expect(new Set(read).size).toBe(read.length);
  }, 240_000);

  it("makes an ad of an idea people misread when there is nothing else, and says so on it", async () => {
    const { campaignId } = await makeCampaign(shop, { platforms: { meta: ["image"] }, adsPerGroup: 1 });
    const b = await bench(me.workspaceId, await oneNote([""]));
    const judge = b.deps.ai.judge, get = judge.getStudy.bind(judge);
    b.deps.ai = { ...b.deps.ai, judge: { ...judge, adapter: judge.adapter, runStudy: judge.runStudy.bind(judge), askTwin: judge.askTwin.bind(judge), getStudy: async (id) => { const s = await get(id); return { ...s, items: s.items.map((i) => ({ ...i, understoodCorrectly: 0.44 })) }; } } };
    expect((await run(b, campaignId)).ready).toBe(1);
    expect((readyIn(await stateOf(campaignId))[0]!.why as string[])[0]).toBe("Only 44% of the test audience understood what it offers.");
  }, 180_000);

  it("notes a typed claim that no fact backs, and leaves true ones alone", async () => {
    const { campaignId } = await makeCampaign(shop, { platforms: { meta: ["image"] } });
    const ctx = await loadContext({ db: admin }, campaignId);
    const notes = await claimNotes({ db: admin }, ctx, [
      { path: "platforms.meta.headline", text: "Voted number one in Britain" }, { path: "platforms.meta.body", text: "The Northmill One costs £189." }, { path: "overlay.headline", text: "Now only £49" }, { path: "overlay.sub", text: "Click here" },
    ]);
    expect(notes["platforms.meta.headline"]).toBe("None of your facts backs up “number one”, and platforms often turn that down. Keep it only if you can prove it.");
    expect(notes["platforms.meta.body"]).toBeUndefined();
    expect(notes["overlay.headline"]).toMatch(/^“£49” is in none of your facts\./);
    expect(notes["overlay.sub"]).toMatch(/“Click here”/);
    ok(await admin.from("facts").insert({ workspace_id: me.workspaceId, brand_id: shop.brandId, kind: "award", text: "Voted number one grinder in Britain by Home Brew magazine in 2025" }));
    forgetContext(campaignId);
    expect(await claimNotes({ db: admin }, await loadContext({ db: admin }, campaignId), [{ path: "platforms.meta.headline", text: "Voted number one in Britain" }])).toEqual({});
  }, 60_000);
});

describe.skipIf(!hasLocalDb)("a photo that comes after the ads", () => {
  let me: Person, shop: Shop;
  beforeAll(async () => { me = await makePerson("late-photo"); shop = await makeShop(me.workspaceId, { photo: false }); await browser.signIn(me); });
  afterAll(removePeople);
  beforeEach(() => { resetAnswers(); sent.length = 0; });

  it("asks for it on both pages, then makes only the pictures again", async () => {
    const { campaignId } = await makeCampaign(shop, { platforms: { meta: ["image"] }, adsPerGroup: 2 });
    const b = await bench(me.workspaceId, await answers()), r = new Runner();
    await r.run(campaignJob(r, b.deps, { workspaceId: me.workspaceId, campaignId }));
    const { loadAd, loadGallery } = await import("@/server/generation/loaders.ts"), { retryImages } = await import("@/server/generation/actions.ts");
    const before = readyIn(await stateOf(campaignId));
    expect(before).toHaveLength(2);
    const view = await loadGallery(campaignId);
    expect(view.addPhoto).toEqual({ productId: shop.productId, name: "Northmill One", text: "We have no photo of Northmill One, so 2 ads leave it out. Add one and we make those pictures again." });
    expect(view.retryImages).toBeNull();
    expect((await loadAd(before[0]!.id)).photo).toEqual({ productId: shop.productId, name: "Northmill One", ready: false });
    expect(await retryImages({ campaignId })).toMatchObject({ ok: false, error: { message: "Add a photo first, then try the pictures again." } });

    const bytes = await sharp({ create: { width: 900, height: 900, channels: 3, background: "#777" } }).jpeg().toBuffer();
    const { path } = await putMedia({ workspaceId: me.workspaceId, brandId: shop.brandId, folder: "uploads", bytes: new Uint8Array(bytes), mime: "image/jpeg" });
    ok(await admin.from("brand_assets").insert({ workspace_id: me.workspaceId, brand_id: shop.brandId, product_id: shop.productId, kind: "product_photo", storage_path: path, mime: "image/jpeg", width: 900, height: 900, meta: { uploadedBy: me.id } }));
    const ready = await loadGallery(campaignId);
    expect(ready.addPhoto).toBeNull();
    expect(ready.retryImages?.text).toBe("2 ads were made before there was a photo of Northmill One. Try again to show the real one.");

    sent.length = 0;
    expect(await retryImages({ campaignId })).toMatchObject({ ok: true });
    const jobs = sent.filter((x) => x.name === "ad/regenerate.requested");
    // One press, so one shared key: the bell hears of it once, also when every job breaks
    expect(new Set(jobs.map((j) => j.id!.split(":")[1])).size).toBe(1);

    const id = before[0]!.id, seen = b.calls.length, once = new Runner();
    const out = await once.run((steps) => redoAd(b.deps, steps, { workspaceId: me.workspaceId, campaignId, adId: id, instruction: null, asNewVersion: false, hookOnly: false, key: jobs.find((j) => j.data.adId === id)!.id! }));
    expect(out.changed).toBe(true);
    const calls = b.calls.slice(seen), after = (await stateOf(campaignId)).ads.find((a) => a.id === id)!;
    expect(calls.filter((c) => c.promptKey === "copy")).toHaveLength(0);
    expect(calls.filter((c) => c.promptKey === "visual_spec").every((c) => !c.vars.productPhotos?.includes("must not show the product") && c.vars.note?.includes("There is one now"))).toBe(true);
    expect(calls.some((c) => c.promptKey === "visual_spec")).toBe(true);
    expect(after).toMatchObject({ copy: before[0]!.copy, error: null, status: "ready" });
  }, 240_000);

  it("leaves one notification when every job of one press breaks", async () => {
    const { onFailed } = await import("@/inngest/defaults.ts"), { batchKey, batchOf } = await import("@/server/generation/batch.ts");
    const broke = onFailed("ad/regenerate.requested", { step: "edit", title: "Your change could not be made", subject: (d) => ({ type: "ad", id: d.adId }), together: (id) => { const key = batchOf(id); return key ? { key, title: "The pictures could not be made again", href: "/x" } : null; } });
    const fail = (adId: string, run: string, id: string) => broke({ event: { data: { run_id: run, event: { id, data: { workspaceId: me.workspaceId, campaignId: shop.brandId, adId } } } }, error: new Error("x") });
    const count = async () => must(await admin.from("notifications").select("title").eq("workspace_id", me.workspaceId).eq("kind", "job_failed")).map((n) => n.title);
    await Promise.all([1, 2, 3].map((n) => fail(`00000000-0000-4000-8000-00000000000${n}`, `run-${n}`, batchKey("one-press", `ad-${n}`))));
    expect(await count()).toEqual(["The pictures could not be made again"]);
    await fail("00000000-0000-4000-8000-000000000004", "run-4", "alone");
    expect((await count()).sort()).toEqual(["The pictures could not be made again", "Your change could not be made"]);
  }, 60_000);
});
