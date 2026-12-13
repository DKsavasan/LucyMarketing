import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Platform } from "@marketone/core";
import type { Json } from "@marketone/core/db";
import { admin, hasLocalDb, makePerson, removePeople } from "../support/db.ts";
import { draft, group, inputs, pick } from "../plan/fixtures.ts";
import { connect, makeCampaign, review, testBackend, type Made } from "./fixture.ts";

process.env.INTEGRATION_DOUBLES = "1";
let noEvents = false;
const sent: { name: string; data: Record<string, unknown> }[] = [];
vi.mock("@/inngest/client.ts", async (original) => ({ ...(await original<object>()), send: async (name: string, data: Record<string, unknown>) => { if (noEvents) throw new Error("No event server"); sent.push({ name, data }); } }));
const calls: string[] = [];
vi.mock("@/server/connectors.ts", async (original) => {
  const real = await original<typeof import("@/server/connectors.ts")>(), { createConnector } = await import("@marketone/connectors");
  return { ...real, connectorFor: async (_workspace: string, platform: Platform) => {
    const connector = createConnector(platform, "demo", { backend: testBackend, sleep: async () => undefined, latency: null }), pause = connector.pause.bind(connector);
    connector.pause = async (c, e) => { calls.push(`${platform}|pause|${e.level}`); return pause(c, e); };
    return connector;
  } };
});
/** What the writing model answers when a rejected text has to be changed. */
let writes = true;
vi.mock("@/server/integrations.ts", async (original) => ({
  ...(await original<object>()),
  integrationsFor: async () => ({ llm: { object: async () => ({ object: { changes: writes ? [{ path: "platforms.meta.body", value: "Thrown by hand. Safe in the dishwasher." }] : [], visualNote: null, scriptNote: null, newClaims: [], preference: null, reply: "Took out the comparison." } }) } }),
}));

const { answerPreflight, runPreflight } = await import("@/server/publish/preflight.ts");
const { abandonRun, applyFix, plainSteps, publishRun, startRun } = await import("@/server/publish/run.ts");
const { requestFix } = await import("@/server/publish/rejection.ts");
const { pace, settlePlatform, syncPlatform } = await import("@/server/publish/follow.ts");
const { buildPublishView } = await import("@/server/publish/load.ts");
const { endCampaign, publishAddedAd } = await import("@/server/publish/entities.ts");
const { leaveOut } = await import("@/server/publish/leave-out.ts");
const { freeStuck } = await import("@/server/publish/stuck.ts");
const { computePlan } = await import("@/server/plan/compute.ts");
const { campaignInput } = await import("@/server/results/input.ts");
const { syncWorkspace, watchedWorkspaces } = await import("@/server/publish/health.ts");
const makers = { shorten: async () => "", crop: async () => null };

