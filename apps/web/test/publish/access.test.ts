import { browser } from "../support/session.ts";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { admin, hasLocalDb, makePerson, removePeople, type Person } from "../support/db.ts";
import { connect, makeCampaign, type Made } from "./fixture.ts";

process.env.INTEGRATION_DOUBLES = "1";
const sent: string[] = [];
vi.mock("@/inngest/client.ts", async (original) => ({ ...(await original<object>()), send: async (name: string) => { sent.push(name); } }));
const actions = await import("@/server/publish/actions.ts");
const { loadPublish } = await import("@/server/publish/load.ts");
const { checkHealth } = await import("@/server/publish/health.ts");
const { waitingLaunch } = await import("@/server/publish/waiting.ts");

/** A page that does not exist for this person, or an action that says no. */
const refused = async (run: () => Promise<unknown>): Promise<boolean> => {
  try { return (await run() as { ok?: boolean } | null)?.ok === false; } catch (e) { return /NEXT_(HTTP_ERROR_FALLBACK;404|NOT_FOUND)/.test(String((e as { digest?: string }).digest)); }
};

describe.skipIf(!hasLocalDb)("who may publish", () => {
  let owner: Person, stranger: Person, m: Made;
  beforeAll(async () => {
    [owner, stranger] = [await makePerson("publish-owner"), await makePerson("publish-stranger")];
    await connect(owner.workspaceId, ["meta"]);
    m = await makeCampaign(owner.workspaceId, { platforms: ["meta"] });
  }, 60_000);
  afterAll(removePeople);

  it("gives somebody else's campaign and ads away to nobody", async () => {
    await browser.signIn(stranger);
    const campaignId = m.campaignId, adId = m.ads[0]!.id, runId = crypto.randomUUID();
    for (const run of [
      () => loadPublish(campaignId), () => actions.preflight({ campaignId }), () => actions.startPublish({ campaignId }), () => actions.answerQuestion({ campaignId, runId, questionId: "meta|budget", value: "raise" }),
      () => actions.retryPlatform({ campaignId, platform: "meta" }), () => actions.acceptFix({ campaignId, runId, platform: "meta", adId }), () => actions.leavePlatformOut({ campaignId, platform: "meta" }), () => actions.pauseCampaign({ campaignId, paused: true }),
      () => actions.finishCampaign({ campaignId }), () => actions.pauseAd({ adId, platforms: null, paused: true }), () => actions.changeBudget({ campaignId, platform: "meta", groupId: null, dailyBudget: 900 }), () => actions.addAd({ adId }),
    ]) expect(await refused(run), run.toString()).toBe(true);
    expect(await waitingLaunch(campaignId)).toBeNull();
    expect((await admin.from("publish_runs").select("id").eq("campaign_id", campaignId)).data).toEqual([]);
    expect((await admin.from("budget_allocations").select("daily_budget").eq("campaign_id", campaignId)).data!.every((b) => Number(b.daily_budget) === 50)).toBe(true);
    expect(sent).toEqual([]);
  });

  it("lets a viewer look but not publish", async () => {
    await admin.from("workspace_members").update({ role: "viewer" }).eq("user_id", owner.id);
    await browser.signIn(owner);
    const shown = await loadPublish(m.campaignId);
    const out = await actions.startPublish({ campaignId: m.campaignId });
    await admin.from("workspace_members").update({ role: "owner" }).eq("user_id", owner.id);
    expect(shown.campaign.id).toBe(m.campaignId);
    expect(out).toMatchObject({ ok: false, error: { message: expect.stringContaining("editor access") } });
  });

  it("takes an editor through the check and one launch, whatever the number of clicks", async () => {
    await browser.signIn(owner);
    expect(await waitingLaunch(m.campaignId)).toEqual({ name: "Spring bowls", href: `/campaigns/${m.campaignId}/publish` });
    expect(await waitingLaunch("not-a-campaign")).toBeNull();
    const check = await actions.preflight({ campaignId: m.campaignId });
    expect(check).toMatchObject({ ok: true, data: { ready: true } });
    const clicks = await Promise.all([actions.startPublish({ campaignId: m.campaignId }), actions.startPublish({ campaignId: m.campaignId })]);
    expect(new Set(clicks.map((c) => (c.ok ? c.data.runId : c.error.message))).size).toBe(1);
    expect(sent).toEqual(["campaign/publish.requested"]);
    expect(await actions.changeBudget({ campaignId: m.campaignId, platform: "meta", groupId: null, dailyBudget: -5 })).toMatchObject({ ok: false, error: { field: "dailyBudget" } });
  });

  it("notices a connection that ran out and a payment method that failed, and tells once", async () => {
    const workspaceId = owner.workspaceId;
    const connection = (await admin.from("ad_connections").update({ connection_expires_at: new Date(Date.now() - 60_000).toISOString() }).eq("workspace_id", workspaceId).select("id").single()).data!;
    await admin.from("platform_entities").insert({ workspace_id: workspaceId, campaign_id: m.campaignId, platform: "meta", connection_id: connection.id, level: "campaign", external_id: "health-check-1", plain_status: "error", platform_status: { word: "PENDING_BILLING_INFO" }, is_demo: true });
    expect((await checkHealth(workspaceId)).problems.sort()).toEqual(["meta:expired", "meta:payment"]);
    await checkHealth(workspaceId);
    expect((await admin.from("ad_connections").select("status, health").eq("id", connection.id).single()).data).toMatchObject({ status: "expired", health: { payment: "failed" } });
    const notes = (await admin.from("notifications").select("kind").eq("workspace_id", workspaceId).in("kind", ["reconnect", "payment_failed"])).data!;
    expect(notes.map((n) => n.kind).sort()).toEqual(["payment_failed", "reconnect"]);
  });
});
