import { PLATFORMS } from "@marketone/core";
import { describe, expect, it, vi } from "vitest";
import {
  addDays, buttonWord, createConnector, createConnectors, dateIn, dayFromUtcMidnight, definitions, demoExternalId, fillRefs, MissingRefError, NotEnabledError, readField, ref, refsIn, rowsFor, siteDomain, slug, startOfDay, taggedLink, Throttle, uuid, windows, zoned,
} from "../src/index.ts";
import { ad, backend, connection, launch, mapRow, NOW, publish, request, silent, simRow } from "./fixtures.ts";

const READY = PLATFORMS.filter((p) => definitions[p]);

describe("source fields", () => {
  const fields = { spend: "24.87", metrics: { spend: "1" }, actions: [{ action_type: "link_click", value: "9" }, { action_type: "offsite_conversion.fb_pixel_purchase", value: "3" }], results: [{ values: [{ value: "5" }] }], plays: "10", average: "3.5", rank: "ABOVE_AVERAGE", gap: "-" };
  it.each([
    ["spend", 24.87], ["metrics.spend", 1], ["actions[action_type=offsite_conversion.fb_pixel_purchase].value", 3], ["results[0].values[0].value", 5], ["missing | spend", 24.87], ["plays + missing", 10], ["plays + spend", 34.87],
    ["plays * average", 35], ["plays * missing", null], ["rank", "ABOVE_AVERAGE"], ["missing", null], ["gap", null], ["actions[action_type=purchase].value", null],
  ])("%s", (source, expected) => expect(readField(source, fields)).toBe(expected));
  it("reads a missing list entry as zero only where the platform leaves zeros out", () => {
    expect(readField("actions[action_type=purchase].value", fields, ["actions"])).toBe(0);
    expect(readField("actions[action_type=purchase].value", {}, ["actions"])).toBe(0);
  });
  it("refuses a field it cannot read", () => expect(() => readField("actions[purchase].value", fields)).toThrow(/Cannot read/));
});

describe("metric_map rows", () => {
  const raw = { platform: "meta" as const, apiVersion: "v27.0" };
  it("lets a goal's own row win and ignores other goals, platforms and versions", () => {
    const rows = [mapRow("meta", "v27.0", "reach", "results"), mapRow("meta", "v27.0", "sales_field", "results", { goal: "sales" }), mapRow("meta", "v27.0", "lead_field", "results", { goal: "leads" }), mapRow("tiktok", "v1.3", "x", "results"), mapRow("meta", "v26.0", "old", "results", { goal: "sales" })];
    expect(rowsFor(rows, raw, "sales").map((r) => r.sourceField)).toEqual(["sales_field"]);
    expect(rowsFor([...rows].reverse(), raw, "sales").map((r) => r.sourceField)).toEqual(["sales_field"]);
    expect(rowsFor(rows, raw, "traffic").map((r) => r.sourceField)).toEqual(["reach"]);
  });
  it("says so when the API version has no rows", () => expect(() => rowsFor([mapRow("meta", "v26.0", "a", "spend")], raw, "sales")).toThrow(/no rows for meta v27.0/));
});

describe("refs", () => {
  const step = { key: "ad:1", kind: "ad" as const, label: "", level: "ad" as const, groupId: "g", adId: "1", method: "POST" as const, url: `https://x.test/${ref("campaign")}/ads`, contentType: "application/json" as const, body: { a: [ref("group:g")], n: 1 }, dependsOn: [] };
  it("finds and fills them in the link and the body", () => {
    expect(refsIn(step).sort()).toEqual(["campaign", "group:g"]);
    expect(fillRefs(step, { campaign: "11", "group:g": "22" })).toEqual({ method: "POST", url: "https://x.test/11/ads", body: { a: ["22"], n: 1 } });
  });
  it("refuses to send a gap", () => expect(() => fillRefs(step, { campaign: "11" })).toThrow(MissingRefError));
});

