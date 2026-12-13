import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { must, ok } from "@marketone/core/db";
import { browser } from "../support/session.ts";
import { admin, hasLocalDb, makePerson, removePeople, type Person } from "../support/db.ts";
import { resetAnswers } from "./answers.ts";
import { answers, campaignJob, stateOf } from "./campaign.ts";
import { Runner } from "./runner.ts";
import { bench, makeCampaign, makeShop, type Bench, type Shop } from "./shop.ts";
import type { SavedCopy } from "@/server/generation/copy.ts";

const { sent } = vi.hoisted(() => ({ sent: [] as { name: string; data: Record<string, unknown> }[] }));
vi.mock("@/inngest/client.ts", async (original) => ({ ...(await original<object>()), send: vi.fn(async (name: string, data: Record<string, unknown>) => { sent.push({ name, data }); }) }));
vi.mock("@/server/learning/recall.ts", () => ({ recallFor: async () => ({ recall: null, lessons: [], similar: [], text: "" }) }));

type Who = import("@/server/generation/review.ts").Who;
const edit = (o: { changes?: { path: string; value: string }[]; visualNote?: string | null; preference?: string | null; newClaims?: string[]; reply?: string }) => ({ changes: [], visualNote: null, scriptNote: null, newClaims: [], preference: null, reply: "Done.", ...o });

