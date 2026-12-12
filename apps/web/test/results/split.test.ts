import { randomUUID } from "node:crypto";
import { addDays, AudienceTargeting } from "@marketone/core";
import { must, ok } from "@marketone/core/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { admin, hasLocalDb, removePeople } from "../support/db.ts";
import { backend, makeCampaign, today, type Made } from "./fixture.ts";

const sent: { name: string; data: Record<string, unknown>; id?: string }[] = [];
vi.mock("@/inngest/client.ts", async (load) => ({ ...(await load<object>()), send: async (name: string, data: Record<string, unknown>, o?: { id?: string }) => { sent.push({ name, data, ...o }); } }));
vi.mock("@/server/demo-backend.ts", () => ({ createDemoBackend: () => backend }));
vi.mock("@/server/results/site.ts", () => ({ pullSiteResults: async () => 0 }));
const { pullMetrics } = await import("@/server/results/pull.ts");
const { applyAction, markFailed, undoAction } = await import("@/server/results/apply.ts");

describe.skipIf(!hasLocalDb)("giving a slice its own audience", () => {
  let c: Made;
  const words = { headline: "Open on Sundays", body: "Walk in from nine. No booking needed.", button: "Get directions" };
  const budget = async () => must(await admin.from("budget_allocations").select("group_id, daily_budget").eq("campaign_id", c.campaignId)).map((r) => [r.group_id, Number(r.daily_budget)] as const);
  beforeAll(async () => {
    c = await makeCampaign({ label: "split", platforms: ["meta"], daysLive: 6, daily: 60, goal: "traffic" });
    // A campaign that is live has been through the first check, which asks this once
    ok(await admin.from("brands").update({ answers: { specialCategories: [] } }).eq("id", c.brandId));
    for (const a of c.ads) {
      ok(await admin.from("ads").update({ format: "image", copy: { platforms: { meta: words }, overlay: { headline: "Sundays" } } }).eq("id", a.id));
      ok(await admin.from("assets").insert(["4:5", "1:1", "9:16"].map((aspect, position) => ({ id: randomUUID(), workspace_id: c.workspaceId, brand_id: c.brandId, campaign_id: c.campaignId, ad_id: a.id, kind: "image", aspect, position, status: "ready", storage_path: `${c.workspaceId}/${a.id}-${position}.jpg`, mime: "image/jpeg", width: 1080, height: [1350, 1080, 1920][position]!, params: { bytes: 400_000 } }))));
    }
    for (const kind of ["daily", "breakdown"] as const) await pullMetrics({ workspaceId: c.workspaceId, kind, since: addDays(today(), -5), until: today() });
  });
  afterAll(async () => { await removePeople(); });

  it("leaves nothing behind when a platform needs an answer first", async () => {
    ok(await admin.from("brands").update({ answers: {} }).eq("id", c.brandId));
    const id = randomUUID(), before = await budget();
    ok(await admin.from("suggested_actions").insert({ id, workspace_id: c.workspaceId, campaign_id: c.campaignId, payload: { type: "split_audience", groupId: c.groups[0]!, slice: { gender: "female" }, name: "Women" }, label: "Split" }));
    const error = await applyAction({ workspaceId: c.workspaceId, actionId: id, by: "user" }).then(() => null, (e: unknown) => e);
    expect(await markFailed({ workspaceId: c.workspaceId, actionId: id, by: "user", error })).toMatch(/needs an answer first/);
    expect(await budget()).toEqual(expect.arrayContaining(before));
    expect(must(await admin.from("audience_groups").select("id").eq("campaign_id", c.campaignId))).toHaveLength(2);
    expect(must(await admin.from("publish_runs").select("id").eq("campaign_id", c.campaignId))).toHaveLength(0);
    ok(await admin.from("brands").update({ answers: { specialCategories: [] } }).eq("id", c.brandId));
  });

  it("takes its budget from the old audience, copies the best ads, publishes them once, and can be undone", async () => {
    const id = randomUUID(), groupId = c.groups[0]!;
    ok(await admin.from("suggested_actions").insert({ id, workspace_id: c.workspaceId, campaign_id: c.campaignId, payload: { type: "split_audience", groupId, slice: { age: "25-34" }, name: "People 25 to 34" }, label: "Give them their own budget" }));
    sent.length = 0;
    expect(await applyAction({ workspaceId: c.workspaceId, actionId: id, by: "user" })).toMatchObject({ status: "applied" });
    const groups = must(await admin.from("audience_groups").select("id, name, targeting, status").eq("campaign_id", c.campaignId)), made = groups.find((g) => !c.groups.includes(g.id))!;
    expect(made).toMatchObject({ name: "People 25 to 34", status: "active" });
    expect(AudienceTargeting.parse(made.targeting)).toMatchObject({ ageMin: 25, ageMax: 34 });
    // Half of the spend went to that age, so it gets half, and the total stays the same
    expect(new Map(await budget())).toEqual(new Map([[groupId, 30], [c.groups[1]!, 60], [made.id, 30]]));
    const copies = must(await admin.from("ads").select("id, status, based_on_ad_id, assets (id, status)").eq("group_id", made.id));
    expect(copies.map((a) => a.based_on_ad_id).sort()).toEqual(c.ads.filter((a) => a.groupId === groupId).map((a) => a.id).sort());
    expect(copies.every((a) => a.status === "approved" && a.assets.length === 3)).toBe(true);
    const runs = must(await admin.from("publish_runs").select("id, ad_ids, platforms, status").eq("campaign_id", c.campaignId));
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ platforms: ["meta"], status: "publishing" });
    expect([...runs[0]!.ad_ids].sort()).toEqual(copies.map((a) => a.id).sort());
    expect(sent.filter((s) => s.name === "campaign/publish.requested")).toEqual([{ name: "campaign/publish.requested", id: `publish-${runs[0]!.id}`, data: { workspaceId: c.workspaceId, campaignId: c.campaignId, runId: runs[0]!.id } }]);

    expect(await undoAction({ workspaceId: c.workspaceId, actionId: id })).toMatchObject({ status: "applied" });
    expect(new Map(await budget())).toEqual(new Map([[groupId, 60], [c.groups[1]!, 60], [made.id, 0]]));
    expect(must(await admin.from("audience_groups").select("status").eq("id", made.id).single()).status).toBe("paused");
  });
});