describe.skipIf(!hasLocalDb)("a campaign whose ads are turned down", () => {
  let workspaceId = "";
  beforeAll(async () => { pace.everyMs = 5; workspaceId = (await makePerson("turned-down")).workspaceId; await connect(workspaceId, ["meta", "reddit"]); });
  afterAll(removePeople);
  beforeEach(() => { sent.length = 0; calls.length = 0; noEvents = false; writes = true; review.looks.clear(); review.reject = { platform: "meta", adId: "every" }; });

  const ref = (m: Made, runId: string) => ({ workspaceId, campaignId: m.campaignId, runId });
  const view = (m: Made) => buildPublishView({ campaignId: m.campaignId, workspaceId, role: "editor", admin: false });
  const campaignOf = async (m: Made) => (await admin.from("campaigns").select("status, error, launched_at, ended_at").eq("id", m.campaignId).single()).data!;
  const titles = async (m: Made) => (await admin.from("notifications").select("kind, title, body").eq("workspace_id", workspaceId).like("href", `%${m.campaignId}%`)).data!;
  /** One audience, one picture, no ad in reserve, sent and turned down on Meta. */
  const launch = async (platforms: Platform[] = ["meta"], o: { totalBudget?: number; plan?: object; cards?: object[] } = {}): Promise<{ m: Made; runId: string; adId: string }> => {
    const m = await makeCampaign(workspaceId, { platforms, single: true, totalBudget: o.totalBudget });
    if (o.plan) await admin.from("campaigns").update({ plan: o.plan as Json }).eq("id", m.campaignId);
    if (o.cards) { const ad = (await admin.from("ads").select("copy").eq("id", m.ads[0]!.id).single()).data!; await admin.from("ads").update({ copy: { ...(ad.copy as object), frames: o.cards } as Json }).eq("id", m.ads[0]!.id); }
    await runPreflight({ workspaceId, campaignId: m.campaignId, userId: null, makers });
    const { runId } = await startRun({ workspaceId, campaignId: m.campaignId, userId: null, makers });
    await publishRun(plainSteps, ref(m, runId));
    return { m, runId, adId: m.ads[0]!.id };
  };
  /** A new version of an ad, the way an edit by hand leaves it. */
  const version = async (m: Made, adId: string): Promise<string> => {
    const { id: _, created_at: _c, updated_at: _u, ...ad } = (await admin.from("ads").select("*").eq("id", adId).single()).data!;
    const next = (await admin.from("ads").insert({ ...ad, name: "By hand", based_on_ad_id: adId, version: 5, status: "ready", copy: ad.copy as Json }).select("id").single()).data!.id;
    const files = (await admin.from("assets").select("*").eq("ad_id", adId)).data!;
    expect((await admin.from("assets").insert(files.map(({ id: _i, created_at: _a, ...f }) => ({ ...f, ad_id: next, request_id: null, cache_key: null, params: f.params ?? {} })))).error).toBeNull();
    return next;
  };

  it("offers a new text for the only ad, files and the words on its cards included, and goes live with it", async () => {
    const cards = [{ headline: "Thrown by hand", sub: null }, { headline: "Fired twice", sub: null }], { m, runId, adId } = await launch(["meta"], { cards });
    const shown = await view(m), r = shown.rejections[0]!;
    expect(shown.campaign.status).toBe("failed");
    expect(r).toMatchObject({ adId, status: "open", offer: { kind: "fixed_text", after: "Thrown by hand. Safe in the dishwasher." } });
    const id = r.offer.replacementAdId!, files = (kind: string) => async () => (await admin.from("assets").select("aspect").eq("ad_id", kind).order("aspect")).data!;
    expect((await admin.from("ads").select("status, based_on_ad_id, version").eq("id", id).single()).data).toEqual({ status: "runner_up", based_on_ad_id: adId, version: 2 });
    expect((await admin.from("ads").select("copy").eq("id", id).single()).data!.copy).toMatchObject({ frames: cards });
    expect(await files(id)()).toEqual(await files(adId)());

    review.reject = null;
    await requestFix({ workspaceId, campaignId: m.campaignId, runId, platform: "meta", adId });
    expect((await campaignOf(m)).status).toBe("publishing");
    expect(await applyFix(plainSteps, ref(m, runId), sent.at(-1)!.data as never, makers)).toMatchObject({ ok: true });
    expect(await campaignOf(m)).toMatchObject({ status: "live", error: null });
  });

  it("says that nothing runs, instead of that it is published", async () => {
    const { m } = await launch();
    expect(await campaignOf(m)).toMatchObject({ status: "failed", error: "Meta turned down every ad. Nothing is spending.", launched_at: null });
    const told = await titles(m);
    expect(told.filter((n) => n.kind === "published")).toEqual([]);
    expect(told.find((n) => n.kind === "publish_failed")).toMatchObject({ title: "Spring bowls is not running yet", body: "Meta turned down every ad. Nothing is spending. Open it to send a fixed ad." });
  });

  it("names the platform that runs and the one that does not", async () => {
    const { m } = await launch(["meta", "reddit"]);
    expect((await campaignOf(m)).status).toBe("live");
    expect((await titles(m)).find((n) => n.kind === "published")).toMatchObject({ title: "Spring bowls is published", body: "It is on Reddit. Meta turned down every ad." });
  });

  it("sends a version changed by hand to the platform that turned the first one down", async () => {
    writes = false;
    const { m, runId, adId } = await launch(), next = await version(m, adId);
    expect((await view(m)).rejections[0]).toMatchObject({ status: "open", offer: { kind: "none", text: "Change the ad and send the new version." } });
    review.reject = null;
    const added = await publishAddedAd({ workspaceId, campaignId: m.campaignId, adId: next, actor: "user", makers });
    expect(added.platforms).toEqual(["meta"]);
    expect((await campaignOf(m)).status).toBe("publishing");
    expect((await view(m)).rejections[0]).toMatchObject({ status: "replacing", replacedBy: next });
    await publishRun(plainSteps, ref(m, added.runId));
    const shown = await view(m);
    expect(shown.campaign.status).toBe("live");
    expect(shown.platforms[0]).toMatchObject({ status: "live", error: null });
    expect(shown.rejections.filter((r) => r.status !== "replaced")).toEqual([]);
    expect((await admin.from("platform_entities").select("level").eq("campaign_id", m.campaignId).in("level", ["campaign", "group"])).data).toHaveLength(2);
    expect(runId).not.toBe(added.runId);
  });

  it("waits for the person again when the changed ad is turned down too, or cannot be sent", async () => {
    const { m, adId } = await launch(), next = await version(m, adId);
    noEvents = true;
    await expect(publishAddedAd({ workspaceId, campaignId: m.campaignId, adId: next, actor: "user", makers })).rejects.toThrow("Sending it could not be started. Try again in a moment.");
    expect(await campaignOf(m)).toMatchObject({ status: "failed", error: "Meta turned down every ad. Nothing is spending." });
    expect((await view(m)).platforms[0]!.status).toBe("failed");
    expect((await view(m)).rejections[0]).toMatchObject({ status: "open" });

    noEvents = false;
    const { runId } = await publishAddedAd({ workspaceId, campaignId: m.campaignId, adId: next, actor: "user", makers });
    await publishRun(plainSteps, ref(m, runId));
    expect((await campaignOf(m)).status).toBe("failed");
    expect((await view(m)).rejections.map((r) => [r.adId, r.status])).toEqual(expect.arrayContaining([[adId, "replaced"], [next, "open"]]));
  });

  it("goes on without the platform, and only while nothing runs there", async () => {
    const { m } = await launch(["meta", "reddit"]), base = { workspaceId, campaignId: m.campaignId };
    await expect(leaveOut({ ...base, platform: "reddit" })).rejects.toThrow("Reddit can only be left out while none of its ads run.");
    expect(await leaveOut({ ...base, platform: "meta" })).toMatchObject({ leftOut: "meta", cost: { perDay: 50, perDayNow: 100 } });
    expect(await leaveOut({ ...base, platform: "meta" })).toEqual({ leftOut: "meta", cost: null });
    expect(calls).toEqual(["meta|pause|campaign"]);
    const money = (await admin.from("budget_allocations").select("platform, daily_budget").eq("campaign_id", m.campaignId).order("platform")).data!;
    expect(money.map((b) => [b.platform, Number(b.daily_budget)])).toEqual([["meta", 0], ["reddit", 50]]);
    expect((await view(m)).platforms.map((p) => [p.platform, p.status])).toEqual([["meta", "excluded"], ["reddit", "live"]]);
    const only = await launch();
    await expect(leaveOut({ workspaceId, campaignId: only.m.campaignId, platform: "meta" })).rejects.toThrow("Meta is the only platform in this campaign. Stop the campaign instead.");
  });

  it("costs less without the platform, in the plan and in Results too", async () => {
    const { plan } = computePlan(draft({ platforms: [pick("meta"), pick("reddit")], groups: [group(1)], totalBudget: 1500 }), inputs());
    const { m } = await launch(["meta", "reddit"], { totalBudget: 1500, plan }), base = { workspaceId, campaignId: m.campaignId };
    const problems = async () => (await campaignInput(workspaceId, m.campaignId))!;
    expect((await problems()).input.problems).toMatchObject([{ kind: "ad_rejected", platform: "meta" }]);
    const cost = { perDay: 50, total: 750, perDayNow: 100, totalNow: 1500 };
    expect((await view(m)).platforms.map((p) => [p.platform, p.without])).toEqual([["meta", cost], ["reddit", null]]);

    expect((await leaveOut({ ...base, platform: "meta" })).cost).toEqual(cost);
    const row = (await admin.from("campaigns").select("total_budget, plan, advanced").eq("id", m.campaignId).single()).data!, saved = row.plan as unknown as typeof plan;
    expect(Number(row.total_budget)).toBe(750);
    expect(saved.platforms.map((p) => p.platform)).toEqual(["reddit"]);
    expect(saved.totalBudget).toBe(750);
    expect(row.advanced).toMatchObject({ leftOut: { platforms: ["meta"], planned: 1500 }, budgetFrom: { spent: 0 } });
    // Results talks in the workspace's currency, which is another one here
    const { input: after, rate } = await problems();
    expect(after.problems).toEqual([]);
    expect(after.platforms.map((p) => p.platform)).toEqual(["reddit"]);
    expect(after.platforms[0]!.dailyBudget).toBeCloseTo(50 * rate);
    expect(after.campaign.totalBudget).toBeCloseTo(750 * rate);
  });

  it("gives the budget to the others when a platform is left out before publishing, and the plan says so", async () => {
    review.reject = null;
    const { plan } = computePlan(draft({ platforms: [pick("meta"), pick("snapchat")], groups: [group(1)], totalBudget: 1500 }), inputs());
    const m = await makeCampaign(workspaceId, { platforms: ["meta", "snapchat"], single: true, totalBudget: 1500 });
    await admin.from("campaigns").update({ plan: plan as unknown as Json }).eq("id", m.campaignId);
    // Snapchat has no account here, so the check asks about it
    const asked = await runPreflight({ workspaceId, campaignId: m.campaignId, userId: null, makers }), q = asked.questions.find((x) => x.platform === "snapchat")!;
    const leave = q.options.find((o) => /Leave Snapchat out/.test(o.label))!;
    await answerPreflight({ workspaceId, runId: asked.runId, questionId: q.id, value: leave.value, userId: null, makers });
    const { runId } = await startRun({ workspaceId, campaignId: m.campaignId, userId: null, makers });
    await publishRun(plainSteps, ref(m, runId));
    const row = (await admin.from("campaigns").select("status, total_budget, plan").eq("id", m.campaignId).single()).data!, saved = row.plan as unknown as typeof plan;
    expect([row.status, Number(row.total_budget), saved.totalBudget]).toEqual(["live", 1500, 1500]);
    expect(saved.platforms.map((p) => p.platform)).toEqual(["meta"]);
  });

  it("can be stopped, which switches it off and starts no closing work", async () => {
    const { m } = await launch();
    sent.length = 0;
    expect(await endCampaign({ workspaceId, campaignId: m.campaignId, actor: "user" })).toEqual({ ended: true });
    expect(await campaignOf(m)).toMatchObject({ status: "ended", error: null, launched_at: null });
    expect((await campaignOf(m)).ended_at).not.toBeNull();
    expect(calls).toEqual(["meta|pause|campaign"]);
    expect(sent).toEqual([]);
    const fresh = await makeCampaign(workspaceId, { platforms: ["meta"], single: true });
    await admin.from("campaigns").update({ status: "failed" }).eq("id", fresh.campaignId);
    await expect(endCampaign({ workspaceId, campaignId: fresh.campaignId, actor: "user" })).rejects.toThrow("This campaign has not been published, so there is nothing to stop.");
  });

  it("offers a way on when another job heard about the rejection first", async () => {
    review.reject = null;
    const m = await makeCampaign(workspaceId, { platforms: ["meta"], single: true });
    await runPreflight({ workspaceId, campaignId: m.campaignId, userId: null, makers });
    const { runId } = await startRun({ workspaceId, campaignId: m.campaignId, userId: null, makers });
    await publishRun(plainSteps, ref(m, runId));
    // Turned down later, and read by the results pull, which leaves no note on the launch
    await admin.from("platform_entities").update({ plain_status: "rejected", review_reason: "The picture suggests a before and after result." }).eq("campaign_id", m.campaignId).eq("level", "ad");
    review.reject = { platform: "meta", adId: "every" };
    await syncWorkspace(workspaceId);
    expect((await view(m)).rejections).toMatchObject([{ status: "open", reason: "The picture suggests a before and after result.", offer: { kind: "fixed_text" } }]);
  });

  it("frees a campaign that an earlier version or a lost job left at publishing", async () => {
    const { m, runId, adId } = await launch();
    // How a campaign of which every ad was turned down used to be left
    await admin.from("campaigns").update({ status: "publishing", error: null }).eq("id", m.campaignId);
    expect(await watchedWorkspaces()).toContain(workspaceId);
    await syncWorkspace(workspaceId);
    expect((await campaignOf(m)).status).toBe("failed");

    // The swap was asked for and its job went away
    await requestFix({ workspaceId, campaignId: m.campaignId, runId, platform: "meta", adId });
    expect(await freeStuck({ workspaceId })).toBe(0);
    expect(await freeStuck({ workspaceId, quietMs: -1000 })).toBeGreaterThan(0);
    expect((await view(m)).rejections[0]).toMatchObject({ status: "open", error: "The swap stopped half way. Try again." });
    expect((await campaignOf(m)).status).toBe("failed");

    // The launch itself went away before it made anything
    const lost = await makeCampaign(workspaceId, { platforms: ["meta"], single: true });
    await runPreflight({ workspaceId, campaignId: lost.campaignId, userId: null, makers });
    await startRun({ workspaceId, campaignId: lost.campaignId, userId: null, makers });
    await freeStuck({ workspaceId, quietMs: -1000 });
    expect(await campaignOf(lost)).toMatchObject({ status: "failed" });
    expect((await view(lost)).run!.status).toBe("failed");
  });

  it("leaves an ad that is still in review alone", async () => {
    const { m, runId } = await launch();
    await admin.from("platform_entities").update({ plain_status: "in_review" }).eq("campaign_id", m.campaignId).eq("level", "ad");
    await admin.from("campaign_platforms").update({ status: "in_review" }).eq("campaign_id", m.campaignId);
    await admin.from("campaigns").update({ status: "publishing" }).eq("id", m.campaignId);
    await abandonRun(ref(m, runId), "Stopped.");
    expect((await campaignOf(m)).status).toBe("publishing");
    expect((await titles(m)).some((n) => n.title === "Spring bowls is in review")).toBe(true);
    // The platform changes its mind
    review.reject = null;
    await syncPlatform(workspaceId, m.campaignId, "meta");
    await settlePlatform(workspaceId, m.campaignId, "meta");
    expect((await campaignOf(m)).status).toBe("live");
  });
});
