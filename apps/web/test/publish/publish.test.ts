import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Platform } from "@marketone/core";
import type { LaunchSpec, PlannedRequest } from "@marketone/connectors";
import { admin, hasLocalDb, makePerson, removePeople } from "../support/db.ts";
import { connect, makeCampaign, review, testBackend, type Made } from "./fixture.ts";

// The models are made up here: no test may spend money
process.env.INTEGRATION_DOUBLES = "1";
let noEvents = false;
const sent: { name: string; data: Record<string, unknown>; id?: string }[] = [];
vi.mock("@/inngest/client.ts", async (original) => ({ ...(await original<object>()), send: async (name: string, data: Record<string, unknown>, o: { id?: string } = {}) => { if (noEvents) throw new Error("No event server"); if (!o.id || !sent.some((s) => s.id === o.id)) sent.push({ name, data, id: o.id }); } }));

/** Platforms refuse a request when this says so, in their own words. */
let refuse: ((step: PlannedRequest, spec: LaunchSpec) => { code: string; field: string | null; message: string } | null) | null = null;
const calls: string[] = [];
const updates: string[] = [];
/** This platform's connector has a bug. */
let broken: Platform | null = null;
/** The app's own demo engine instead of the quick stand-in. */
let realDemo = false;
vi.mock("@/server/connectors.ts", async (original) => {
  const real = await original<typeof import("@/server/connectors.ts")>();
  const { createConnector } = await import("@marketone/connectors");
  const { createDemoBackend } = await import("@/server/demo-backend.ts");
  return {
    ...real,
    connectorFor: async (workspaceId: string, platform: Platform) => {
      const workspace = (await admin.from("workspaces").select("*").eq("id", workspaceId).single()).data!;
      const connector = createConnector(platform, real.modeFor(workspace, platform), {
        backend: realDemo ? createDemoBackend() : testBackend, sleep: async () => undefined, latency: null,
        simulateError: (step, spec) => { calls.push(`${platform}|${step.key}`); return (refuse?.(step, spec) ?? null) as never; },
      });
      const update = connector.update.bind(connector);
      connector.update = async (c, e, change) => { updates.push(`${platform}|${e.level}|${change.dailyBudget}`); return update(c, e, change); };
      return broken === platform ? { ...connector, buildRequests: () => { throw new TypeError("Cannot convert undefined or null to object"); } } : connector;
    },
  };
});

vi.mock("@/server/integrations.ts", async (original) => ({
  ...(await original<object>()),
  integrationsFor: async () => ({ llm: { object: async (i: { promptKey: string }) => { expect(i.promptKey).toBe("ad_edit"); return { object: { changes: [{ path: "platforms.meta.body", value: "Thrown by hand. Safe in the dishwasher." }, { path: "overlay.headline", value: "Not allowed" }], visualNote: null, scriptNote: null, newClaims: [], preference: null, reply: "Took out the comparison." } }; } } }),
}));

const { runPreflight, answerPreflight } = await import("@/server/publish/preflight.ts");
const { applyFix, plainSteps, publishRun, requestRetry, retryRun, startRun } = await import("@/server/publish/run.ts");
const { requestFix, rejectionsOf } = await import("@/server/publish/rejection.ts");
const { pace } = await import("@/server/publish/follow.ts");
const { buildPublishView } = await import("@/server/publish/load.ts");
const { endCampaign, publishAddedAd, setAdPaused, setCampaignPaused, setDailyBudget } = await import("@/server/publish/entities.ts");

const PLATFORMS: Platform[] = ["meta", "tiktok", "snapchat", "reddit", "x"];
const makers = { shorten: async (i: { text: string; limit: number }) => i.text.split(" ").slice(0, 4).join(" ").slice(0, i.limit), crop: async () => null };
let workspaceId = "", realFetch: typeof fetch;
const strangers: string[] = [];

