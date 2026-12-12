import { GOALS } from "@marketone/core";
import { describe, expect, it } from "vitest";
import { createConnector, refsIn, uuid, type LaunchAd, type LaunchSpec, type SimRow } from "../src/index.ts";
import { ad, backend, connection, launch, media, publish, request, silent, simRow, videoAd } from "./fixtures.ts";
import { metricMap } from "./seeds.ts";

const ID = uuid("snap ad");
const demo = (performance: SimRow[] = [simRow({ externalId: ID })]) => createConnector("snapchat", "demo", { backend: backend({ performance: async () => performance }), ...silent });
const item = (body: unknown, plural: string) => (body as Record<string, Record<string, unknown>[]>)[plural]![0]!;
const withAd = (spec: LaunchSpec, a: LaunchAd): LaunchSpec => ({ ...spec, groups: [{ ...spec.groups[0]!, ads: [a] }] });
const withAudience = (spec: LaunchSpec, over: Partial<LaunchSpec["groups"][number]["targeting"]>): LaunchSpec => ({ ...spec, groups: spec.groups.map((g) => ({ ...g, targeting: { ...g.targeting, ...over } })) });
const targetingOf = (spec: LaunchSpec) => item(demo().buildRequests(spec).find((s) => s.kind === "group")!.body, "adsquads").targeting;