describe.skipIf(!hasLocalDb)("changing finished ads", () => {
  let me: Person, stranger: Person, shop: Shop, campaignId: string, who: Who, b: Bench;
  const read = async (id: string) => must(await admin.from("ads").select("*").eq("id", id).single());
  const copyOf = async (id: string) => (await read(id)).copy as unknown as SavedCopy;
  let live: string | null = null;
  const readyAds = async (format?: string) => (await stateOf(campaignId)).ads.filter((a) => a.status === "ready" && a.id !== live && (!format || a.format === format));
  const use = async (over: Record<string, unknown> = {}) => { b = await bench(me.workspaceId, await answers(over)); return b; };
  const redo = async (adId: string, o: Partial<{ instruction: string; hookOnly: boolean; asNewVersion: boolean }> = {}) => {
    const { redoAd } = await import("@/server/generation/edit.ts");
    return new Runner().run((steps) => redoAd(b.deps, steps, { workspaceId: me.workspaceId, campaignId, adId, instruction: null, asNewVersion: false, hookOnly: false, key: randomUUID(), ...o }));
  };

  beforeAll(async () => {
    resetAnswers();
    [me, stranger] = await Promise.all([makePerson("changes"), makePerson("stranger")]);
    shop = await makeShop(me.workspaceId);
    ({ campaignId } = await makeCampaign(shop, { platforms: { meta: ["image", "video"], tiktok: ["video"], reddit: ["image"] } }));
    await use();
    const runner = new Runner();
    await runner.run(campaignJob(runner, b.deps, { workspaceId: me.workspaceId, campaignId }));
    const workspace = must(await admin.from("workspaces").select("*").eq("id", me.workspaceId).single());
    who = { workspace, user: { id: me.id, email: me.email } as Who["user"], db: admin };
  }, 120_000);
  afterAll(removePeople);
  beforeEach(async () => { sent.length = 0; await use(); });

  it("changes only what one sentence asked for and keeps the locked parts", async () => {
    const [ad] = await readyAds("image");
    const before = await copyOf(ad!.id);
    ok(await admin.from("ads").update({ locks: ["overlay.headline"] }).eq("id", ad!.id));
    await use({ ad_edit: edit({ changes: [{ path: "platforms.meta.headline", value: "Grind it quietly, £189" }, { path: "overlay.headline", value: "Should not be taken" }], reply: "The Meta headline is warmer now." }) });
    const out = await redo(ad!.id, { instruction: "Make it warmer" });
    const after = await copyOf(ad!.id);
    expect(out).toMatchObject({ changed: true, reply: "The Meta headline is warmer now." });
    expect(after.platforms.meta?.headline).toBe("Grind it quietly, £189");
    expect(after.overlay).toEqual(before.overlay);
    expect(after.platforms.meta?.body).toBe(before.platforms.meta?.body);
    expect(b.sent).toHaveLength(0);
    const edits = must(await admin.from("ad_edits").select("field, instruction").eq("ad_id", ad!.id));
    expect(edits).toContainEqual({ field: "platforms.meta.headline", instruction: "Make it warmer" });
    ok(await admin.from("ads").update({ locks: [] }).eq("id", ad!.id));
  });

  it("takes an untrue claim back and says why", async () => {
    const [ad] = await readyAds("image");
    const before = await copyOf(ad!.id);
    const lie = "Voted the best grinder in Britain";
    await use({
      ad_edit: edit({ changes: [{ path: "platforms.meta.headline", value: lie }] }),
      critic_fast: (c: { ctx: unknown }) => { void c; return { details: [], specificity: 8, swapTest: { pass: true, reason: "ok" }, cliches: [], claims: [{ claim: lie, supported: false, source: null, kind: "award_or_ranking" }], policyRisks: [], note: "Cut the award." }; },
    });
    const out = await redo(ad!.id, { instruction: "Say we are the best" });
    expect(out.changed).toBe(false);
    expect(out.reply).toContain(lie);
    expect(await copyOf(ad!.id)).toEqual(before);
    expect((await read(ad!.id)).status).toBe("ready");
  });

  it("redraws the picture only when the sentence is about the picture", async () => {
    const [ad] = await readyAds("image");
    const before = await copyOf(ad!.id);
    await use({ ad_edit: edit({ visualNote: "Show it in a garden.", reply: "The grinder is now in a garden." }) });
    expect((await redo(ad!.id, { instruction: "Show it outside" })).changed).toBe(true);
    expect(b.sent.map((x) => x.task)).toContain("image_final");
    expect(await copyOf(ad!.id)).toEqual(before);
    const { loadContext } = await import("@/server/generation/context.ts");
    const { assetPlan } = await import("@/server/generation/aspects.ts");
    const shapes = assetPlan(await loadContext(b.deps, campaignId), "image").images.length;
    const files = must(await admin.from("assets").select("id").eq("ad_id", ad!.id).eq("kind", "image").eq("status", "ready"));
    expect(files).toHaveLength(shapes);
  });

  it("learns a taste once the same wish comes back on another ad", async () => {
    const [one, two] = await readyAds();
    const rule = "Say the price in the headline.";
    await use({ ad_edit: edit({ changes: [{ path: "overlay.sub", value: "Only £189" }], preference: rule }) });
    await redo(one!.id, { instruction: "Show the price" });
    const taste = async () => ((must(await admin.from("brands").select("creative_settings").eq("id", shop.brandId).single()).creative_settings ?? {}) as { voicePreferences?: { rule: string }[] }).voicePreferences ?? [];
    expect(await taste()).toHaveLength(0);
    await redo(two!.id, { instruction: "Put the price on it" });
    expect((await taste()).map((t) => t.rule)).toEqual([rule]);
  });

  it("writes a new opening and leaves the rest", async () => {
    const [ad] = await readyAds("image");
    const before = await copyOf(ad!.id);
    const out = await redo(ad!.id, { hookOnly: true });
    const after = await copyOf(ad!.id);
    expect(out.reply).toContain("New opening 1");
    expect(after.overlay.headline).not.toBe(before.overlay.headline);
    expect(after.overlay.button).toBe(before.overlay.button);
    expect(after.platforms.meta?.headline).toBe(before.platforms.meta?.headline);
    expect(b.sent).toHaveLength(0);
  });

  it("makes new versions side by side and leaves the original alone", async () => {
    const [ad] = await readyAds("image");
    const before = await read(ad!.id);
    const { makeVariants } = await import("@/server/generation/variants.ts");
    const published: string[] = [];
    const { adIds } = await new Runner().run((steps) => makeVariants(b.deps, steps, { workspaceId: me.workspaceId, campaignId, adId: ad!.id, count: 2, instruction: "Try a morning scene.", publishWhenReady: true, key: "v1" }, async (id) => { published.push(id); }));
    expect(adIds).toHaveLength(2);
    expect(published.sort()).toEqual([...adIds].sort());
    const made = await Promise.all(adIds.map(read));
    expect(made.map((a) => a.status)).toEqual(["ready", "ready"]);
    expect(made.every((a) => a.based_on_ad_id === (before.based_on_ad_id ?? before.id))).toBe(true);
    expect(new Set(made.map((a) => (a.copy as unknown as SavedCopy).overlay.headline)).size).toBe(2);
    expect((await read(ad!.id)).copy).toEqual(before.copy);
  });

  it("never touches an ad that is already running", async () => {
    const [ad] = await readyAds("image");
    const before = await read(ad!.id);
    const connection = must(await admin.from("ad_connections").insert({ workspace_id: me.workspaceId, platform: "meta", mode: "demo", external_account_id: randomUUID(), account_name: "Test", currency: "GBP", timezone: "Europe/London" }).select("id").single());
    ok(await admin.from("platform_entities").insert({ workspace_id: me.workspaceId, campaign_id: campaignId, ad_id: ad!.id, platform: "meta", connection_id: connection.id, level: "ad", external_id: randomUUID(), plain_status: "live" }));
    live = ad!.id;
    await use({ ad_edit: edit({ changes: [{ path: "overlay.sub", value: "Now £189" }] }) });
    const out = await redo(ad!.id, { instruction: "Show the price" });
    expect(out.changed).toBe(true);
    expect(out.adId).not.toBe(ad!.id);
    expect((await read(ad!.id)).copy).toEqual(before.copy);
    expect(await read(out.adId)).toMatchObject({ status: "ready", based_on_ad_id: before.based_on_ad_id ?? ad!.id });
    const { decline } = await import("@/server/generation/review.ts");
    await expect(decline(who, ad!.id)).rejects.toThrow(/Pause it in Results/);
  });

  it("saves typed words, holds platform limits and asks for allowed buttons", async () => {
    const { editField } = await import("@/server/generation/review.ts");
    const ad = (await readyAds("image")).at(-1)!;
    const save = (field: string, value: string) => editField(b.deps, who, { adId: ad.id, field, value, key: randomUUID() });
    expect(await save("overlay.sub", "  Free return for 60 days  ")).toMatchObject({ value: "Free return for 60 days", film: false });
    expect((await copyOf(ad.id)).overlay.sub).toBe("Free return for 60 days");
    expect(b.sent).toHaveLength(0);
    await expect(save("platforms.meta.headline", "x".repeat(400))).rejects.toThrow(/can have up to \d+ characters. This has 400/);
    await expect(save("platforms.meta.button", "Grab it")).rejects.toThrow(/does not offer that button/);
    await expect(save("overlay.headline", " ")).rejects.toThrow(/cannot be empty/);
    await expect(save("visual_spec.scene", "x")).rejects.toThrow(/cannot be changed here/);
  });

  it("approves, declines, restores and swaps", async () => {
    const r = await import("@/server/generation/review.ts");
    const [first] = await readyAds();
    const group = first!.group_id;
    expect(await r.decline(who, first!.id)).toEqual({ status: "declined" });
    await expect(r.restore({ ...who, workspace: { ...who.workspace, id: stranger.workspaceId } }, first!.id)).rejects.toThrow(/could not be found/);
    expect(await r.restore(who, first!.id)).toEqual({ status: "ready" });

    const spare = (await stateOf(campaignId)).ads.find((a) => a.status === "runner_up" && a.group_id === group)!;
    expect(await r.swapIn(b.deps, who, { runnerUpId: spare.id, insteadOf: first!.id })).toEqual({ adId: spare.id, making: false });
    expect((await read(first!.id)).status).toBe("runner_up");
    expect((await read(spare.id)).status).toBe("ready");

    const idea = (await stateOf(campaignId)).concepts.find((c) => c.status === "runner_up")!;
    const fresh = await r.swapIn(b.deps, who, { conceptId: idea.id });
    expect(fresh.making).toBe(true);
    expect(sent.at(-1)).toMatchObject({ name: "ad/regenerate.requested", data: { adId: fresh.adId } });
    expect((await redo(fresh.adId)).changed).toBe(true);
    expect((await read(fresh.adId)).status).toBe("ready");

    const { approved } = await r.approveAll(who, { campaignId });
    expect(approved).toBeGreaterThan(2);
    expect(await readyAds()).toHaveLength(0);
    // A changed ad has to be approved again
    await use({ ad_edit: edit({ changes: [{ path: "overlay.sub", value: "Sixty days to try it" }] }) });
    await redo(fresh.adId, { instruction: "Say you can try it" });
    expect(await read(fresh.adId)).toMatchObject({ status: "ready", approved_by: null });
  });

  it("shows the gallery, one ad and the library to members only", async () => {
    const { loadAd, loadGallery, loadLibrary } = await import("@/server/generation/loaders.ts");
    await browser.signIn(me);
    const gallery = await loadGallery(campaignId);
    const group = gallery.groups[0]!;
    expect(group.picked.length).toBeGreaterThan(2);
    expect(group.ideas.length).toBeGreaterThan(0);
    for (const card of group.picked) {
      expect(card.media[0]?.url, card.name).toMatch(/^http/);
      expect(card.changedSinceTest ? null : card.why[0], card.name).not.toBeUndefined();
      expect(Object.values(card.buttons)).not.toContain(undefined);
    }
    expect(group.studies.map((s) => s.round).sort()).toEqual([1, 2]);
    const detail = await loadAd(group.picked[0]!.id);
    expect(detail.recipe.facts.length).toBeGreaterThan(0);
    expect(detail.recipe.framework?.name).toBeTruthy();
    expect(detail.recipe.made.length).toBeGreaterThan(0);
    expect(detail.judge.length).toBeGreaterThan(0);
    expect(detail.lineage.graph.nodes.map((n) => n.label)).toEqual(expect.arrayContaining(["Ad", "Concept", "Fact", "AudienceGroup"]));
    expect(detail.limits.meta?.headline).toBeGreaterThan(0);
    const library = await loadLibrary({ platform: "meta", sort: "best" });
    expect(library.total).toBeGreaterThan(2);
    expect(library.ads[0]?.campaignName).toBe("Northmill One");
    expect((await loadLibrary({ search: "zzzz nothing" })).total).toBe(0);
    // Scores from invented people say so, and so does every ad of an example campaign
    expect(library.ads.filter((x) => x.judge).length).toBeGreaterThan(0);
    expect(library.ads.every((x) => x.isSimulated === (x.judge !== null) && !x.isExample)).toBe(true);
    expect(library.campaigns).toContainEqual({ id: campaignId, name: "Northmill One", isExample: false });
    await admin.from("campaigns").update({ is_history: true }).eq("id", campaignId);
    const made = await loadLibrary({ campaignId });
    await admin.from("campaigns").update({ is_history: false }).eq("id", campaignId);
    expect(made.ads.length > 0 && made.ads.every((x) => x.isExample)).toBe(true);
    expect(made.campaigns.find((c) => c.id === campaignId)?.isExample).toBe(true);

    await browser.signIn(stranger);
    await expect(loadGallery(campaignId)).rejects.toThrow();
    await expect(loadAd(group.picked[0]!.id)).rejects.toThrow();
    const { approveAd, editAdField } = await import("@/server/generation/actions.ts");
    expect((await approveAd({ adId: group.picked[0]!.id })).ok).toBe(false);
    expect((await editAdField({ adId: group.picked[0]!.id, field: "overlay.sub", value: "Hacked" })).ok).toBe(false);
  });

  it("answers as one person from the test", async () => {
    const { ask } = await import("@/server/generation/review.ts");
    const study = (await stateOf(campaignId)).studies.find((s) => s.status === "complete")!;
    await expect(ask(who, { studyId: study.id, twinRef: "nobody", question: "Why?" })).rejects.toThrow(/did not take part/);
    await expect(ask({ ...who, workspace: { ...who.workspace, id: stranger.workspaceId } }, { studyId: study.id, twinRef: "nobody", question: "Why?" })).rejects.toThrow(/could not be found/);
  });

  it("makes the plain chatbot version for the side by side", async () => {
    const { makeGeneric } = await import("@/server/generation/baseline.ts");
    await new Runner().run((steps) => makeGeneric(b.deps, steps, { workspaceId: me.workspaceId, campaignId, key: "g1" }));
    const saved = must(await admin.from("campaigns").select("compare_generic").eq("id", campaignId).single()).compare_generic;
    expect(saved).toMatchObject({ status: "ready", headline: "Elevate your coffee" });
  });
});
