import { randomUUID } from "node:crypto";
import { must, ok } from "@marketone/core/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parseResults } from "@/lib/results-params.ts";
import { admin, hasLocalDb, makePerson, removePeople } from "../support/db.ts";
import { backend, makeCampaign, platformWorld, today, type Made } from "./fixture.ts";
import { addDays } from "@marketone/core";

vi.mock("@/inngest/client.ts", async (load) => ({ ...(await load<object>()), send: async () => undefined }));
vi.mock("@/server/demo-backend.ts", () => ({ createDemoBackend: () => backend }));
vi.mock("@/server/results/site.ts", () => ({ pullSiteResults: async () => 0 }));
/** The model's answer, so the check on its numbers can be tested. */
const written = vi.hoisted(() => ({ text: (id: string) => ({ id, what: "", why: "", actionLabel: "" }), calls: 0 }));
vi.mock("@/server/integrations.ts", () => ({ integrationsFor: async () => ({ llm: { object: async (o: { vars: { insights: string } }) => { written.calls++; return { object: { insights: [...o.vars.insights.matchAll(/^id: (\d+)$/gm)].map((m) => written.text(m[1]!)) } }; } } }) }));
const { pullMetrics } = await import("@/server/results/pull.ts");
const { refreshInsights } = await import("@/server/results/insights.ts");
const { loadResults } = await import("@/server/results/load.ts");
const { exportRows } = await import("@/server/results/export.ts");
const { describeView } = await import("@/server/results/describe.ts");

