import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ok, must } from "@marketone/core/db";
import { browser } from "./support/session.ts";
import { admin, hasLocalDb, makePerson, removePeople, type Person } from "./support/db.ts";
import { makeCampaign, makeShop } from "./generation/shop.ts";

const sent = vi.hoisted(() => [] as { name: string; data: Record<string, unknown> }[]);
vi.mock("@/inngest/client.ts", async (original) => ({ ...(await original<object>()), send: async (name: string, data: Record<string, unknown>) => { sent.push({ name, data }); } }));
vi.mock("@/server/report.ts", () => ({ reportError: () => {} }));

describe.skipIf(!hasLocalDb)("pressing a paid button twice", () => {
  let me: Person, campaignId: string, adId: string;
  const actions = () => import("@/server/generation/actions.ts");
  beforeAll(async () => {
    me = await makePerson("twice");
    const shop = await makeShop(me.workspaceId);
    ({ campaignId } = await makeCampaign(shop, { platforms: { meta: ["image"] } }));
    const group = must(await admin.from("audience_groups").select("id").eq("campaign_id", campaignId).limit(1).single());
    adId = must(await admin.from("ads").insert({ workspace_id: me.workspaceId, brand_id: shop.brandId, name: "Test ad", campaign_id: campaignId, group_id: group.id, format: "image", status: "ready", copy: { overlay: { headline: "Quiet mornings" } }, error: "Finished with your own photo." } as never).select("id").single()).id;
  }, 60_000);
  beforeEach(async () => { sent.length = 0; ok(await admin.from("rate_limits").delete().like("key", `once:%${adId}%`)); ok(await admin.from("rate_limits").delete().like("key", `once:%${campaignId}%`)); await browser.signIn(me); });
  afterAll(removePeople);

  it("pays for one new version, not two", async () => {
    const { editAd, regenerateAd } = await actions();
    const answers = await Promise.all([regenerateAd({ adId }), regenerateAd({ adId }), regenerateAd({ adId })]);
    expect(answers.map((a) => a.ok).sort()).toEqual([false, false, true]);
    expect(sent.filter((s) => s.name === "ad/regenerate.requested")).toHaveLength(1);
    // Asking for something else is not a repeat
    expect(await editAd({ adId, instruction: "Make it warmer" })).toMatchObject({ ok: true });
    expect(await editAd({ adId, instruction: "Make it shorter" })).toMatchObject({ ok: true });
    expect(await editAd({ adId, instruction: "Make it shorter" })).toMatchObject({ ok: false, error: { message: expect.stringContaining("just started") } });
  });

  it("plans one campaign and reads a website once", async () => {
    const { createCampaign } = await import("@/server/plan/actions.ts"), { startScan } = await import("@/server/brand/actions.ts");
    const planned = await Promise.allSettled([createCampaign({ request: "Sell more grinders" }), createCampaign({ request: "Sell more grinders" })]);
    const refused = planned.filter((p) => p.status === "fulfilled" && !p.value.ok);
    expect(refused).toHaveLength(1);
    expect(sent.filter((s) => s.name === "campaign/plan.requested")).toHaveLength(1);
    const other = await makePerson("twice-scan");
    await admin.from("brands").delete().eq("workspace_id", other.workspaceId);
    await browser.signIn(other);
    const scans = await Promise.all([startScan({ url: "https://example.com" }), startScan({ url: "https://example.com" })]);
    expect(scans.filter((s) => s.ok)).toHaveLength(1);
    expect(must(await admin.from("brands").select("id").eq("workspace_id", other.workspaceId))).toHaveLength(1);
  });

  it("makes one set of versions and tries the pictures again once", async () => {
    const { makeVariants, retryImages } = await actions();
    const made = await Promise.all([makeVariants({ adId, count: 2, instruction: "" }), makeVariants({ adId, count: 2, instruction: "" })]);
    expect(made.filter((a) => a.ok)).toHaveLength(1);
    const pictures = await Promise.all([retryImages({ campaignId }), retryImages({ campaignId })]);
    expect(pictures.filter((a) => a.ok)).toHaveLength(1);
    expect(sent.map((s) => s.name).sort()).toEqual(["ad/regenerate.requested", "ad/variants.requested"]);
  });
});
