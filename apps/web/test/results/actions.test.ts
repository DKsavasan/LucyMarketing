import { randomUUID } from "node:crypto";
import { must, ok } from "@marketone/core/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { browser } from "../support/session.ts";
import { admin, hasLocalDb, makePerson, removePeople, type Person } from "../support/db.ts";
import { backend, makeCampaign, today, type Made } from "./fixture.ts";

const sent: { name: string; data: Record<string, unknown> }[] = [];
vi.mock("@/inngest/client.ts", async (load) => ({ ...(await load<object>()), send: async (name: string, data: Record<string, unknown>) => { sent.push({ name, data }); } }));
vi.mock("@/server/demo-backend.ts", () => ({ createDemoBackend: () => backend }));
vi.mock("@/server/results/site.ts", () => ({ pullSiteResults: async () => 0 }));
vi.mock("@/server/integrations.ts", () => ({ integrationsFor: async () => ({ llm: { stream: async () => ({ textStream: (async function* () { yield "Sixteen "; yield "leads."; })(), done: Promise.resolve() }) } }) }));
const { pullMetrics } = await import("@/server/results/pull.ts");
const { applySuggestion, dashboardChat, dismissSuggestion, refreshNumbers, saveAutopilot, undoChange } = await import("@/server/results/actions.ts");
const { GET } = await import("@/app/api/results/export/route.ts");

describe.skipIf(!hasLocalDb)("what people can do on the results screen", () => {
  let c: Made, stranger: Person;
  const suggest = async (payload: object, status = "proposed") => {
    const insightId = randomUUID(), id = randomUUID();
    ok(await admin.from("insights").insert({ id: insightId, workspace_id: c.workspaceId, campaign_id: c.campaignId, source: "demo", kind: "weak_ad", severity: "warn", what: "w", why: "y", dedupe_key: insightId }));
    ok(await admin.from("suggested_actions").insert({ id, workspace_id: c.workspaceId, campaign_id: c.campaignId, insight_id: insightId, payload: payload as never, label: "Do it", status }));
    return { id, insightId };
  };
  const statusOf = async (id: string) => must(await admin.from("suggested_actions").select("status, applied_by, applied_user").eq("id", id).single());
  beforeAll(async () => {
    c = await makeCampaign({ label: "actions", platforms: ["meta"], daysLive: 3 }); stranger = await makePerson("actions-other");
    ok(await admin.from("campaigns").update({ name: "=HYPERLINK(1)" }).eq("id", c.campaignId));
    await pullMetrics({ workspaceId: c.workspaceId, kind: "daily", since: today(), until: today() });
  });
  beforeEach(async () => { await browser.signIn(c.person); sent.length = 0; });
  afterAll(async () => { await removePeople(); });

  it("hands a tap over once, under the name of the person who tapped", async () => {
    const { id } = await suggest({ type: "pause_ad", adId: c.ads[0]!.id, platforms: null });
    const taps = await Promise.all([applySuggestion({ actionId: id }), applySuggestion({ actionId: id })]);
    expect(taps.filter((t) => t.ok)).toHaveLength(1);
    expect(sent).toEqual([{ name: "action/apply.requested", data: { workspaceId: c.workspaceId, actionId: id, by: "user" } }]);
    expect(await statusOf(id)).toEqual({ status: "applying", applied_by: "user", applied_user: c.person.id });
  });

  it("does not apply something that opens a page", async () => {
    const { id } = await suggest({ type: "open", href: "/plan", label: "Check the page" });
    expect(await applySuggestion({ actionId: id })).toMatchObject({ ok: false });
    expect((await statusOf(id)).status).toBe("proposed");
  });

  it("keeps strangers out, whatever id they send", async () => {
    const { id, insightId } = await suggest({ type: "pause_ad", adId: c.ads[0]!.id, platforms: null });
    await browser.signIn(stranger);
    expect(await applySuggestion({ actionId: id })).toMatchObject({ ok: false });
    expect(await undoChange({ actionId: id })).toMatchObject({ ok: false });
    expect(await dismissSuggestion({ insightId })).toMatchObject({ ok: true, data: { dismissed: false } });
    expect(await refreshNumbers({ campaignId: c.campaignId })).toMatchObject({ ok: false });
    expect(sent).toEqual([]);
    expect((await statusOf(id)).status).toBe("proposed");
  });

  it("waves a suggestion away together with its button", async () => {
    const { id, insightId } = await suggest({ type: "pause_ad", adId: c.ads[0]!.id, platforms: null });
    expect(await dismissSuggestion({ insightId })).toMatchObject({ ok: true, data: { dismissed: true } });
    expect((await statusOf(id)).status).toBe("dismissed");
    expect(await applySuggestion({ actionId: id })).toMatchObject({ ok: false });
  });

  it("only offers undo for something that was really changed", async () => {
    const { id } = await suggest({ type: "make_variants", adId: c.ads[0]!.id, count: 1, instruction: "x" }, "applied");
    expect(await undoChange({ actionId: id })).toMatchObject({ ok: false, error: { message: "There is nothing to undo here." } });
  });

  it("checks the Autopilot limits that are typed in", async () => {
    expect(await saveAutopilot({ enabled: true, maxDailyMovePerPlatform: 0, canPauseAds: true, canMoveBudget: true })).toMatchObject({ ok: false });
    expect(await saveAutopilot({ enabled: true, maxDailyMovePerPlatform: 15, canPauseAds: true, canMoveBudget: false })).toMatchObject({ ok: true });
    expect(must(await admin.from("workspaces").select("autopilot").eq("id", c.workspaceId).single()).autopilot).toEqual({ enabled: true, maxDailyMovePerPlatform: 15, canPauseAds: true, canMoveBudget: false });
  });

  it("lets a viewer ask and download but not change anything", async () => {
    ok(await admin.from("workspace_members").update({ role: "viewer" }).eq("workspace_id", c.workspaceId).eq("user_id", c.person.id));
    const { id } = await suggest({ type: "pause_ad", adId: c.ads[0]!.id, platforms: null });
    expect(await applySuggestion({ actionId: id })).toMatchObject({ ok: false });
    expect(await saveAutopilot({ enabled: false, maxDailyMovePerPlatform: 5, canPauseAds: true, canMoveBudget: true })).toMatchObject({ ok: false });
    const answer = await dashboardChat({ search: "?range=last_7", question: "How many leads?", history: [] });
    if (!answer.ok) throw new Error(answer.error.message);
    let text = "";
    for await (const part of answer.data) text += part;
    expect(text).toBe("Sixteen leads.");
    ok(await admin.from("workspace_members").update({ role: "owner" }).eq("workspace_id", c.workspaceId).eq("user_id", c.person.id));
  });

  it("downloads what is on screen as a file no spreadsheet will run", async () => {
    const response = await GET(new Request("http://localhost/api/results/export?range=last_7"));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/csv");
    expect(response.headers.get("content-disposition")).toMatch(/^attachment; filename="[\w.-]+\.csv"$/);
    const lines = (await response.text()).trim().split("\r\n");
    expect(lines[0]).toContain("Campaign");
    expect(lines[1]!.startsWith("'=HYPERLINK")).toBe(true);
    expect(lines.at(-1)!.startsWith("Total")).toBe(true);
    browser.clear();
    expect(await browser.redirectOf(() => GET(new Request("http://localhost/api/results/export")))).toBe("/signin");
  });
});