describe("time", () => {
  it("writes an instant in the account's time zone", () => {
    expect(zoned("2026-12-14T14:00:00Z", "America/New_York")).toBe("2026-12-14T09:00:00-05:00");
    expect(zoned("2026-07-01T00:00:00Z", "Asia/Kolkata")).toBe("2026-07-01T05:30:00+05:30");
    expect(dateIn("2026-12-14T23:30:00Z", "Europe/Istanbul")).toBe("2026-12-15");
  });
  it.each(["America/Los_Angeles", "Europe/Istanbul", "Europe/London", "Asia/Tokyo", "UTC"])("finds midnight in %s and back, across clock changes", (tz) => {
    for (const day of ["2026-03-08", "2026-03-29", "2026-10-25", "2026-11-01", "2026-12-14"]) {
      const start = startOfDay(day, tz);
      expect(zoned(start, tz).slice(0, 19)).toBe(`${day}T00:00:00`);
      expect(dayFromUtcMidnight(start.toISOString())).toBe(day);
    }
  });
  it("splits a long range", () => expect(windows("2026-01-01", "2026-02-05", 30)).toEqual([{ since: "2026-01-01", until: "2026-01-30" }, { since: "2026-01-31", until: "2026-02-05" }]));
});

describe("links and buttons", () => {
  it("tags every link and keeps what was there", async () => {
    const url = new URL(taggedLink(await launch("tiktok", "traffic", { name: "Été: offre n°1" }), ad("ad-1")));
    expect(Object.fromEntries(url.searchParams)).toEqual({ ref: "home", utm_source: "tiktok", utm_medium: "paid", utm_campaign: "ete-offre-n-1", utm_content: "ad-1" });
  });
  it("keeps letters from other alphabets in the campaign tag", () => expect(slug("Kış indirimi 冬")).toBe("kıs-indirimi-冬"));
  it("finds the site behind a link", () => expect(["https://shop.a.com/x", "https://www.a.co.uk", "https://a.com.tr", "https://a.io"].map(siteDomain)).toEqual(["a.com", "a.co.uk", "a.com.tr", "a.io"]));
  it("maps a button to the platform's word", () => {
    expect(buttonWord("Shop now", ["SHOP_NOW", "LEARN_MORE"], {}, "LEARN_MORE")).toBe("SHOP_NOW");
    expect(buttonWord("Grab yours", ["SHOP_NOW", "LEARN_MORE"], {}, "LEARN_MORE")).toBe("LEARN_MORE");
  });
});

describe("rate limits", () => {
  it("spreads calls over the platform's window, even when they start together", async () => {
    let now = 0;
    const waits: number[] = [];
    const t = new Throttle(async (ms) => { waits.push(ms); }, () => now);
    await Promise.all(Array.from({ length: 5 }, () => t.take("a", { calls: 2, perMs: 1000 })));
    expect(waits).toEqual([1000, 1000, 2000]);
    now = 5000;
    await t.take("a", { calls: 2, perMs: 1000 });
    expect(waits).toHaveLength(3);
  });
});

describe("rules", () => {
  it("checks a launch with the rules engine and names the ad", async () => {
    const spec = await launch("tiktok", "sales");
    const rule = { level: "ad" as const, goal: null, severity: "block" as const, message: "Shorten the text to {limit} characters.", question: null, effectiveFrom: null, verified: true };
    const c = createConnector("tiktok", "live");
    expect(c.validate(spec, [{ ...rule, ruleKey: "body_length", kind: "max_length", field: "copy.body", params: { max: 20 }, fix: "shorten" }]).map((i) => [i.adId, i.limit])).toEqual([["ad-1", 20], ["ad-2", 20]]);
    const noPixel = { ...spec, connection: { ...spec.connection, pixelId: null } };
    expect(c.validate(noPixel, [{ ...rule, ruleKey: "pixel", level: "connection", goal: "sales", kind: "required", field: "connection.pixelId", params: {}, fix: "ask" }])).toMatchObject([{ platform: "tiktok", ruleKey: "pixel", groupId: null }]);
    expect(c.validate(spec, [{ ...rule, ruleKey: "budget", level: "group", kind: "min_value", field: "group.dailyBudget", params: { min: 20, currency: "USD" }, fix: "raise_budget" }])).toEqual([]);
  });
});