describe("campaign bodies", () => {
  it.each(GOALS)("%s", async (goal) => {
    const spec = await launch("snapchat", goal);
    expect(demo().buildRequests(spec).map(({ key, method, url, contentType, body, dependsOn }) => ({ key, call: `${method} ${url}`, contentType, body, dependsOn }))).toMatchSnapshot();
    const { results } = await publish(demo(), spec);
    expect([...results.values()].filter((r) => !r.ok)).toEqual([]);
    for (const [key, r] of results) if (!key.endsWith(":upload")) expect(r.externalId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
  it("names every step it needs", async () => {
    for (const goal of GOALS) for (const s of demo().buildRequests(await launch("snapchat", goal))) expect(refsIn(s).filter((k) => !s.dependsOn.includes(k))).toEqual([]);
  });
  it("gives the same IDs when a step is sent again", async () => {
    const spec = await launch("snapchat", "sales");
    expect((await publish(demo(), spec)).refs).toEqual((await publish(demo(), spec)).refs);
  });
  it("sends a big video in parts and uses the file's own ID for the creative", async () => {
    const spec = withAd(await launch("snapchat", "traffic"), videoAd("ad-1", { media: [media("video", "9:16", { bytes: 70 * 1024 * 1024 })] }));
    const { steps, refs, results } = await publish(demo(), spec);
    expect(steps.filter((s) => s.kind === "media").map((s) => s.key.split("asset-video-9x16")[1])).toEqual(["", ":init", ":part-1", ":part-2", ":part-3", ":upload"]);
    expect(item(results.get("creative:ad-1")?.request.body, "creatives").top_snap_media_id).toBe(refs["media:asset-video-9x16"]);
    expect(steps.find((s) => s.key.endsWith("part-3"))?.body).toMatchObject({ file: { bytes: [67108864, 73400319] }, part_number: 3 });
  });
});

describe("audience", () => {
  it("leaves the top age out when there is no upper limit, and never asks for a lowest age above 35", async () => {
    expect(targetingOf(withAudience(await launch("snapchat", "traffic"), { ageMin: 45, ageMax: 65, genders: ["all"] }))).toMatchObject({ demographics: [{ min_age: "35", operation: "INCLUDE" }] });
  });
  it("names the languages as soon as there are several countries, and writes the UK its way", async () => {
    const t = targetingOf(withAudience(await launch("snapchat", "traffic"), { countries: ["GB", "DE", "AT"] }));
    expect(t).toMatchObject({ geos: [{ country_code: "uk" }, { country_code: "de" }, { country_code: "at" }], demographics: [{ languages: ["en", "de"] }] });
  });
  it("marks homes, jobs and credit, and stops widening the audience", async () => {
    const spec = await launch("snapchat", "leads", { specialCategories: ["housing"], specialCategoryLimits: { snapchat: { age_min: 18, age_max: 65, genders: "all", auto_expansion: false } } });
    expect(item(demo().buildRequests(spec)[0]!.body, "campaigns")).toMatchObject({ regulations: { restricted_delivery_signals: true } });
    expect(targetingOf(spec)).toMatchObject({ auto_expansion_options: { interest_expansion_option: { enabled: false } }, demographics: [{ min_age: "18", operation: "INCLUDE" }] });
    expect(targetingOf(spec)).not.toHaveProperty("demographics.0.gender");
  });
  it("marks alcohol and gambling on the audience", async () => expect(targetingOf(await launch("snapchat", "traffic", { specialCategories: ["alcohol"] }))).toMatchObject({ regulated_content: true }));
});

describe("refusals", () => {
  const refuse = async (over: Partial<LaunchAd["copy"]["platforms"]["snapchat"] & object>, link?: string) => {
    const a = ad("ad-1", { copy: { platforms: { snapchat: { headline: "Soy candles", body: "", button: "Shop now", ...over } }, overlay: { headline: "x" } }, ...(link ? { link } : {}) });
    const spec = withAd(await launch("snapchat", "traffic"), a), c = demo();
    const step = c.buildRequests(spec).find((s) => s.key === "creative:ad-1")!;
    return c.create(step, Object.fromEntries(refsIn(step).map((k) => [k, "1"])), spec);
  };
  it("refuses a headline over 34 characters beside the creative", async () => {
    expect(await refuse({ headline: "a".repeat(35) })).toMatchObject({
      ok: false, externalId: null, response: { request_status: "ERROR", creatives: [{ sub_request_status: "ERROR", sub_request_error_reason: expect.stringContaining("headline") }] }, error: { code: "refused", userAction: "fix_ad", retryable: false },
    });
    expect(await refuse({ headline: `A${"a".repeat(33)}` })).toMatchObject({ ok: true });
  });
  it("refuses capital letters only, a long brand name and links without https", async () => {
    expect(await refuse({ headline: "BUY NOW" })).toMatchObject({ ok: false });
    expect(await refuse({ brandName: "b".repeat(33) })).toMatchObject({ ok: false });
    expect(await refuse({}, "http://example.com")).toMatchObject({ ok: false });
  });
  it("reads a refusal of the whole call from the top", async () => {
    const spec = await launch("snapchat", "sales");
    const c = createConnector("snapchat", "demo", { backend: backend(), ...silent, simulateError: () => ({ code: "E3002", field: "", message: "Unauthorized" }) });
    expect(await c.create(c.buildRequests(spec)[0]!, {}, spec)).toMatchObject({ ok: false, response: { request_status: "ERROR", error_code: "E3002" }, error: { code: "E3002", userAction: "reconnect" } });
  });
  it("refuses a budget under 5", async () => {
    const spec = await launch("snapchat", "traffic"), c = demo(), low = { ...spec, groups: [{ ...spec.groups[0]!, dailyBudget: 4.5 }] };
    expect(await c.create(c.buildRequests(low)[1]!, { campaign: "1" }, low)).toMatchObject({ ok: false, error: { raw: { adsquads: [{ sub_request_error_reason: expect.stringContaining("daily_budget_micro") }] } } });
  });
});

describe("switching on and changing", () => {
  it("edits one field through the parent", async () => {
    const c = demo(), spec = await launch("snapchat", "sales");
    const { refs } = await publish(c, spec);
    const on = await c.activate(spec, [{ level: "ad", externalId: refs["ad:ad-1"]! }, { level: "campaign", externalId: refs.campaign! }]);
    expect(on.map((r) => [r.request, r.platformStatus])).toEqual([
      [{ method: "PATCH", url: `https://adsapi.snapchat.com/v1/adaccounts/${spec.connection.accountId}/campaigns/${refs.campaign}`, body: [{ op: "replace", path: "/status", value: "ACTIVE" }] }, "VALID"],
      [{ method: "PATCH", url: `https://adsapi.snapchat.com/v1/adsquads/${refs["group:g-1"]}/ads/${refs["ad:ad-1"]}`, body: [{ op: "replace", path: "/status", value: "ACTIVE" }] }, "PENDING"],
    ]);
    const r = await c.update(spec.connection, { level: "group", externalId: refs["group:g-1"]!, parentExternalId: refs.campaign! }, { dailyBudget: 32.5, endsAt: "2027-02-01T10:00:00+03:00" });
    expect(r.request).toMatchObject({
      url: expect.stringContaining(`/campaigns/${refs.campaign}/adsquads/`),
      body: [{ op: "replace", path: "/daily_budget_micro", value: 32_500_000 }, { op: "replace", path: "/end_time", value: "2027-02-01T07:00:00.000Z" }],
    });
  });
  it("says so when it does not know the parent", async () => {
    await expect(demo().pause(await connection("snapchat"), { level: "ad", externalId: ID, parentExternalId: null })).rejects.toThrow(/needs the ad squad/);
  });
});

describe("status", () => {
  it("asks for campaigns and ads together and for each ad squad, and gives the reason for a refusal", async () => {
    const phases = [["c", "campaign", "live"], ["g", "group", "learning"], ["a1", "ad", "rejected"], ["a2", "ad", "in_review"], ["a3", "ad", "submitted"]] as const;
    const c = createConnector("snapchat", "demo", { backend: backend({ status: async () => phases.map(([externalId, level, phase]) => ({ externalId, level, phase, reason: phase === "rejected" ? "Shows a lit flame near a child." : null })) }), ...silent });
    const read = await c.syncStatus(await connection("snapchat"), phases.map(([externalId, level]) => ({ externalId, level })));
    expect(read.map((r) => [r.externalId, r.statusWord, r.plainStatus, r.reviewReason])).toEqual([
      ["c", "VALID", "live", null], ["a1", "REJECTED", "rejected", "Shows a lit flame near a child."], ["a2", "INVALID_PENDING_REVIEW_STATUS", "in_review", null], ["a3", "PENDING", "submitted", null], ["g", "LEARNING PHASE", "learning", null],
    ]);
  });
});

describe("reports", () => {
  const stats = (raw: { response: unknown } | undefined) => raw?.response as { timeseries_stats: { timeseries_stat: { breakdown_stats?: Record<string, unknown[]>; timeseries?: { start_time: string; end_time: string }[] } }[] };
  it("writes a day as a time series inside the account and reads it back", async () => {
    const c = demo();
    const raws = await c.report(await connection("snapchat"), request({ externalIds: [ID] }));
    expect(raws).toHaveLength(1);
    expect(raws[0]).toMatchSnapshot();
    expect(c.normalise(raws[0]!, metricMap, "sales").rows).toEqual([{
      platform: "snapchat", level: "ad", externalId: ID, date: "2026-12-18", hour: null, currency: "USD", attribution: "28d_click_1d_view", isFinal: false, source: "demo",
      metrics: {
        spend: 24.87, impressions: 3120, reach: 2650, clicks: 44, link_clicks: 44, results: 5, conversion_value: 212.5, video_starts: 3120, video_views_short: 1300, video_views_long: 700,
        video_p25: 900, video_p50: 520, video_p75: 310, video_p100: 190, watch_seconds: 9120, engagement: 17,
      },
      extras: { snapchat_swipe_up_rate: 0.014103, snapchat_avg_screen_time: 2.923, snapchat_profile_clicks: 17 },
    }]);
  });
  it("asks for ad squads one at a time and for 31 days at most", async () => {
    const raws = await demo([simRow({ externalId: "g1", level: "group", date: "2026-12-01" })]).report(await connection("snapchat"), request({ level: "group", externalIds: ["g1", "g2"], since: "2026-11-01", until: "2026-12-18" }));
    expect(raws.map((r) => new URL(r.request.url)).map((u) => [u.pathname, u.searchParams.get("start_time"), u.searchParams.get("end_time")])).toEqual([
      ["/v1/adsquads/g1/stats", "2026-11-01T00:00:00-04:00", "2026-12-02T00:00:00-05:00"], ["/v1/adsquads/g2/stats", "2026-11-01T00:00:00-04:00", "2026-12-02T00:00:00-05:00"],
      ["/v1/adsquads/g1/stats", "2026-12-02T00:00:00-05:00", "2026-12-19T00:00:00-05:00"], ["/v1/adsquads/g2/stats", "2026-12-02T00:00:00-05:00", "2026-12-19T00:00:00-05:00"],
    ]);
    expect(raws.flatMap((r) => demo().normalise(r, metricMap, "sales").rows).map((r) => [r.externalId, r.date])).toEqual([["g1", "2026-12-01"]]);
  });
  it("splits by age, gender, country and device, and gives no results for places and phones", async () => {
    const split = async (breakdown: string, values: string[]) => {
      const c = demo(values.map((breakdownValue) => simRow({ externalId: ID, breakdownValue })));
      const raws = await c.report(await connection("snapchat"), request({ externalIds: [ID], breakdown }));
      return { raw: raws[0]!, rows: c.normalise(raws[0]!, metricMap, "sales").breakdowns };
    };
    for (const [breakdown, values] of [["age", ["25-34", "65+"]], ["gender", ["female", "unknown"]], ["country", ["US", "GB"]], ["device", ["ios", "android", "desktop"]]] as const) expect((await split(breakdown, [...values])).rows.map((b) => [b.value, b.metrics.results])).toEqual(values.map((v) => [v, 5]));
    expect((await split("age", ["25-34"])).raw.request.url).toContain("report_dimension=age");
    expect((await split("region", ["California"])).rows[0]).toMatchObject({ value: "California", metrics: { impressions: 3120, spend: 24.87, results: null } });
  });
  it("keeps hours on the account's clock, also on the day the clocks change", async () => {
    const c = demo([1, 3].map((hour) => simRow({ externalId: ID, hour, date: "2027-03-14" })));
    const raws = await c.report(await connection("snapchat"), request({ externalIds: [ID], granularity: "hour", since: "2027-03-14", until: "2027-03-14" }));
    expect(stats(raws[0]).timeseries_stats[0]!.timeseries_stat.breakdown_stats!.ad![0]).toMatchObject({ timeseries: [{ start_time: "2027-03-14T01:00:00-05:00", end_time: "2027-03-14T03:00:00-04:00" }, { start_time: "2027-03-14T03:00:00-04:00" }] });
    expect(c.normalise(raws[0]!, metricMap, "sales").rows.map((r) => [r.date, r.hour, r.metrics.reach])).toEqual([["2027-03-14", 1, null], ["2027-03-14", 3, null]]);
  });
  it("gives a range as reach only", async () => {
    const [raw] = await demo().report(await connection("snapchat"), request({ externalIds: [ID], granularity: "total" }));
    expect(raw?.response).toMatchObject({ total_stats: [{ total_stat: { breakdown_stats: { ad: [{ id: ID, granularity: "TOTAL" }] } } }] });
    expect(demo().normalise(raw!, metricMap, "sales")).toEqual({ rows: [], breakdowns: [], reach: [{ externalId: ID, level: "ad", reach: 2650, impressions: 3120 }] });
  });
});
