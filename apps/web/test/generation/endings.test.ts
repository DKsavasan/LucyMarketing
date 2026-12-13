import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdCopy } from "@marketone/core";
import { must } from "@marketone/core/db";
import type { LlmDoubleCall } from "@marketone/integrations";
import { admin, hasLocalDb, makePerson, removePeople, type Person } from "../support/db.ts";
import { closeStalled, findStalled, STOPPED } from "@/server/generation/stalled.ts";
import { base, goodPicture, goodText, resetAnswers } from "./answers.ts";
import { answers, campaignJob, stateOf } from "./campaign.ts";
import { Crash, Runner } from "./runner.ts";
import { bench, makeCampaign, makeShop, type Bench, type Shop } from "./shop.ts";

vi.mock("@/inngest/client.ts", async (original) => ({ ...(await original<object>()), send: vi.fn(async () => undefined) }));
vi.mock("@/server/learning/recall.ts", () => ({ recallFor: async () => ({ recall: null, lessons: [], similar: [], text: "" }) }));

const passes = { ...goodPicture, ...goodText };
const finalOnly = (answer: (c: LlmDoubleCall) => object) => (c: LlmDoubleCall) => (c.task === "critic" ? answer(c) : passes);

describe.skipIf(!hasLocalDb)("how a campaign ends", () => {
  let me: Person, shop: Shop;
  beforeAll(async () => { me = await makePerson("endings"); });
  afterAll(removePeople);
  // A new shop each time, because an idea a shop has used before is dropped
  beforeEach(async () => { resetAnswers(); shop = await makeShop(me.workspaceId); });
  afterEach(() => { vi.restoreAllMocks(); });

  const run = async (b: Bench, campaignId: string, runner = new Runner()) => runner.run(campaignJob(runner, b.deps, { workspaceId: me.workspaceId, campaignId }));
  /** The same job, with one group whose own job is lost before it starts or after it is done. */
  const runLosing = (b: Bench, campaignId: string, lost: string, when: "before" | "after") => {
    const runner = new Runner();
    return runner.run(campaignJob(runner, b.deps, { workspaceId: me.workspaceId, campaignId }, undefined, async (groupId, make) => {
      if (groupId !== lost) return make();
      if (when === "after") await make();
      throw new Error("the group's job was lost");
    }));
  };

  it("finishes one audience when the other one's job is lost, says so, and makes the rest on a new try", async () => {
    const { campaignId, groupIds } = await makeCampaign(shop, { groups: 2, platforms: { meta: ["image"] } });
    const b = await bench(me.workspaceId, await answers());
    const out = await runLosing(b, campaignId, groupIds[1]!, "before");
    const s = await stateOf(campaignId);
    expect(out.ready).toBe(3);
    expect(s.campaign.status).toBe("review");
    expect(s.campaign.error).toMatch(/Try again for the rest\.$/);
    expect(s.ads.filter((a) => a.status === "generating")).toHaveLength(0);

    await run(b, campaignId);
    const after = await stateOf(campaignId);
    for (const id of groupIds) expect(after.ads.filter((a) => a.group_id === id && a.status === "ready")).toHaveLength(3);
    expect(after.campaign).toMatchObject({ status: "review", error: null });
  }, 180_000);

  it("keeps every finished ad of a group whose answer never came back", async () => {
    const { campaignId, groupIds } = await makeCampaign(shop, { groups: 2, platforms: { meta: ["image"] } });
    const b = await bench(me.workspaceId, await answers());
    const out = await runLosing(b, campaignId, groupIds[0]!, "after");
    const s = await stateOf(campaignId);
    expect(out.ready).toBe(6);
    expect(s.campaign).toMatchObject({ status: "review", error: null });
    expect(s.ads.filter((a) => a.status === "generating")).toHaveLength(0);
  }, 180_000);

  it("closes a campaign that nobody is working on any more, and goes on from there on a new try", async () => {
    const { campaignId, groupIds } = await makeCampaign(shop, { groups: 2, platforms: { meta: ["image"] } });
    const b = await bench(me.workspaceId, await answers());
    const runner = new Runner();
    runner.dieAt = (id) => (/compose:0$/.test(id) ? "after" : null);
    await expect(run(b, campaignId, runner)).rejects.toThrow(Crash);
    const job = { workspaceId: me.workspaceId, campaignId };
    // Still busy a moment ago, so it is left alone
    expect(await closeStalled(b.deps, job)).toEqual({ closed: false });
    const later = Date.now() + 40 * 60_000;
    vi.spyOn(Date, "now").mockImplementation(() => later);
    expect((await findStalled(admin)).campaigns).toContainEqual(job);
    expect(await closeStalled(b.deps, job)).toEqual({ closed: true });
    vi.restoreAllMocks();
    const s = await stateOf(campaignId);
    expect(["failed", "review"]).toContain(s.campaign.status);
    expect(s.campaign.error).toMatch(/Try again/);
    expect(s.ads.filter((a) => a.status === "generating")).toHaveLength(0);
    expect(s.ads.some((a) => a.status === "failed" && a.error === STOPPED)).toBe(true);

    resetAnswers();
    await run(b, campaignId);
    const after = await stateOf(campaignId);
    expect(after.campaign.status).toBe("review");
    for (const id of groupIds) expect(after.ads.filter((a) => a.group_id === id && a.status === "ready").length).toBeGreaterThanOrEqual(3);
    expect(after.ads.filter((a) => a.status === "generating")).toHaveLength(0);
  }, 240_000);

  it("counts an ad that was finished although its job got lost", async () => {
    const { campaignId } = await makeCampaign(shop, { platforms: { meta: ["image"] } });
    const b = await bench(me.workspaceId, await answers());
    const runner = new Runner();
    let lost: string | null = null;
    const out = await runner.run(campaignJob(runner, b.deps, { workspaceId: me.workspaceId, campaignId }, (crew) => ({ ...crew, build: async (id) => { const built = await crew.build(id); lost ??= id; if (id === lost) throw new Error("timed out"); return built; } })));
    const s = await stateOf(campaignId);
    expect(out.ready).toBe(3);
    expect(["ready", "runner_up"]).toContain(s.ads.find((a) => a.id === lost)?.status);
  }, 120_000);

  it("says on the ad why its film is missing", async () => {
    const { campaignId } = await makeCampaign(shop, { platforms: { meta: ["image"], tiktok: ["video"] } });
    const b = await bench(me.workspaceId, await answers(), { failWhen: (i) => (i.task === "video_standard" ? "broken" : null) });
    await run(b, campaignId);
    const s = await stateOf(campaignId);
    const films = s.ads.filter((a) => a.format === "video" && a.status === "ready");
    expect(s.campaign.status).toBe("review");
    expect(films.length).toBeGreaterThan(0);
    for (const ad of films) expect(ad.error).toMatch(/runs as a picture for now/);
  }, 120_000);

  it("tells the owner when no film came out of it at all, and gives another idea a chance first", async () => {
    const { campaignId } = await makeCampaign(shop, { platforms: { meta: ["image"], tiktok: ["video"] } });
    const claim = { claim: "Voted best in Britain", supported: false, source: null, kind: "award_or_ranking" as const };
    const b = await bench(me.workspaceId, await answers({ critic: finalOnly((c) => (c.vars.ad?.includes("In the video") ? { ...passes, claims: [claim] } : passes)) }));
    const out = await run(b, campaignId);
    const s = await stateOf(campaignId);
    expect(out.ready).toBeGreaterThanOrEqual(2);
    expect(s.campaign.status).toBe("review");
    expect(s.campaign.error).toMatch(/^There is no video this time\. The one we started was left out\./);
    expect(s.ads.filter((a) => a.format === "video" && a.status === "failed").length).toBeGreaterThan(1);
  }, 120_000);

  it("turns a still idea into the film when no moving idea is left", async () => {
    const { campaignId } = await makeCampaign(shop, { platforms: { meta: ["image"], tiktok: ["video"] } });
    const all = await answers(), write = all.concepts as (c: LlmDoubleCall) => { concepts: { format: string }[] };
    const b = await bench(me.workspaceId, { ...all, concepts: (c: LlmDoubleCall) => ({ concepts: write(c).concepts.map((x) => ({ ...x, format: "image" })) }) });
    await run(b, campaignId);
    const s = await stateOf(campaignId), film = s.ads.find((a) => a.format === "video" && a.status === "ready");
    expect(film?.error).toBeNull();
    expect(s.assets.some((a) => a.ad_id === film?.id && a.kind === "video" && a.status === "ready")).toBe(true);
    expect(s.campaign.error).toBeNull();
  }, 120_000);

  it("lets an ad with one loose phrase through and names the phrase", async () => {
    const { campaignId } = await makeCampaign(shop, { platforms: { meta: ["image"] }, adsPerGroup: 1 });
    const loose = { claim: "The kindest start to a morning", supported: false, source: null, kind: "loose_wording" as const };
    const copy = (c: LlmDoubleCall) => { const made = (base.copy as (c: LlmDoubleCall) => AdCopy)(c); return { ...made, overlay: { ...made.overlay, sub: "The kindest start to a morning" } }; };
    const b = await bench(me.workspaceId, await answers({ copy, critic: finalOnly(() => ({ ...passes, claims: [loose] })) }));
    const out = await run(b, campaignId);
    const s = await stateOf(campaignId);
    expect(out.ready).toBe(1);
    expect(s.ads.find((a) => a.status === "ready")?.error).toBe('Check "The kindest start to a morning" before you approve this ad. Nothing we know about your brand says so.');
    expect(s.ads.filter((a) => a.status === "failed")).toHaveLength(0);
    // Sent back once for it, not more
    const perAd = new Map<string, number>();
    for (const c of b.calls.filter((x) => x.promptKey === "copy")) perAd.set(String(c.ctx.adId), (perAd.get(String(c.ctx.adId)) ?? 0) + 1);
    expect(Math.max(...perAd.values())).toBe(2);
  }, 120_000);

  it("keeps the number of paid calls low", async () => {
    const { campaignId } = await makeCampaign(shop, { platforms: { meta: ["image", "carousel"], tiktok: ["video"] } });
    const b = await bench(me.workspaceId, await answers());
    await run(b, campaignId);
    const ads = (await stateOf(campaignId)).ads.filter((a) => a.status !== "archived").length;
    const count = (key: string, task?: string) => b.calls.filter((c) => c.promptKey === key && (!task || c.task === task)).length;
    if (process.env.SHOW_CALLS) {
      const all = new Map<string, number>();
      for (const c of b.calls) all.set(`${c.promptKey} on ${c.task}`, (all.get(`${c.promptKey} on ${c.task}`) ?? 0) + 1);
      for (const f of b.sent) all.set(`fal ${f.task}`, (all.get(`fal ${f.task}`) ?? 0) + 1);
      console.log(ads, "ads", Object.fromEntries(all));
    }
    expect(count("visual_spec")).toBeLessThanOrEqual(ads + 1);
    expect(count("copy")).toBe(ads);
    expect(count("critic", "critic")).toBeLessThanOrEqual(ads + 1);
    // The long list of short picture texts is written by the small model
    expect(count("image_prompt", "critic_fast")).toBe(count("image_prompt"));
    expect(count("reference_query", "critic_fast")).toBe(count("reference_query"));
  }, 120_000);
});