describe.each(READY)("%s in both modes", (platform) => {
  it("signs in with a sample account in the platform's own format, the same way every time", async () => {
    const c = createConnector(platform, "demo", { backend: backend(), ...silent });
    const input = { workspaceName: "Harbor", brandName: "Harbor Candles", currency: "EUR", timezone: "Europe/Paris", seed: 3 };
    const draft = await c.connect(input);
    expect(draft).toMatchObject({ platform, mode: "demo", currency: "EUR", timezone: "Europe/Paris" });
    expect(draft.token).toMatch(/^demo_/);
    expect((await c.connect(input)).accountId).toBe(draft.accountId);
    expect((await c.connect({ ...input, seed: 4 })).accountId).not.toBe(draft.accountId);
    expect(await c.listAccounts(await connection(platform))).toHaveLength(1);
    await expect(c.connect({ code: "x", redirectUri: "https://a.test" })).rejects.toThrow(/demo data/);
  });

  it("publishes in order, paused, and gives the same IDs on a retry", async () => {
    const c = createConnector(platform, "demo", { backend: backend(), ...silent });
    const spec = await launch(platform, "sales");
    const first = await publish(c, spec);
    expect([...first.results.values()].every((r) => r.ok)).toBe(true);
    expect((await publish(createConnector(platform, "demo", { backend: backend(), ...silent }), spec)).refs).toEqual(first.refs);
    expect(new Set(Object.values(first.refs)).size).toBe(first.steps.length);
    const { refs, results } = first;
    expect(results.get("group:g-1")?.parentExternalId).toBe(refs.campaign);
    expect(results.get("ad:ad-1")).toMatchObject({ parentExternalId: refs["group:g-1"], plainStatus: "created" });
    for (const r of results.values()) expect(JSON.stringify(r.request)).not.toContain("{{ref:");

    const on = await c.activate(spec, [{ level: "ad", externalId: refs["ad:ad-1"]! }, { level: "campaign", externalId: refs.campaign! }, { level: "group", externalId: refs["group:g-1"]! }]);
    expect(on.map((r) => [r.externalId, r.parentExternalId, r.plainStatus, r.ok])).toEqual([[refs.campaign, null, "submitted", true], [refs["group:g-1"], refs.campaign, "submitted", true], [refs["ad:ad-1"], refs["group:g-1"], "submitted", true]]);
  });

  it("builds the same bodies live, and refuses to send them", async () => {
    const live = createConnector(platform, "live");
    const spec = await launch(platform, "traffic");
    const demo = createConnector(platform, "demo", { backend: backend() });
    expect(live.buildRequests(spec)).toEqual(demo.buildRequests(spec));
    const c = { ...spec.connection, mode: "live" as const };
    const entity = { level: "ad" as const, externalId: "1", parentExternalId: null };
    const calls = [
      live.connect({ code: "x", redirectUri: "https://a.test" }), live.refreshToken(c), live.listAccounts(c), live.create(live.buildRequests(spec)[0]!, {}, spec), live.activate(spec, [entity]), live.pause(c, entity), live.resume(c, entity),
      live.update(c, entity, { name: "a" }), live.syncStatus(c, [entity]), live.report(c, request()),
    ];
    for (const call of calls) await expect(call).rejects.toThrow(NotEnabledError);
    expect(() => live.buildRequests({ ...spec, connection: c })).toThrow(/no ID for|Look up/);
  });

  it("explains a step that came too early and a refusal, in the platform's shape", async () => {
    const c = createConnector(platform, "demo", { backend: backend(), ...silent });
    const spec = await launch(platform, "traffic");
    const group = c.buildRequests(spec).find((s) => s.kind === "group")!;
    expect(await c.create(group, {}, spec)).toMatchObject({ ok: false, error: { code: "missing_step", retryable: true } });
    const code = platform === "meta" ? "368" : "40105";
    const failing = createConnector(platform, "demo", { backend: backend(), ...silent, simulateError: () => ({ code, field: "account", message: "No" }) });
    const refused = await failing.create(group, { campaign: "1" }, spec);
    expect(refused).toMatchObject({ ok: false, externalId: null, plainStatus: "error", error: { code } });
    expect(refused.error?.raw).toEqual(refused.response);
  });

  it("passes phases through the platform's status words and back", async () => {
    const phases = ["paused", "submitted", "in_review", "learning", "live", "rejected", "ended"] as const;
    const rows = phases.map((phase, i) => ({ externalId: demoExternalId(platform, "ad", `s${i}`), level: "ad" as const, phase, reason: phase === "rejected" ? "The text makes a health claim." : null }));
    const c = createConnector(platform, "demo", { backend: backend({ status: async (_w, _p, ids) => rows.filter((r) => ids.includes(r.externalId)) }), ...silent });
    const statuses = await c.syncStatus(await connection(platform), rows.map(({ externalId, level }) => ({ externalId, level })));
    const plain = statuses.map((s) => s.plainStatus);
    expect(plain.filter((_, i) => i !== 3)).toEqual(["paused", "submitted", "in_review", "live", "rejected", "ended"]);
    expect(["learning", "live"]).toContain(plain[3]);
    expect(statuses.map((s) => s.reviewReason)).toEqual([null, null, null, null, null, "The text makes a health claim.", null]);
  });

  it("keeps no state: an object nobody knows has no status", async () => {
    const c = createConnector(platform, "demo", { backend: backend(), ...silent });
    expect(await c.syncStatus(await connection(platform), [{ level: "ad", externalId: "999" }])).toEqual([]);
  });

  it("marks days final only after the platform stops correcting them", async () => {
    const def = definitions[platform]!;
    const days = def.config.correctionWindowDays, today = NOW.toISOString().slice(0, 10);
    const rows = [addDays(today, -days - 1), addDays(today, -days)].map((date) => simRow({ date }));
    const c = createConnector(platform, "demo", { backend: backend({ performance: async () => rows }), ...silent });
    const raws = await c.report(await connection(platform), request({ since: rows[0]!.date, until: today }));
    const map = [mapRow(platform, def.config.apiVersion, "spend", "spend")];
    expect(raws.flatMap((r) => c.normalise(r, map, "sales").rows).map((r) => r.isFinal)).toEqual([true, false]);
    const longer = createConnector(platform, "demo", { backend: backend(), facts: { correctionWindowDays: days + 1 } });
    expect(raws.flatMap((r) => longer.normalise(r, map, "sales").rows).map((r) => r.isFinal)).toEqual([false, false]);
  });
});

it("makes a connector for every platform that has one, each in its own mode", () => {
  const all = createConnectors((p) => (p === "meta" ? "live" : "demo"), { backend: backend() });
  expect([...all.keys()]).toEqual(READY);
  expect(all.get("meta")?.mode).toBe("live");
  expect(all.get("tiktok")?.mode).toBe("demo");
  expect(() => createConnector("tiktok", "demo")).toThrow(/needs a backend/);
});

it("waits a little on each call, and not at all when told to", async () => {
  const sleep = vi.fn(async () => undefined);
  const c = createConnector("meta", "demo", { backend: backend(), sleep });
  await c.listAccounts(await connection("meta"));
  expect(sleep).toHaveBeenCalledOnce();
  expect(uuid("a")).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});