describe.skipIf(!hasLocalDb)("what the results screen gets", () => {
  let c: Made;
  const view = async (search: string, person = c.person, workspaceId = c.workspaceId) => loadResults({ workspace: must(await admin.from("workspaces").select("*").eq("id", workspaceId).single()), db: person.db, state: parseResults(new URLSearchParams(search)), thumbnails: false });
  const pull = async (kinds: ("daily" | "breakdown" | "hourly" | "reach" | "status")[]) => { for (const kind of kinds) await pullMetrics({ workspaceId: c.workspaceId, kind, since: addDays(today(), -9), until: today() }); };
  const insights = async () => must(await admin.from("insights").select("*, suggested_actions (*)").eq("workspace_id", c.workspaceId).order("id"));

  beforeAll(async () => {
    c = await makeCampaign({ label: "view", platforms: ["meta", "tiktok"], daysLive: 10, target: 3 });
    // The first ad is far cheaper than its neighbour, and the neighbour costs well over the target
    const good = new Set(["meta", "tiktok"].map((p) => c.entity(p as "meta", "ad", c.ads[0]!.id))), bad = new Set(["meta", "tiktok"].map((p) => c.entity(p as "meta", "ad", c.ads[1]!.id)));
    platformWorld.per = (id) => (good.has(id) ? { results: 16 } : bad.has(id) ? { results: 1, linkClicks: 30 } : {});
    platformWorld.reach = (id, days) => (id === c.entity("meta", "campaign") ? 4000 : id === c.entity("tiktok", "campaign") ? 3000 : 900) + days;
    await pull(["status", "daily", "breakdown", "hourly", "reach"]);
  });
  afterAll(async () => { await removePeople(); });

  it("finds what matters, writes it once, and keeps the app's own sentence when the model changes a number", async () => {
    written.text = (id) => ({ id, what: "This ad brought 999 leads.", why: "It is 999% cheaper.", actionLabel: "Make more" });
    const first = await refreshInsights({ workspaceId: c.workspaceId, campaignId: c.campaignId });
    expect(first.added).toBeGreaterThan(0);
    const rows = await insights();
    expect(rows.map((r) => r.kind)).toEqual(expect.arrayContaining(["winner_found", "weak_ad"]));
    expect(rows.some((r) => r.what.includes("999") || r.why.includes("999"))).toBe(false);
    for (const r of rows.filter((x) => x.kind === "weak_ad")) expect(r.suggested_actions[0]).toMatchObject({ status: "proposed", payload: { type: "pause_ad", adId: c.ads[1]!.id } });
    const calls = written.calls, again = await refreshInsights({ workspaceId: c.workspaceId, campaignId: c.campaignId });
    expect(again).toMatchObject({ added: 0, updated: 0, expired: 0 });
    expect(written.calls).toBe(calls);
    expect(await insights()).toHaveLength(rows.length);
  });

  it("offers a suggestion that failed again only when the advice has become a different one", async () => {
    const weak = (await insights()).find((r) => r.kind === "weak_ad" && r.status === "open")!, action = weak.suggested_actions[0]!;
    const fail = async (payload: object) => ok(await admin.from("suggested_actions").update({ status: "failed", error: "That was refused.", payload: payload as never }).eq("id", action.id));
    const now = async () => must(await admin.from("suggested_actions").select("status, error, payload, label").eq("id", action.id).single());
    await fail(action.payload as object);
    await refreshInsights({ workspaceId: c.workspaceId, campaignId: c.campaignId });
    expect(await now()).toMatchObject({ status: "failed", error: "That was refused." });
    await fail({ type: "pause_ad", adId: c.ads[0]!.id, platforms: null });
    await refreshInsights({ workspaceId: c.workspaceId, campaignId: c.campaignId });
    expect(await now()).toEqual({ status: "proposed", error: null, payload: action.payload, label: action.label });
  });

  it("adds up to the same totals at every zoom", async () => {
    const all = await view("range=last_14"), one = await view("range=last_14&platform=meta"), campaign = await view(`range=last_14&campaign=${c.campaignId}`);
    expect(all.empty).toBeNull();
    const spend = 12.5 * 4 * 2 * 10;
    expect(all.totals.spend).toBeCloseTo(spend);
    expect(one.totals.spend).toBeCloseTo(spend / 2);
    expect(campaign.totals.spend).toBeCloseTo(spend);
    for (const v of [all, one, campaign]) {
      expect(v.platforms.reduce((s, p) => s + Number(p.numbers.spend), 0)).toBeCloseTo(Number(v.totals.spend));
      expect(v.trend.points.reduce((s, p) => s + Number(p.numbers.spend ?? 0), 0)).toBeCloseTo(Number(v.totals.spend));
      expect(v.table.rows.reduce((s, r) => s + Number(r.numbers.spend), 0)).toBeCloseTo(Number(v.totals.spend));
      expect(v.totals.cost_per_result).toBeCloseTo(Number(v.totals.spend) / Number(v.totals.results));
    }
    const groups = await Promise.all(c.groups.map((g) => view(`range=last_14&campaign=${c.campaignId}&group=${g}`)));
    expect(groups.reduce((s, v) => s + Number(v.totals.spend), 0)).toBeCloseTo(spend);
    const ad = await view(`range=last_14&campaign=${c.campaignId}&group=${c.groups[0]}&ad=${c.ads[0]!.id}`);
    expect(ad.totals.results).toBe(16 * 2 * 10);
    expect(ad.ad).toMatchObject({ judge: { score: 60 }, real: { rank: 1, of: 2 } });
    expect(ad.ad!.statuses.map((s) => s.platform)).toEqual(["meta", "tiktok"]);
    expect(describeView(ad)).toContain("Rank in the simulated results 1 of 2");
  });

  it("never adds people reached across platforms, ads or days", async () => {
    const all = await view("range=last_7"), one = await view(`range=last_7&platform=meta&campaign=${c.campaignId}`);
    expect(one.totals.reach).toBe(4007);
    expect(all.totals.reach ?? null).toBeNull();
    expect(all.platforms.map((p) => p.numbers.reach)).toEqual([4007, 3007]);
    const custom = await view(`range=custom&from=${addDays(today(), -4)}&to=${today()}&platform=meta&campaign=${c.campaignId}`);
    expect(custom.totals.reach ?? null).toBeNull();
  });

  it("shows up to three actions, the most money first, and a word on each ad with the reason", async () => {
    const v = await view(`range=last_14&campaign=${c.campaignId}&table=ads`);
    expect(v.actions.length).toBeGreaterThan(0);
    expect(v.actions.length).toBeLessThanOrEqual(3);
    const money = v.actions.filter((a) => a.severity !== "urgent").map((a) => a.moneyAtStake ?? 0);
    expect(money).toEqual([...money].sort((a, b) => b - a));
    const labels = Object.fromEntries(v.table.rows.map((r) => [r.id, r.label?.label]));
    expect(labels[c.ads[0]!.id]).toMatch(/winner/i);
    expect(v.table.rows.find((r) => r.id === c.ads[0]!.id)!.label!.why).toMatch(/\d/);
  });

  it("marks the days that can still change and says how fresh each platform is", async () => {
    const v = await view("range=last_14");
    expect(v.trend.firstOpenDay).not.toBeNull();
    expect(v.trend.points.at(-1)!.isFinal).toBe(false);
    expect(v.freshness.map((f) => f.platform)).toEqual(["meta", "tiktok"]);
    for (const f of v.freshness) { expect(f.minutesAgo).toBeLessThan(10); expect(f.attribution).toBeTruthy(); expect(f.text.length).toBeGreaterThan(10); }
  });

  it("shows a slice only when one clearly differs, and every slice of one platform", async () => {
    const all = await view("range=last_14"), one = await view("range=last_14&platform=meta");
    expect(all.slices.every((s) => s.finding !== null)).toBe(true);
    expect(one.slices.map((s) => s.breakdown)).toEqual(expect.arrayContaining(["age", "gender"]));
    expect(one.extras?.length).toBeGreaterThan(0);
    expect(all.extras).toBeNull();
  });

  it("draws today by the hour", async () => {
    const v = await view(`range=today&grain=hour&campaign=${c.campaignId}`);
    expect(v.trend.grain).toBe("hour");
    // Hours that are still to come are not drawn, so this holds at any time of day
    expect(v.trend.points.filter((p) => Number(p.numbers.spend ?? 0) > 0).map((p) => p.hour)).toEqual([9, 10].filter((h) => h <= new Date().getUTCHours()));
  });

  it("exports the same rows and total that are on screen, and describes only those numbers to the chat", async () => {
    const v = await view(`range=last_14&campaign=${c.campaignId}&table=ads`), rows = [...exportRows(v)];
    expect(rows).toHaveLength(v.table.rows.length + 2);
    expect(new Set(rows.map((r) => r.length)).size).toBe(1);
    const spend = rows[0]!.findIndex((h) => String(h).toLowerCase().includes("spen"));
    expect(Number(rows.at(-1)![spend])).toBeCloseTo(Number(v.totals.spend));
    const text = describeView(v);
    expect(text).toContain("simulated");
    expect(text).toContain("Spend £1,000, Enquiries 500, Cost per enquiry £2");
    expect(text).not.toMatch(/undefined|NaN|null|\[object/);
  });

  it("ends the sentence the way the advice below it does", async () => {
    const said = async () => (await view("range=last_14&goal=leads")).verdict;
    ok(await admin.from("campaigns").update({ target_cost: 0.5 }).eq("id", c.campaignId));
    try {
      // Suggestions are open, so something can be done about it
      expect(await said()).toMatchObject({ state: "off", sentence: expect.stringMatching(/over your £0\.50 target\. Needs a change\.$/) });
      const open = must(await admin.from("insights").select("id").eq("workspace_id", c.workspaceId).eq("status", "open")).map((r) => r.id);
      ok(await admin.from("insights").update({ status: "dismissed" }).in("id", open));
      expect((await said()).sentence).toMatch(/target\. No change is safe to make yet\.$/);
      ok(await admin.from("insights").update({ status: "open" }).in("id", open));
      ok(await admin.from("campaigns").update({ status: "ended" }).eq("id", c.campaignId));
      expect(await view("range=last_14&goal=leads")).toMatchObject({ ended: true, verdict: { sentence: expect.stringMatching(/The campaign has ended\.$/) } });
    } finally { ok(await admin.from("campaigns").update({ status: "live", target_cost: 3 }).eq("id", c.campaignId)); }
  });

  it("leaves made-up examples out as soon as a campaign of their own is out, unless one is opened", async () => {
    const own = await view("range=last_14"), shop = await makeCampaign({ label: "view-example", platforms: ["meta"], daysLive: 10, target: 3, goal: "sales" });
    for (const kind of ["status", "daily"] as const) await pullMetrics({ workspaceId: shop.workspaceId, kind, since: addDays(today(), -9), until: today() });
    const see = (search: string) => view(search, shop.person, shop.workspaceId);
    ok(await admin.from("campaigns").update({ is_history: true, status: "ended" }).eq("id", shop.campaignId));
    const before = await see("range=last_14");
    expect(before).toMatchObject({ examples: true, ended: true, empty: null });
    expect(before.totals.spend).toBeGreaterThan(0);
    expect(describeView(before)).toContain("made-up examples");
    expect([...exportRows(before)][0]).toContain("Made-up example");

    // Their own campaign is for another goal and has no numbers yet
    const mine = randomUUID(), { brandId } = shop;
    ok(await admin.from("campaigns").insert({ id: mine, workspace_id: shop.workspaceId, brand_id: brandId, name: "Mine", goal: "leads", status: "live", currency: "GBP", total_budget: 100, target_cost: 5, starts_on: today(), ends_on: addDays(today(), 9), launched_at: new Date().toISOString() }));
    // A connected account that only ever held examples has nothing to say about how fresh the numbers are
    const meta = must(await admin.from("ad_connections").select("*").eq("workspace_id", shop.workspaceId).eq("platform", "meta").limit(1).single()), connection_id = randomUUID();
    ok(await admin.from("ad_connections").insert({ ...meta, id: connection_id, platform: "reddit", external_account_id: `r-${connection_id}` }));
    ok(await admin.from("campaign_platforms").insert({ campaign_id: mine, platform: "meta", workspace_id: shop.workspaceId, connection_id: meta.id, objective: "x", status: "live" }));
    const after = await see("range=last_14"), asked = await see("range=last_14&goal=sales"), opened = await see(`range=last_14&campaign=${shop.campaignId}`);
    for (const v of [after, asked]) {
      expect(v).toMatchObject({ empty: "no_numbers", examples: false, goal: { key: "leads" } });
      expect(v.totals.spend ?? 0).toBe(0);
      expect(v.table.rows.map((r) => r.id)).not.toContain(shop.campaignId);
      expect(v.freshness.map((f) => f.platform)).toEqual(["meta"]);
    }
    expect(after.filters.campaigns).toEqual(expect.arrayContaining([expect.objectContaining({ name: "Mine", isExample: false }), expect.objectContaining({ id: shop.campaignId, isExample: true })]));
    expect(opened).toMatchObject({ examples: true, empty: null });
    expect(opened.totals.spend).toBeCloseTo(before.totals.spend as number);
    // A workspace without examples is untouched
    expect((await view("range=last_14")).totals).toEqual(own.totals);
  });

  it("shows nothing of another workspace, even with its ids in the address", async () => {
    const other = await makePerson("view-other");
    const v = await view(`campaign=${c.campaignId}`, other, other.workspaceId);
    expect(v.empty).toBe("not_found");
    expect(v.table.rows).toHaveLength(0);
    // The stranger's own client cannot read these rows either, whatever the loader asks for
    expect((await view(`campaign=${c.campaignId}`, other)).totals.spend ?? 0).toBe(0);
  });

  it("stays quiet after somebody acted, comes back from a dismissal only when far more is at stake, and closes what no longer holds", async () => {
    const weak = (await insights()).find((r) => r.kind === "weak_ad" && r.status === "open")!, winner = (await insights()).find((r) => r.kind === "winner_found" && r.status === "open")!;
    ok(await admin.from("insights").update({ status: "dismissed" }).eq("id", winner.id));
    ok(await admin.from("insights").update({ status: "acted" }).eq("id", weak.id));
    ok(await admin.from("suggested_actions").update({ status: "applied", applied_at: new Date().toISOString() }).eq("insight_id", weak.id));
    expect((await refreshInsights({ workspaceId: c.workspaceId, campaignId: c.campaignId })).added).toBe(0);
    ok(await admin.from("insights").update({ status: "open" }).in("id", [weak.id, winner.id]));
    ok(await admin.from("suggested_actions").update({ status: "proposed", applied_at: null }).in("insight_id", [weak.id, winner.id]));
    platformWorld.per = () => ({});
    await pull(["daily"]);
    expect((await refreshInsights({ workspaceId: c.workspaceId, campaignId: c.campaignId })).expired).toBeGreaterThanOrEqual(2);
    const closed = (await insights()).filter((r) => r.id === weak.id || r.id === winner.id);
    expect(closed.map((r) => [r.status, r.suggested_actions[0]!.status])).toEqual([["expired", "expired"], ["expired", "expired"]]);
  });

  it("suggests moving budget to the platform that is clearly cheaper, inside the limits, and not again a moment later", async () => {
    const cheap = new Set(c.ads.map((a) => c.entity("tiktok", "ad", a.id)));
    platformWorld.per = (id) => (cheap.has(id) ? { results: 12 } : { results: 2 });
    await pull(["daily"]);
    const { reviewBudgets } = await import("@/server/results/budget.ts");
    expect(await reviewBudgets({ workspaceId: c.workspaceId })).toMatchObject({ reviewed: 1, moves: 2 });
    const open = (await insights()).filter((r) => r.status === "open" && r.dedupe_key.startsWith(`budget:${c.campaignId}:`));
    // One idea per audience, each at most 30% of the 30 a day it has on that platform
    const payloads = open.map((r) => r.suggested_actions[0]!.payload as { type: string; from: { platform: string; groupId: string }; to: { platform: string }; amountPerDay: number });
    expect(new Set(payloads.map((p) => p.from.groupId)).size).toBe(2);
    for (const p of payloads) { expect(p).toMatchObject({ type: "move_budget", from: { platform: "meta" }, to: { platform: "tiktok" } }); expect(p.amountPerDay).toBeLessThanOrEqual(9.01); }
    for (const r of open) {
      // An audience is named once, next to the numbers, and never on the button
      const named = `${r.what} ${r.why} ${r.suggested_actions[0]!.label}`.match(/Audience \d/g) ?? [];
      expect(named.length).toBe(new Set(named).size);
      expect(r.what).not.toMatch(/Audience/);
      expect(r.suggested_actions[0]!.label).toMatch(/^Move £\d+ a day (from Meta to TikTok|to the cheaper audience)$/);
    }
    expect(await reviewBudgets({ workspaceId: c.workspaceId })).toMatchObject({ reviewed: 0 });
  });

  it("says there are no numbers yet instead of showing a zero cost", async () => {
    ok(await admin.from("metrics_rollup_daily").delete().eq("workspace_id", c.workspaceId));
    const v = await view("range=last_14");
    expect(v.empty).toBe("no_numbers");
    expect(v.totals.cost_per_result ?? null).toBeNull();
  });
});