describe.skipIf(!hasLocalDb)("a product without a photo", () => {
  let me: Person, shop: Shop;
  beforeAll(async () => { me = await makePerson("no-photo"); shop = await makeShop(me.workspaceId, { photo: false }); });
  afterAll(removePeople);
  beforeEach(resetAnswers);

  it("plans pictures without it, says so, and never pays to redraw an invented one", async () => {
    const { campaignId } = await makeCampaign(shop, { platforms: { meta: ["image"] }, adsPerGroup: 1 });
    const b = await bench(me.workspaceId, await answers());
    const runner = new Runner();
    await runner.run(campaignJob(runner, b.deps, { workspaceId: me.workspaceId, campaignId }));
    const ready = (await stateOf(campaignId)).ads.filter((a) => a.status === "ready");
    expect(ready).toHaveLength(1);
    expect(ready[0]?.error).toBe("We have no photo of Northmill One, so this picture leaves it out. Add a photo, then try the picture again.");
    expect(b.calls.filter((c) => c.promptKey === "concepts").every((c) => c.vars.campaign?.includes("There is no photo of the product"))).toBe(true);
    expect(b.calls.filter((c) => c.promptKey === "visual_spec").every((c) => c.vars.productPhotos?.includes("must not show the product"))).toBe(true);
  }, 120_000);

  it("still makes the ad when no picture comes back at all", async () => {
    const { campaignId } = await makeCampaign(shop, { platforms: { meta: ["image"] }, adsPerGroup: 1 });
    const b = await bench(me.workspaceId, await answers());
    b.refuse.reason = () => "refused";
    const runner = new Runner();
    await runner.run(campaignJob(runner, b.deps, { workspaceId: me.workspaceId, campaignId }));
    const ready = (await stateOf(campaignId)).ads.find((a) => a.status === "ready");
    expect(ready?.error).toBe("A new picture could not be made, so this ad uses a plain background in your colours. You can retry images later.");
  }, 120_000);

  it("ends on a plain ground when the model draws one anyway", async () => {
    const { campaignId } = await makeCampaign(shop, { platforms: { meta: ["image"] }, adsPerGroup: 1 });
    const b = await bench(me.workspaceId, await answers({ critic: finalOnly(() => ({ ...passes, visual: { ...goodPicture.visual, productIntact: false }, note: "The grinder is made up." })) }));
    const runner = new Runner();
    const out = await runner.run(campaignJob(runner, b.deps, { workspaceId: me.workspaceId, campaignId }));
    const s = await stateOf(campaignId), ready = s.ads.find((a) => a.status === "ready")!;
    expect(out.ready).toBe(1);
    expect(ready.error).toMatch(/^We have no photo of your product and a made-up one would mislead people/);
    const finals = must(await admin.from("assets").select("ad_id, params").eq("campaign_id", campaignId).eq("kind", "raw_image")).filter((r) => r.ad_id === ready.id && (r.params as { meta?: { stage?: string } }).meta?.stage === "final");
    expect(finals).toHaveLength(2);
  }, 120_000);
});
