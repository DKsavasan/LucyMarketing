import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { must, ok } from "@marketone/core/db";
import { IntegrationError } from "@marketone/integrations";
import { graphemeLength, type AdCopy } from "@marketone/core";
import { admin, hasLocalDb, makePerson, removePeople, type Person } from "../support/db.ts";
import { redoAd } from "@/server/generation/edit.ts";
import { rehearsal } from "@/server/generation/rehearsal.ts";
import { STOPPED } from "@/server/generation/stalled.ts";
import { base, goodPicture, goodText, resetAnswers } from "./answers.ts";
import { answers, campaignJob, stateOf } from "./campaign.ts";
import { Runner } from "./runner.ts";
import { bench, makeCampaign, makeShop, type Shop } from "./shop.ts";

vi.mock("@/inngest/client.ts", async (original) => ({ ...(await original<object>()), send: vi.fn(async () => undefined) }));
vi.mock("@/server/learning/recall.ts", () => ({ recallFor: async () => ({ recall: null, lessons: [], similar: [], text: "" }) }));

const spentOn = async (campaignId: string) => must(await admin.from("usage_costs").select("cost_usd").eq("campaign_id", campaignId)).reduce((sum, c) => sum + Number(c.cost_usd), 0);

describe.skipIf(!hasLocalDb)("a whole campaign", () => {
  let me: Person, shop: Shop;
  beforeAll(async () => { me = await makePerson("generation"); shop = await makeShop(me.workspaceId); });
  afterAll(removePeople);
  beforeEach(resetAnswers);

  it("turns a plan into three checked ads per group", async () => {
    const { campaignId, groupIds } = await makeCampaign(shop, { groups: 2 });
    const b = await bench(me.workspaceId, await answers());
    const runner = new Runner();
    const out = await runner.run(campaignJob(runner, b.deps, { workspaceId: me.workspaceId, campaignId }));
    const s = await stateOf(campaignId);
    expect(runner.gaveUp).toEqual([]);
    expect(s.campaign.status).toBe("review");
    expect(out.ready).toBe(6);
    for (const id of groupIds) {
      const ideas = s.concepts.filter((c) => c.group_id === id && c.status !== "rejected");
      expect(ideas.length).toBeGreaterThanOrEqual(8);
      expect(ideas.length).toBeLessThanOrEqual(12);
      expect(ideas.filter((c) => c.explores).length).toBeGreaterThanOrEqual(Math.ceil(ideas.length / 5));
      const ads = s.ads.filter((a) => a.group_id === id);
      expect(ads.filter((a) => a.status === "ready")).toHaveLength(3);
      expect(ads.filter((a) => a.status === "generating")).toHaveLength(0);
      expect(s.studies.filter((x) => x.group_id === id && x.status === "complete").map((x) => x.round).sort()).toEqual([1, 2]);
    }
    for (const ad of s.ads.filter((a) => a.status === "ready" || a.status === "runner_up")) {
      const copy = ad.copy as unknown as AdCopy;
      expect(ad.traits, ad.name).not.toBeNull();
      expect(ad.critic, ad.name).toMatchObject({ pass: true });
      expect((ad.why as string[])[0], ad.name).toBeTruthy();
      expect(copy.platforms.meta ?? copy.platforms.tiktok).toBeDefined();
      if (copy.platforms.meta) expect(graphemeLength(copy.platforms.meta.headline)).toBeLessThanOrEqual(40);
      expect(s.assets.some((a) => a.ad_id === ad.id && ["image", "carousel_frame"].includes(a.kind) && a.status === "ready")).toBe(true);
      if (ad.format === "video") expect(s.assets.some((a) => a.ad_id === ad.id && a.kind === "video" && a.status === "ready")).toBe(true);
    }
    expect(s.ads.filter((a) => a.status === "ready").some((a) => a.format === "video")).toBe(true);
    expect(s.refs.length).toBeGreaterThan(0);
    const lineage = must(await admin.from("memory_outbox").select("payload").eq("workspace_id", me.workspaceId).eq("kind", "lineage"));
    for (const ad of s.ads.filter((a) => a.status === "ready")) expect(lineage.some((l) => (l.payload as { adId: string }).adId === ad.id)).toBe(true);
    const costs = must(await admin.from("usage_costs").select("ad_id, cost_usd").eq("campaign_id", campaignId));
    expect(costs.some((c) => c.ad_id !== null && Number(c.cost_usd) > 0)).toBe(true);
    for (const p of s.progress) expect(p.label).not.toMatch(/undefined|null|_|—|→/);
  }, 120_000);

  it("never sends a job to fal twice, wherever the process dies", async () => {
    const { campaignId } = await makeCampaign(shop, { platforms: { meta: ["image"], tiktok: ["video"] } });
    const b = await bench(me.workspaceId, await answers());
    const runner = new Runner();
    // Dies after every seventh step, with its work done but not written down every other time
    let n = 0;
    runner.dieAt = () => (++n % 7 === 0 ? (n % 14 === 0 ? "before" : "after") : null);
    const { crashes, result } = await runner.untilDone(campaignJob(runner, b.deps, { workspaceId: me.workspaceId, campaignId }));
    const s = await stateOf(campaignId);
    expect(crashes).toBeGreaterThan(10);
    expect(result.ready).toBe(3);
    const jobs = s.assets.filter((a) => a.request_id !== null);
    expect(new Set(jobs.map((a) => a.request_id)).size).toBe(jobs.length);
    expect(b.sent.length).toBe(jobs.length);
    expect(s.ads.filter((a) => a.status === "generating")).toHaveLength(0);
    expect(new Set(s.concepts.map((c) => c.position)).size).toBe(s.concepts.length);

    // The same request again finds everything done
    const sent = b.sent.length, ads = s.ads.length;
    const again = new Runner();
    await again.run(campaignJob(again, b.deps, { workspaceId: me.workspaceId, campaignId }));
    expect(b.sent.length).toBe(sent);
    expect((await stateOf(campaignId)).ads).toHaveLength(ads);
  }, 180_000);

  it("makes only the failing part again, with the checker's note", async () => {
    const { campaignId } = await makeCampaign(shop, { platforms: { meta: ["image"] }, adsPerGroup: 1 });
    let looks = 0;
    const b = await bench(me.workspaceId, await answers({ critic: (c: { task: string }) => (c.task === "critic" && looks++ === 0 ? { ...goodPicture, visual: { ...goodPicture.visual, productIntact: false }, ...goodText, note: "The dial has moved to the left side." } : { ...goodPicture, ...goodText }) }));
    const runner = new Runner();
    await runner.run(campaignJob(runner, b.deps, { workspaceId: me.workspaceId, campaignId }, undefined));
    const s = await stateOf(campaignId);
    const ready = s.ads.filter((a) => a.status === "ready");
    expect(ready).toHaveLength(1);
    const made = s.ads.filter((a) => a.status !== "archived").length;
    expect(b.calls.filter((c) => c.promptKey === "copy")).toHaveLength(made);
    expect(b.sent.filter((x) => x.task === "image_final")).toHaveLength(made + 1);
    expect(b.calls.some((c) => c.promptKey === "image_prompt" && c.vars.note?.includes("The dial has moved"))).toBe(true);
    // The plan of the picture was fine, so it is not paid for again
    expect(b.calls.filter((c) => c.promptKey === "visual_spec")).toHaveLength(s.ads.length);
  }, 120_000);

  it("brings the plain version back when a bolder rewrite turns out untrue", async () => {
    const { campaignId } = await makeCampaign(shop, { platforms: { meta: ["image"] }, adsPerGroup: 1 });
    ok(await admin.from("workspaces").update({ settings: { generation: { sparePerGroup: 0, earlyPerGroup: 0 } } }).eq("id", me.workspaceId));
    let looks = 0;
    const b = await bench(me.workspaceId, await answers({
      critic: (c: { task: string }) => (c.task !== "critic" ? { ...goodPicture, ...goodText } : looks++ === 0 ? { ...goodPicture, ...goodText, swapTest: { pass: false, reason: "Any grinder could say this." } } : { ...goodPicture, ...goodText, claims: [{ claim: "The quietest grinder ever made", supported: false, source: null, kind: "award_or_ranking" }] }),
      copy: (c: { vars: Record<string, string> }) => { const made = (base.copy as (c: unknown) => { overlay: { sub: string } })(c); return c.vars.note === "None." ? made : { ...made, overlay: { ...made.overlay, sub: "The quietest grinder ever made" } }; },
    }));
    const runner = new Runner();
    await runner.run(campaignJob(runner, b.deps, { workspaceId: me.workspaceId, campaignId }));
    ok(await admin.from("workspaces").update({ settings: {} }).eq("id", me.workspaceId));
    const first = (await stateOf(campaignId)).ads[0]!;
    expect((first.copy as unknown as AdCopy).overlay.sub).toBe("38 settings, made in Leeds");
    expect(first.critic).toMatchObject({ claims: [] });
  }, 120_000);

  it("gets through a campaign with the answers used in development, all built on the brand's own facts", async () => {
    const { campaignId } = await makeCampaign(shop, { platforms: { meta: ["image", "carousel"] } });
    const b = await bench(me.workspaceId, rehearsal);
    const runner = new Runner();
    const out = await runner.run(campaignJob(runner, b.deps, { workspaceId: me.workspaceId, campaignId }));
    expect(runner.gaveUp).toEqual([]);
    expect(out.ready).toBe(3);
    const { ads } = await stateOf(campaignId);
    expect(ads.filter((a) => a.status === "ready").every((a) => (a.fact_ids ?? []).length > 0)).toBe(true);
  }, 120_000);

  it("writes text-only ads without paying for a picture", async () => {
    const { campaignId } = await makeCampaign(shop, { platforms: { reddit: ["text"] }, adsPerGroup: 2 });
    const b = await bench(me.workspaceId, await answers());
    const runner = new Runner();
    const out = await runner.run(campaignJob(runner, b.deps, { workspaceId: me.workspaceId, campaignId }));
    expect(runner.gaveUp).toEqual([]);
    expect(out.ready).toBe(2);
    expect(b.sent).toHaveLength(0);
  }, 120_000);

  it("swaps in the next idea when an ad keeps claiming something untrue", async () => {
    const { campaignId } = await makeCampaign(shop, { platforms: { meta: ["image"] }, adsPerGroup: 2 });
    const { workspaceId } = me;
    ok(await admin.from("workspaces").update({ settings: { generation: { sparePerGroup: 0 } } }).eq("id", workspaceId));
    const lie = { ...goodText, claims: [{ claim: "Voted best in Britain", supported: false, source: null, kind: "award_or_ranking" }], note: "Cut the award." };
    let liar: string | null = null;
    const isLiar = (c: { ctx: { adId?: string | null } }) => { liar ??= c.ctx.adId ?? null; return c.ctx.adId === liar; };
    const b = await bench(workspaceId, await answers({ critic_fast: (c: { ctx: { adId?: string | null } }) => (isLiar(c) ? lie : goodText), critic: (c: { task: string; ctx: { adId?: string | null } }) => (c.task === "critic" && isLiar(c) ? { ...goodPicture, ...lie } : { ...goodPicture, ...goodText }) }));
    const runner = new Runner();
    await runner.run(campaignJob(runner, b.deps, { workspaceId, campaignId }));
    const s = await stateOf(campaignId);
    ok(await admin.from("workspaces").update({ settings: {} }).eq("id", workspaceId));
    const bad = s.ads.find((a) => a.id === liar);
    expect(bad?.status).toBe("failed");
    expect(bad?.critic_attempts).toBe(2);
    expect(b.calls.filter((c) => c.promptKey === "copy" && c.ctx.adId === liar)).toHaveLength(3);
    expect(s.ads.filter((a) => a.status === "ready")).toHaveLength(2);
    expect(s.progress.some((p) => p.label.includes("next best"))).toBe(true);
  }, 120_000);

  it("finishes with the brand's own photos when fal has no credit, and can try the pictures again later", async () => {
    const { campaignId } = await makeCampaign(shop, { platforms: { meta: ["image", "carousel"], tiktok: ["video"] } });
    const b = await bench(me.workspaceId, await answers());
    b.refuse.reason = () => "quota";
    const runner = new Runner();
    const out = await runner.run(campaignJob(runner, b.deps, { workspaceId: me.workspaceId, campaignId }));
    const s = await stateOf(campaignId);
    expect(out.ready).toBe(3);
    expect(b.sent).toHaveLength(0);
    expect(s.campaign.status).toBe("review");
    for (const ad of s.ads.filter((a) => a.status === "ready")) {
      expect(ad.error).toMatch(ad.format === "video" ? /runs as a picture for now/ : /your own photo. You can retry images later/);
      expect(s.assets.some((a) => a.ad_id === ad.id && ["image", "carousel_frame"].includes(a.kind) && a.status === "ready")).toBe(true);
    }
    const ad = s.ads.find((a) => a.status === "ready" && a.format !== "video")!;
    // Still no credit: the ad keeps the photo it has, however often this is tried
    for (const key of ["still-out-1", "still-out-2"]) {
      const again = await new Runner().run((steps) => redoAd(b.deps, steps, { workspaceId: me.workspaceId, campaignId, adId: ad.id, instruction: null, asNewVersion: false, hookOnly: false, key }));
      expect(again).toMatchObject({ changed: false, adId: ad.id });
      expect(must(await admin.from("ads").select("status, error").eq("id", ad.id).single())).toEqual({ status: "ready", error: ad.error });
    }
    b.refuse.reason = null;
    const later = new Runner();
    const redone = await later.run((steps) => redoAd(b.deps, steps, { workspaceId: me.workspaceId, campaignId, adId: ad.id, instruction: null, asNewVersion: false, hookOnly: false, key: "retry-1" }));
    expect(redone).toMatchObject({ changed: true, adId: ad.id });
    expect(b.sent.some((x) => x.task === "image_final")).toBe(true);
    expect(must(await admin.from("ads").select("status, error").eq("id", ad.id).single())).toEqual({ status: "ready", error: null });
  }, 120_000);

  it("stops before the cost cap and says so", async () => {
    const { campaignId } = await makeCampaign(shop, { platforms: { meta: ["image"] }, capUsd: 1.1 });
    const b = await bench(me.workspaceId, await answers());
    const runner = new Runner();
    const out = await runner.run(campaignJob(runner, b.deps, { workspaceId: me.workspaceId, campaignId }));
    const s = await stateOf(campaignId);
    expect(await spentOn(campaignId)).toBeLessThanOrEqual(1.1);
    expect(out.ready).toBeGreaterThan(0);
    expect(out.ready).toBeLessThan(3);
    expect(s.campaign.status).toBe("review");
    expect(s.campaign.error).toMatch(/reached its \$1.1 limit/);
  }, 120_000);

  it("holds the cap while jobs are being sent side by side", async () => {
    const { campaignId } = await makeCampaign(shop, { platforms: { meta: ["image"], tiktok: ["video"] }, capUsd: 3.4 });
    // Every finished picture is turned down, so each ad asks for far more than was planned
    const b = await bench(me.workspaceId, await answers({ critic: (c: { task: string }) => (c.task === "critic" ? { ...goodPicture, visual: { ...goodPicture.visual, believable: false }, ...goodText, note: "Looks rendered." } : { ...goodPicture, ...goodText }) }));
    const runner = new Runner();
    await runner.run(campaignJob(runner, b.deps, { workspaceId: me.workspaceId, campaignId }));
    const s = await stateOf(campaignId);
    expect(await spentOn(campaignId)).toBeLessThanOrEqual(3.4);
    expect(b.sent.length).toBeGreaterThan(8);
    expect(s.assets.filter((a) => a.status === "running")).toHaveLength(0);
    expect(s.ads.filter((a) => a.status === "generating")).toHaveLength(0);
  }, 120_000);

  it("lets one ad break without touching the others", async () => {
    const { campaignId } = await makeCampaign(shop, { platforms: { meta: ["image"] }, adsPerGroup: 2 });
    const b = await bench(me.workspaceId, await answers());
    let first: string | null = null;
    const runner = new Runner();
    const out = await runner.run(campaignJob(runner, b.deps, { workspaceId: me.workspaceId, campaignId }, (crew) => ({ ...crew, build: (id) => { first ??= id; return id === first ? Promise.reject(new Error("the process was killed")) : crew.build(id); } })));
    const s = await stateOf(campaignId);
    expect(out.ready).toBe(2);
    expect(s.ads.find((a) => a.id === first)).toMatchObject({ status: "failed", error: STOPPED });
    expect(s.campaign.status).toBe("review");
  }, 120_000);

  it("keeps going without the audience test", async () => {
    const { campaignId } = await makeCampaign(shop, { platforms: { meta: ["image"] }, adsPerGroup: 1 });
    const b = await bench(me.workspaceId, await answers());
    b.deps.ai = { ...b.deps.ai, judge: { ...b.deps.ai.judge, adapter: b.deps.ai.judge.adapter, runStudy: async () => { throw new IntegrationError({ vendor: "brox", kind: "unavailable", message: "down", plain: "The audience test is not available.", retryable: false }); } } };
    const runner = new Runner();
    const out = await runner.run(campaignJob(runner, b.deps, { workspaceId: me.workspaceId, campaignId }));
    expect(out.ready).toBe(1);
    expect((await stateOf(campaignId)).progress.some((p) => p.label.includes("ranked without it"))).toBe(true);
  }, 120_000);
});