describe.skipIf(!hasLocalDb)("publishing", () => {
  beforeAll(async () => {
    pace.everyMs = 20;
    workspaceId = (await makePerson("publish")).workspaceId;
    await admin.from("demo_settings").upsert({ workspace_id: workspaceId, seed: 7, show_api_requests: true });
    await connect(workspaceId, PLATFORMS);
    // Nothing on this path may reach an ad platform
    realFetch = globalThis.fetch;
    globalThis.fetch = (input, init) => { const url = new URL(input instanceof Request ? input.url : String(input)); if (!/^(127\.0\.0\.1|localhost)$/.test(url.hostname)) { strangers.push(url.href); throw new Error(`Blocked ${url.hostname}`); } return realFetch(input, init); };
  });
  afterAll(async () => { globalThis.fetch = realFetch; await removePeople(); expect(strangers).toEqual([]); });
  beforeEach(() => { realDemo = false; broken = null; pace.everyMs = 20; refuse = null; calls.length = 0; sent.length = 0; review.reject = null; review.looks.clear(); });

  const ref = (m: Made, runId: string) => ({ workspaceId, campaignId: m.campaignId, runId });
  const start = async (m: Made) => { const p = await runPreflight({ workspaceId, campaignId: m.campaignId, userId: null, makers }); expect(p.questions).toEqual([]); return (await startRun({ workspaceId, campaignId: m.campaignId, userId: null, makers })).runId; };
  const entities = async (m: Made) => (await admin.from("platform_entities").select("*").eq("campaign_id", m.campaignId)).data!;
  const view = (m: Made) => buildPublishView({ campaignId: m.campaignId, workspaceId, role: "editor", admin: false });

  it("publishes on every platform, switched off first and then on, and follows it to Live", async () => {
    const m = await makeCampaign(workspaceId, { platforms: PLATFORMS });
    const out = await publishRun(plainSteps, ref(m, await start(m)));
    expect(out.platforms.filter((p) => !p.ok)).toEqual([]);
    expect(out.status).toBe("done");
    const rows = await entities(m);
    for (const p of PLATFORMS) {
      const own = rows.filter((r) => r.platform === p);
      expect(own.filter((r) => r.level === "campaign"), p).toHaveLength(1);
      expect(own.filter((r) => r.level === "group"), p).toHaveLength(2);
      expect(own.filter((r) => r.level === "ad").length, p).toBeGreaterThanOrEqual(2);
      expect(new Set(own.map((r) => r.plain_status)), p).toEqual(new Set(["live"]));
      expect(own.every((r) => r.is_demo && Object.keys(r.platform_status as object).length > 0)).toBe(true);
    }
    const screen = await view(m);
    expect(screen.campaign.status).toBe("live");
    expect(screen.platforms.map((p) => p.status)).toEqual(PLATFORMS.map(() => "live"));
    for (const p of screen.platforms) {
      expect(p.done).toBe(p.total);
      const order = p.steps.map((s) => s.kind), firstOn = order.indexOf("activate");
      expect(order.slice(0, firstOn)).not.toContain("activate");
      expect(order.slice(firstOn).every((k) => k === "activate")).toBe(true);
      expect(p.steps.every((s) => s.request?.url && s.response)).toBe(true);
      expect(p.ads.every((a) => a.platformWord)).toBe(true);
    }
    const outbox = (await admin.from("memory_outbox").select("kind, payload").eq("workspace_id", workspaceId).eq("kind", "platform_ads")).data!;
    expect(outbox.filter((o) => (o.payload as { campaignId: string }).campaignId === m.campaignId)).toHaveLength(rows.filter((r) => r.level === "ad").length);
    const campaign = (await admin.from("campaigns").select("launched_at").eq("id", m.campaignId).single()).data!;
    expect(campaign.launched_at).not.toBeNull();
    const requests = (await admin.from("publish_steps").select("request, url").eq("campaign_id", m.campaignId)).data!;
    expect(JSON.stringify(requests)).toContain("utm_source");
    expect(JSON.stringify(requests)).not.toMatch(/token=(?!hidden)[\w.-]+/);
  });

  it("hides the requests when the workspace does not show them", async () => {
    const m = await makeCampaign(workspaceId, { platforms: ["meta"] });
    await publishRun(plainSteps, ref(m, await start(m)));
    await admin.from("demo_settings").update({ show_api_requests: false }).eq("workspace_id", workspaceId);
    const hidden = await view(m);
    await admin.from("demo_settings").update({ show_api_requests: true }).eq("workspace_id", workspaceId);
    expect(hidden.showRequests).toBe(false);
    expect(hidden.platforms.flatMap((p) => p.steps).every((s) => s.request === null && s.response === null)).toBe(true);
  });

  it("stops one platform at a refusal, finishes the others, and carries on without making anything twice", async () => {
    const m = await makeCampaign(workspaceId, { platforms: ["meta", "tiktok"] });
    const runId = await start(m);
    refuse = (step, spec) => (spec.platform === "tiktok" && step.kind === "creative" ? { code: "40002", field: "x", message: "Broken creative" } : spec.platform === "tiktok" && step.kind === "ad" ? { code: "40002", field: "x", message: "Broken ad" } : null);
    const first = await publishRun(plainSteps, ref(m, runId));
    expect(first.status).toBe("partial");
    const before = (await entities(m)).filter((e) => e.platform === "tiktok");
    expect(before.length).toBeGreaterThan(0);
    expect(before.every((e) => e.plain_status === "created")).toBe(true);
    const broken = await view(m);
    const tiktok = broken.platforms.find((p) => p.platform === "tiktok")!;
    expect([tiktok.status, tiktok.canRetry, broken.platforms.find((p) => p.platform === "meta")!.status]).toEqual(["failed", true, "live"]);
    expect(tiktok.error).toBeTruthy();
    expect(tiktok.error).not.toMatch(/40002|undefined/);

    refuse = null; calls.length = 0;
    await requestRetry({ workspaceId, campaignId: m.campaignId, platform: "tiktok", userId: null });
    await expect(requestRetry({ workspaceId, campaignId: m.campaignId, platform: "tiktok", userId: null })).rejects.toThrow(/already being worked on/);
    expect((await retryRun(plainSteps, ref(m, runId), "tiktok")).ok).toBe(true);
    const done = new Set((before.map((e) => e.external_id)));
    const after = (await entities(m)).filter((e) => e.platform === "tiktok");
    expect(after.filter((e) => done.has(e.external_id))).toHaveLength(before.length);
    expect(after.filter((e) => e.level === "campaign")).toHaveLength(1);
    expect(calls).not.toContain("tiktok|campaign");
    expect(new Set(calls).size).toBe(calls.length);
    expect((await view(m)).run?.status).toBe("done");
  });

  it("keeps a fault on our side for one platform away from the others", async () => {
    const m = await makeCampaign(workspaceId, { platforms: ["meta", "reddit"] });
    const runId = await start(m);
    broken = "reddit";
    expect((await publishRun(plainSteps, ref(m, runId))).status).toBe("partial");
    const shown = await view(m);
    expect(shown.platforms.map((p) => [p.platform, p.status])).toEqual([["meta", "live"], ["reddit", "failed"]]);
    expect(shown.platforms[1]!.error).not.toMatch(/undefined|TypeError/);
    broken = null;
    await requestRetry({ workspaceId, campaignId: m.campaignId, platform: "reddit", userId: null });
    expect((await retryRun(plainSteps, ref(m, runId), "reddit")).ok).toBe(true);
    const own = (await entities(m)).filter((e) => e.platform === "reddit");
    expect(new Set(own.map((e) => e.plain_status))).toEqual(new Set(["live"]));
  });

  it("raises the campaign's own limit with the budget where a platform has one", async () => {
    const m = await makeCampaign(workspaceId, { platforms: ["x", "meta"] });
    await publishRun(plainSteps, ref(m, await start(m)));
    updates.length = 0;
    await setDailyBudget({ workspaceId, campaignId: m.campaignId, platform: "x", groupId: m.groups[0]!, dailyBudget: 90, actor: "user" });
    expect(updates).toEqual(["x|campaign|140", "x|group|90"]);
    updates.length = 0;
    await setDailyBudget({ workspaceId, campaignId: m.campaignId, platform: "x", groupId: m.groups[0]!, dailyBudget: 40, actor: "user" });
    expect(updates).toEqual(["x|group|40", "x|campaign|90"]);
    updates.length = 0;
    await setDailyBudget({ workspaceId, campaignId: m.campaignId, platform: "meta", groupId: m.groups[0]!, dailyBudget: 90, actor: "user" });
    expect(updates).toEqual(["meta|group|90"]);
  });

  it("makes an ad again when it was edited after a failed launch", async () => {
    const m = await makeCampaign(workspaceId, { platforms: ["meta"] });
    const runId = await start(m);
    refuse = (step) => (step.kind === "ad" ? { code: "100", field: "x", message: "No" } : null);
    await publishRun(plainSteps, ref(m, runId));
    const ad = m.ads.find((a) => a.format === "image" && a.status === "approved")!, row = (await admin.from("ads").select("copy").eq("id", ad.id).single()).data!;
    const copy = structuredClone(row.copy) as { platforms: { meta: { body: string } } };
    copy.platforms.meta.body = "A new line about the bowl.";
    await admin.from("ads").update({ copy }).eq("id", ad.id);
    const finished = async () => ((await admin.from("publish_steps").select("step_key, ad_id, kind").eq("run_id", runId).eq("kind", "creative").eq("status", "done")).data as unknown as { step_key: string; ad_id: string }[]).map((s) => s.step_key);
    const before = await finished();
    expect(before).toContain(`creative:${ad.id}`);
    refuse = null; calls.length = 0;
    expect((await view(m)).campaign.status).toBe("failed");
    await requestRetry({ workspaceId, campaignId: m.campaignId, platform: "meta", userId: null });
    await retryRun(plainSteps, ref(m, runId), "meta");
    // The edited one again, the ones that never went out for the first time, and nothing else
    const after = await finished();
    expect(calls.filter((c) => c.includes("|creative:")).sort()).toEqual([`creative:${ad.id}`, ...after.filter((k) => !before.includes(k))].map((k) => `meta|${k}`).sort());
    const sentBody = (await admin.from("publish_steps").select("request").eq("run_id", runId).eq("ad_id", ad.id).eq("kind", "creative").single()).data!;
    expect(JSON.stringify(sentBody)).toContain("A new line about the bowl.");
    expect((await view(m)).campaign.status).toBe("live");
  });

  it("makes nothing twice when the same job runs two times at once", async () => {
    const m = await makeCampaign(workspaceId, { platforms: ["meta"] });
    const run = ref(m, await start(m));
    await Promise.all([publishRun(plainSteps, run), publishRun(plainSteps, run)]);
    expect(new Set(calls).size).toBe(calls.length);
    const rows = await entities(m);
    expect(new Set(rows.map((r) => r.external_id)).size).toBe(rows.length);
    expect(new Set(rows.map((r) => r.plain_status))).toEqual(new Set(["live"]));
  });

  it("starts one launch for a double click", async () => {
    const m = await makeCampaign(workspaceId, { platforms: ["meta"] });
    await runPreflight({ workspaceId, campaignId: m.campaignId, userId: null, makers });
    const [a, b] = await Promise.all([startRun({ workspaceId, campaignId: m.campaignId, userId: null, makers }), startRun({ workspaceId, campaignId: m.campaignId, userId: null, makers })]);
    expect(a.runId).toBe(b.runId);
    expect([a, b].filter((s) => s.alreadyRunning)).toHaveLength(1);
    expect(sent.filter((s) => s.name === "campaign/publish.requested")).toHaveLength(1);
    expect((await startRun({ workspaceId, campaignId: m.campaignId, userId: null, makers })).alreadyRunning).toBe(true);
  });

  it("offers the runner-up for a rejected ad and swaps it on that platform only", async () => {
    const m = await makeCampaign(workspaceId, { platforms: ["meta", "reddit"] });
    const target = m.ads.find((a) => a.format === "image" && a.status === "approved")!;
    review.reject = { platform: "meta", adId: target.id };
    const runId = await start(m);
    await publishRun(plainSteps, ref(m, runId));
    const shown = await view(m);
    expect(shown.campaign.status).toBe("live");
    expect(shown.rejections).toHaveLength(1);
    const r = shown.rejections[0]!, spare = m.ads.find((a) => a.groupId === target.groupId && a.status === "runner_up" && a.format === "image")!;
    expect(r).toMatchObject({ adId: target.id, platform: "meta", status: "open", reason: "The picture suggests a before and after result.", offer: { kind: "runner_up", replacementAdId: spare.id } });
    const notes = (await admin.from("notifications").select("dedupe_key").eq("workspace_id", workspaceId).eq("kind", "ad_rejected").like("dedupe_key", `%${target.id}%`)).data!;
    expect(notes).toHaveLength(1);

    const ask = () => requestFix({ workspaceId, campaignId: m.campaignId, runId, platform: "meta", adId: target.id });
    await Promise.all([ask(), ask()]);
    const events = sent.filter((s) => s.name === "publish/fix.accepted");
    expect(events).toHaveLength(1);
    calls.length = 0;
    const fixed = await applyFix(plainSteps, ref(m, runId), events[0]!.data as never, makers);
    expect(fixed).toMatchObject({ ok: true });
    expect(calls.every((c) => c.startsWith("meta|") && !c.endsWith("|campaign") && !c.includes("|group:"))).toBe(true);
    const rows = await entities(m);
    expect(rows.filter((e) => e.ad_id === spare.id).map((e) => [e.platform, e.plain_status])).toEqual([["meta", "live"]]);
    expect(rejectionsOf((await admin.from("publish_runs").select("rejection").eq("id", runId).single()).data!)[0]).toMatchObject({ status: "replaced", replacedBy: spare.id });
  });

  it("goes live in under 20 seconds on the demo engine, which sends one ad back when asked to", async () => {
    const platforms = PLATFORMS;
    await admin.from("demo_settings").update({ reject_platform: "meta" }).eq("workspace_id", workspaceId);
    const m = await makeCampaign(workspaceId, { platforms });
    const runId = await start(m);
    realDemo = true; pace.everyMs = 1_200;
    const from = Date.now();
    await publishRun(plainSteps, ref(m, runId));
    const took = Date.now() - from;
    await admin.from("demo_settings").update({ reject_platform: null }).eq("workspace_id", workspaceId);
    console.info(`live after ${took} ms on ${platforms.length} platforms`);
    expect(took).toBeLessThan(20_000);
    const shown = await view(m);
    expect(shown.platforms.map((p) => p.status)).toEqual(platforms.map(() => "live"));
    expect(shown.rejections.map((r) => [r.platform, r.status])).toEqual([["meta", "open"]]);
    expect(shown.rejections[0]!.reason).toBeTruthy();
    expect(shown.rejections[0]!.offer.kind).toBe("runner_up");

    await requestFix({ workspaceId, campaignId: m.campaignId, runId, platform: "meta", adId: shown.rejections[0]!.adId });
    expect(await applyFix(plainSteps, ref(m, runId), sent.at(-1)!.data as never, makers)).toMatchObject({ ok: true });
    const swapped = (await entities(m)).filter((e) => e.ad_id === shown.rejections[0]!.offer.replacementAdId);
    expect(swapped.map((e) => e.platform)).toEqual(["meta"]);
    // Running, and either settled or still learning who to show it to
    expect(["live", "learning"]).toContain(swapped[0]!.plain_status);

    // A pause and the way back, as the demo engine sees them
    const base = { workspaceId, campaignId: m.campaignId, actor: "user" as const };
    await setCampaignPaused({ ...base, paused: true });
    expect((await view(m)).campaign.status).toBe("paused");
    await setCampaignPaused({ ...base, paused: false });
    const { syncPlatform } = await import("@/server/publish/follow.ts");
    for (const p of platforms) await syncPlatform(workspaceId, m.campaignId, p);
    expect((await view(m)).platforms.map((p) => p.status)).toEqual(platforms.map(() => "live"));
  }, 60_000);

  it("writes a corrected text when there is no runner-up", async () => {
    const m = await makeCampaign(workspaceId, { platforms: ["meta"], runnerUps: false });
    const target = m.ads.find((a) => a.format === "image")!;
    review.reject = { platform: "meta", adId: target.id };
    const runId = await start(m);
    await publishRun(plainSteps, ref(m, runId));
    const r = (await view(m)).rejections[0]!;
    expect(r.offer).toMatchObject({ kind: "fixed_text", text: "Took out the comparison.", before: "Thrown by hand, safe in the dishwasher.", after: "Thrown by hand. Safe in the dishwasher." });
    await requestFix({ workspaceId, campaignId: m.campaignId, runId, platform: "meta", adId: target.id });
    expect((await applyFix(plainSteps, ref(m, runId), sent.at(-1)!.data as never, makers)).ok).toBe(true);
    const ad = (await admin.from("ads").select("*").eq("id", r.offer.replacementAdId!).single()).data!;
    expect(ad).toMatchObject({ status: "approved", based_on_ad_id: target.id, copy: { overlay: { headline: "A bowl for every day" } } });
    expect((await entities(m)).find((e) => e.ad_id === ad.id)!.plain_status).toBe("live");
  });

  it("refuses to send anything in live mode, with a clear message", async () => {
    const person = await makePerson("publish-live");
    await admin.from("workspaces").update({ ads_mode: "live" }).eq("id", person.workspaceId);
    await connect(person.workspaceId, ["meta"], { mode: "live" });
    const m = await makeCampaign(person.workspaceId, { platforms: ["meta"] });
    const p = await runPreflight({ workspaceId: person.workspaceId, campaignId: m.campaignId, userId: null, makers });
    expect(p.platforms[0]?.mode ?? "live").toBe("live");
    const { runId } = await startRun({ workspaceId: person.workspaceId, campaignId: m.campaignId, userId: null, makers });
    const out = await publishRun(plainSteps, { workspaceId: person.workspaceId, campaignId: m.campaignId, runId });
    expect(out.status).toBe("failed");
    expect(out.platforms[0]!.error).toMatch(/not switched on yet, so nothing was sent/);
    expect(await entities(m)).toEqual([]);
    const campaign = (await admin.from("campaigns").select("status").eq("id", m.campaignId).single()).data!;
    expect(campaign.status).toBe("failed");
  });

  it("changes budgets, pauses, adds an ad and ends a running campaign", async () => {
    const m = await makeCampaign(workspaceId, { platforms: ["meta", "tiktok"] });
    await publishRun(plainSteps, ref(m, await start(m)));
    const base = { workspaceId, campaignId: m.campaignId, actor: "user" as const };
    await expect(setDailyBudget({ ...base, platform: "tiktok", groupId: m.groups[0]!, dailyBudget: 12 })).rejects.toThrow(/at least \$20/);
    const moved = await setDailyBudget({ ...base, platform: "tiktok", groupId: m.groups[0]!, dailyBudget: 70 });
    expect(moved.undo).toEqual([{ do: "budget", campaignId: m.campaignId, platform: "tiktok", groupId: m.groups[0], dailyBudget: 50 }]);
    const group = (await entities(m)).find((e) => e.platform === "tiktok" && e.level === "group" && e.group_id === m.groups[0])!;
    expect(Number(group.daily_budget)).toBe(70);
    await setDailyBudget({ ...base, platform: "meta", groupId: null, dailyBudget: 160 });
    expect((await entities(m)).filter((e) => e.platform === "meta" && e.level === "group").map((e) => Number(e.daily_budget))).toEqual([80, 80]);

    const image = m.ads.find((a) => a.format === "image" && a.status === "approved")!;
    expect(await setAdPaused({ workspaceId, adId: image.id, platforms: null, paused: true, actor: "autopilot" })).toMatchObject({ changed: ["meta"], undo: [{ do: "pause", adId: image.id, platforms: ["meta"], paused: false }] });
    expect((await setAdPaused({ workspaceId, adId: image.id, platforms: null, paused: true, actor: "user" })).changed).toEqual([]);

    const spare = m.ads.find((a) => a.status === "runner_up" && a.format === "image")!;
    const added = await publishAddedAd({ workspaceId, campaignId: m.campaignId, adId: spare.id, actor: "user", makers });
    expect(added.platforms).toEqual(["meta"]);
    expect((await publishAddedAd({ workspaceId, campaignId: m.campaignId, adId: spare.id, actor: "user", makers })).runId).toBe(added.runId);
    calls.length = 0;
    await publishRun(plainSteps, ref(m, added.runId));
    expect((await entities(m)).filter((e) => e.ad_id === spare.id).map((e) => e.plain_status)).toEqual(["live"]);
    expect(calls.some((c) => c.endsWith("|campaign") || c.includes("|group:"))).toBe(false);
    expect((await entities(m)).find((e) => e.ad_id === image.id && e.platform === "meta")!.plain_status).toBe("paused");

    const paused = await setCampaignPaused({ ...base, paused: true });
    expect(paused.changed.sort()).toEqual(["meta", "tiktok"]);
    expect((await view(m)).campaign.status).toBe("paused");
    await setCampaignPaused({ ...base, paused: false });
    expect((await view(m)).platforms.map((p) => p.status)).toEqual(["live", "live"]);
    noEvents = true;
    await expect(endCampaign(base)).rejects.toThrow(/Try again in a moment/);
    noEvents = false;
    expect((await view(m)).campaign.status).toBe("paused");
    expect((await endCampaign(base)).ended).toBe(true);
    expect((await endCampaign(base)).ended).toBe(false);
    expect(sent.filter((s) => s.name === "campaign/ended")).toHaveLength(1);
    expect((await view(m)).campaign.status).toBe("ended");
  });

  it("keeps an answer, asks nothing twice and shares a left-out platform's budget", async () => {
    const m = await makeCampaign(workspaceId, { platforms: ["meta", "tiktok"], daily: 9 });
    const p = await runPreflight({ workspaceId, campaignId: m.campaignId, userId: null, makers });
    expect(p.ready).toBe(false);
    expect(p.questions.map((q) => q.id)).toEqual(["tiktok|budget"]);
    await expect(startRun({ workspaceId, campaignId: m.campaignId, userId: null, makers })).rejects.toThrow(/question to answer/);
    const after = await answerPreflight({ workspaceId, runId: p.runId, questionId: "tiktok|budget", value: "leave_out", makers });
    expect(after.ready).toBe(true);
    expect(after.platforms.map((x) => [x.platform, x.dailyBudget])).toEqual([["meta", 36]]);
    const { runId } = await startRun({ workspaceId, campaignId: m.campaignId, userId: null, makers });
    await publishRun(plainSteps, ref(m, runId));
    expect((await view(m)).platforms.map((x) => x.status)).toEqual(["live", "excluded"]);
    const spent = (await admin.from("budget_allocations").select("platform, daily_budget").eq("campaign_id", m.campaignId)).data!;
    expect(spent.filter((b) => b.platform === "meta").reduce((s, b) => s + Number(b.daily_budget), 0)).toBe(36);
  });
});
