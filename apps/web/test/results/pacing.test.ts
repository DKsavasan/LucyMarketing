import { addDays } from "@marketone/core";
import { must, ok } from "@marketone/core/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parseResults } from "@/lib/results-params.ts";
import { admin, hasLocalDb, removePeople } from "../support/db.ts";
import { browser } from "../support/session.ts";
import { backend, makeCampaign, today, type Made } from "./fixture.ts";

vi.mock("@/inngest/client.ts", async (load) => ({ ...(await load<object>()), send: async () => undefined }));
vi.mock("@/server/demo-backend.ts", () => ({ createDemoBackend: () => backend }));
vi.mock("@/server/results/site.ts", () => ({ pullSiteResults: async () => 0 }));
const { pullMetrics } = await import("@/server/results/pull.ts");
const { refreshInsights } = await import("@/server/results/insights.ts");
const { loadResults } = await import("@/server/results/load.ts");
const { applyAction, undoAction } = await import("@/server/results/apply.ts");
const { changeTotal } = await import("@/server/publish/actions.ts");

describe.skipIf(!hasLocalDb)("spending that is behind plan, and what a person does about it", () => {
  let c: Made;
  const look = async () => loadResults({ workspace: must(await admin.from("workspaces").select("*").eq("id", c.workspaceId).single()), db: c.person.db, state: parseResults(new URLSearchParams(`range=last_14&campaign=${c.campaignId}`)), thumbnails: false });
  const refresh = async () => refreshInsights({ workspaceId: c.workspaceId, campaignId: c.campaignId });
  const advanced = async () => must(await admin.from("campaigns").select("advanced").eq("id", c.campaignId).single()).advanced as { budgetFrom?: { spent: number; by?: string } };
  const all = async () => { const v = await look(); return [...v.actions, ...v.moreActions]; };
  beforeAll(async () => {
    c = await makeCampaign({ label: "pacing", platforms: ["meta", "tiktok"], daysLive: 10, groups: 1 });
    await browser.signIn(c.person);
    for (const kind of ["status", "daily"] as const) await pullMetrics({ workspaceId: c.workspaceId, kind, since: addDays(today(), -10), until: today() });
    await refresh();
  }, 60_000);
  afterAll(removePeople);

  it("stops saying so once the daily budget was raised, and says it again after an undo", async () => {
    expect((await look()).verdict.sentence).toMatch(/Spending is behind plan\.$/);
    const card = (await all()).find((a) => a.kind === "pacing")!;
    expect(card.payload).toMatchObject({ type: "set_budget" });
    expect((await applyAction({ workspaceId: c.workspaceId, actionId: card.actionId!, by: "user" })).status).toBe("applied");
    const after = await look();
    expect(after.verdict.sentence).not.toContain("behind plan");
    // The amount in all and what was spent stay what they are
    expect(after.verdict.spend).toMatchObject({ budget: 3000 });
    expect((await advanced()).budgetFrom).toMatchObject({ by: card.actionId, spent: after.verdict.spend.spent });
    expect((await undoAction({ workspaceId: c.workspaceId, actionId: card.actionId! })).status).toBe("applied");
    expect((await advanced()).budgetFrom).toBeUndefined();
    expect((await look()).verdict.sentence).toMatch(/Spending is behind plan\.$/);
  }, 60_000);

  it("shows nothing at stake and nothing to change while the campaign is paused", async () => {
    await admin.from("insights").delete().eq("workspace_id", c.workspaceId).then(ok);
    await refresh();
    expect((await all()).some((a) => a.kind === "pacing")).toBe(true);
    ok(await admin.from("campaigns").update({ status: "paused" }).eq("id", c.campaignId));
    expect(await refresh()).toEqual({ added: 0, updated: 0, expired: 0 });
    const paused = await look();
    expect(paused).toMatchObject({ paused: true, ended: false, actions: [], moreActions: [], verdict: { sentence: expect.stringMatching(/The campaign is paused\.$/) } });
    ok(await admin.from("campaigns").update({ status: "live" }).eq("id", c.campaignId));
    expect(await look()).toMatchObject({ paused: false });
    // What was open before the pause is still there after it
    expect((await all()).some((a) => a.kind === "pacing")).toBe(true);
    ok(await admin.from("campaigns").update({ status: "ended" }).eq("id", c.campaignId));
    expect(await look()).toMatchObject({ paused: false, ended: true, actions: [], moreActions: [] });
    ok(await admin.from("campaigns").update({ status: "live" }).eq("id", c.campaignId));
  }, 60_000);

  it("starts a new plan from a new amount in all, and takes the old advice away at once", async () => {
    expect((await all()).some((a) => a.kind === "pacing")).toBe(true);
    expect(await changeTotal({ campaignId: c.campaignId, total: 6000 })).toMatchObject({ ok: true, data: { total: 6000 } });
    const now = await look();
    expect(now.verdict.spend.budget).toBe(6000);
    expect(now.verdict.sentence).not.toContain("behind plan");
    expect((await all()).some((a) => a.kind === "pacing")).toBe(false);
    // Six hours later no new numbers are in. That is not being late
    const from = (await advanced()).budgetFrom as { at: string; spent: number } & object;
    ok(await admin.from("campaigns").update({ advanced: { ...(await advanced()), budgetFrom: { ...from, at: new Date(Date.parse(from.at) - 6 * 3_600_000).toISOString() } } as never }).eq("id", c.campaignId));
    expect((await look()).verdict.sentence).not.toContain("behind plan");
    await refresh();
    expect((await all()).some((a) => a.kind === "pacing")).toBe(false);
    // Three days later it is
    ok(await admin.from("campaigns").update({ advanced: { ...(await advanced()), budgetFrom: { ...from, at: new Date(Date.parse(from.at) - 3 * 86_400_000).toISOString() } } as never }).eq("id", c.campaignId));
    expect((await look()).verdict.sentence).toMatch(/Spending is behind plan\.$/);
  }, 60_000);
});
