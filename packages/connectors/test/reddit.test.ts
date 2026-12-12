import { GOALS } from "@marketone/core";
import { describe, expect, it } from "vitest";
import { createConnector, refsIn, type LaunchAd, type LaunchSpec, type PlannedRequest, type SimRow } from "../src/index.ts";
import { ad, backend, connection, launch, media, publish, request, silent, simRow, videoAd } from "./fixtures.ts";
import { answerProblems, errorProblems, requestProblems } from "./openapi.ts";
import { metricMap } from "./seeds.ts";

const ID = "2100000000000000001";
const demo = (performance: SimRow[] = [simRow({ externalId: ID })]) => createConnector("reddit", "demo", { backend: backend({ performance: async () => performance }), ...silent });
const data = (r: { body: unknown } | undefined) => (r?.body as { data: Record<string, unknown> }).data;
const withAd = (spec: LaunchSpec, a: LaunchAd): LaunchSpec => ({ ...spec, groups: [{ ...spec.groups[0]!, ads: [a] }] });
const withAudience = (spec: LaunchSpec, over: Partial<LaunchSpec["groups"][number]["targeting"]>): LaunchSpec => ({ ...spec, groups: spec.groups.map((g) => ({ ...g, targeting: { ...g.targeting, ...over } })) });
const group = (spec: LaunchSpec) => data(demo().buildRequests(spec).find((s) => s.kind === "group"));

describe("campaign bodies", () => {
  it.each(GOALS)("%s, as Reddit's own spec wants it", async (goal) => {
    const spec = await launch("reddit", goal);
    expect(demo().buildRequests(spec).map(({ key, method, url, body, dependsOn }) => ({ key, call: `${method} ${url}`, body, dependsOn }))).toMatchSnapshot();
    const { results } = await publish(demo(), spec);
    for (const [key, r] of results) {
      expect([key, r.ok, requestProblems(r.request), answerProblems(r.request, r.response)]).toEqual([key, true, [], []]);
    }
    expect(data(results.get("group:g-1")?.request).conversion_pixel_id).toMatch(/^a2_/);
  });
  it("would notice a body the spec does not allow", () => {
    const call = { method: "POST", url: "https://ads-api.reddit.com/api/v3/ad_accounts/a2_1/campaigns" };
    expect(requestProblems({ ...call, body: { data: { name: "Winter", configured_status: "PAUSED", objective: "SELL", special_ad_categories: ["NONE"] } } })).toEqual(["body.data.special_ad_categories cannot be sent", expect.stringContaining('body.data.objective is "SELL"')].sort(() => -1));
    expect(requestProblems({ ...call, body: { data: { configured_status: "PAUSED" } } })).toEqual(expect.arrayContaining(["body.data.name is missing"]));
  });
  it("names every step it needs", async () => {
    for (const goal of GOALS) for (const s of demo().buildRequests(await launch("reddit", goal))) expect(refsIn(s).filter((k) => !s.dependsOn.includes(k))).toEqual([]);
  });
  it("collects the post from the job before it makes the ad", async () => {
    const { results, refs } = await publish(demo(), await launch("reddit", "traffic"));
    expect(refs["creative:ad-1:job"]).toMatch(/^\d{19}$/);
    expect(results.get("creative:ad-1")).toMatchObject({ externalId: expect.stringMatching(/^t3_[a-z0-9]+$/), request: { method: "GET", url: `https://ads-api.reddit.com/api/v3/structured_posts/jobs/${refs["creative:ad-1:job"]}`, body: null } });
    expect(data(results.get("ad:ad-1")?.request)).toMatchObject({ post_id: refs["creative:ad-1"], ad_group_id: refs["group:g-1"], configured_status: "PAUSED" });
  });
  it("says there is no goal event for awareness", async () => expect(group(await launch("reddit", "awareness"))).toMatchObject({ optimization_goal: null, bid_type: "CPM" }));
});

describe("posts", () => {
  const post = async (a: LaunchAd) => {
    const { results } = await publish(demo(), withAd(await launch("reddit", "traffic"), a));
    const r = results.get("creative:ad-1:job")!;
    expect(requestProblems(r.request)).toEqual([]);
    return data(r.request).creative as Record<string, unknown>;
  };
  it("uses the button words as Reddit spells them, and turns comments off", async () => {
    expect(await post(ad("ad-1"))).toMatchObject({ type: "IMAGE", destination: { type: "URL", call_to_action: "Shop Now", url: expect.stringContaining("utm_source=reddit") } });
    expect(await post(ad("ad-1", { copy: { platforms: { reddit: { headline: "Hello", body: "", button: "Get quote" } }, overlay: { headline: "x" } } }))).toMatchObject({ destination: { call_to_action: "Get a Quote" } });
  });
  it("gives a video its cover", async () => expect(await post(videoAd("ad-1"))).toMatchObject({ type: "VIDEO", thumbnail: { media: { type: "URL", url: expect.stringContaining("poster") } } }));
  it("puts the frames of a carousel in order", async () => {
    const frames = [1, 2, 3].map((n) => media("image", "1:1", { assetId: `f-${n}`, url: `https://media.example.com/f-${n}.jpg` }));
    const made = await post(ad("ad-1", { format: "carousel", media: frames }));
    expect(made).toMatchObject({ type: "CAROUSEL" });
    expect((made.carousel as { image: { media: { url: string } } }[]).map((x) => x.image.media.url.slice(-7, -4))).toEqual(["f-1", "f-2", "f-3"]);
  });
  it("writes the link into a text post", async () => {
    const made = await post(ad("ad-1", { format: "text", media: [] }));
    expect(made).toMatchObject({ type: "TEXT", text_format: "PLAIN_TEXT", body: expect.stringMatching(/Poured by hand[^]*\n\nhttps:\/\/shop\.harborcandles\.com\//) });
    expect(made).not.toHaveProperty("destination");
  });
});

describe("audience", () => {
  it("targets communities by name, with no ages", async () => {
    const t = group(withAudience(await launch("reddit", "sales"), { communities: ["r/candles", "HomeDecorating"], languages: ["en", "en-GB", "tr"], keywords: ["soy wax"], genders: ["all"], broad: true })).targeting;
    expect(t).toEqual({ geolocations: ["US"], communities: ["candles", "HomeDecorating"], interests: ["candles_v2", "home_decor_v2"], keywords: ["soy wax"], languages: ["EN"], expand_targeting: true });
  });
  it("asks for the phones the app runs on", async () => {
    expect(group(await launch("reddit", "app_installs", { appIds: { ios: null, android: "com.harbor.candles" } }))).toMatchObject({ app_id: "com.harbor.candles", targeting: { geolocations: ["US"], devices: [{ type: "MOBILE", os: "ANDROID" }] } });
  });
});

describe("refusals", () => {
  const send = async (spec: LaunchSpec, pick: (s: PlannedRequest) => boolean) => {
    const c = demo(), step = c.buildRequests(spec).find(pick)!;
    return c.create(step, Object.fromEntries(refsIn(step).map((k) => [k, "1"])), spec);
  };
  it("refuses an ad group without a pixel and names the field", async () => {
    const spec = await launch("reddit", "traffic");
    const r = await send({ ...spec, connection: { ...spec.connection, pixelId: null } }, (s) => s.kind === "group");
    expect(r).toMatchObject({ ok: false, response: { error: { code: 400, fields: [{ field: "conversion_pixel_id" }] } }, error: { code: "400", userAction: "fix_ad", retryable: false } });
    expect(errorProblems(r.response)).toEqual([]);
  });
  it("refuses a video without a cover, and a name under three characters", async () => {
    const spec = await launch("reddit", "traffic");
    expect(await send(withAd(spec, videoAd("ad-1", { media: [media("video", "9:16")] })), (s) => s.key === "creative:ad-1:job")).toMatchObject({ ok: false, error: { raw: { error: { fields: [{ field: "creative.thumbnail.media.url" }] } } } });
    expect(await send({ ...spec, name: "ab" }, (s) => s.kind === "campaign")).toMatchObject({ ok: false });
  });
  it("reads a post that could not be built as a problem with the ad", async () => {
    const spec = await launch("reddit", "traffic");
    const c = createConnector("reddit", "demo", { backend: backend(), ...silent, simulateError: (s) => (s.method === "GET" ? { code: "429", field: "", message: "Too many requests" } : null) });
    expect(await c.create(c.buildRequests(spec).find((s) => s.key === "creative:ad-1")!, { "creative:ad-1:job": "1" }, spec)).toMatchObject({ ok: false, error: { code: "429", retryable: true } });
  });
});

describe("switching on and changing", () => {
  it("changes one object at a time", async () => {
    const c = demo(), spec = await launch("reddit", "sales");
    const { refs } = await publish(c, spec);
    const on = await c.activate(spec, [{ level: "ad", externalId: refs["ad:ad-1"]! }, { level: "group", externalId: refs["group:g-1"]! }]);
    expect(on.map((r) => [r.request, r.platformStatus])).toEqual([
      [{ method: "PATCH", url: `https://ads-api.reddit.com/api/v3/ad_groups/${refs["group:g-1"]}`, body: { data: { configured_status: "ACTIVE" } } }, "ACTIVE"],
      [{ method: "PATCH", url: `https://ads-api.reddit.com/api/v3/ads/${refs["ad:ad-1"]}`, body: { data: { configured_status: "ACTIVE" } } }, "PROCESSING"],
    ]);
    const r = await c.update(spec.connection, { level: "group", externalId: refs["group:g-1"]!, parentExternalId: null }, { dailyBudget: 32.5, endsAt: "2027-02-01T10:00:00+03:00", name: "Candle people" });
    expect(r.request.body).toEqual({ data: { name: "Candle people", goal_value: 32_500_000, end_time: "2027-02-01T07:00:00Z" } });
    for (const x of [...on, r]) expect([requestProblems(x.request), answerProblems(x.request, x.response)]).toEqual([[], []]);
  });
});

describe("status", () => {
  it("gives the reason Reddit rejected an ad in words", async () => {
    const phases = [["1", "campaign", "live"], ["2", "ad", "rejected"], ["3", "ad", "in_review"], ["4", "ad", "learning"], ["5", "ad", "ended"]] as const;
    const c = createConnector("reddit", "demo", { backend: backend({ status: async () => phases.map(([externalId, level, phase]) => ({ externalId, level, phase, reason: phase === "rejected" ? "BROKEN_URL" : null })) }), ...silent });
    const read = await c.syncStatus(await connection("reddit"), phases.map(([externalId, level]) => ({ externalId, level })));
    expect(read.map((r) => [r.externalId, r.statusWord, r.plainStatus, r.reviewReason])).toEqual([["1", "ACTIVE", "live", null], ["2", "REJECTED", "rejected", "Broken url"], ["3", "PENDING_APPROVAL", "in_review", null], ["4", "ACTIVE", "live", null], ["5", "COMPLETED", "ended", null]]);
  });
});

describe("reports", () => {
  const body = (r: { request: { body: unknown } }) => data(r.request);
  it.each(GOALS)("asks for %s the way the spec allows and reads the answer back", async (goal) => {
    const c = demo();
    const [raw] = await c.report(await connection("reddit"), request({ externalIds: [ID], goal }));
    expect([requestProblems(raw!.request), answerProblems(raw!.request, raw!.response)]).toEqual([[], []]);
    expect(c.normalise(raw!, metricMap, goal).rows[0]?.metrics).toMatchObject({ results: goal === "awareness" ? 2650 : goal === "traffic" ? 44 : 5, spend: 24.87, ...(goal === "sales" ? { conversion_value: 212.5 } : {}) });
  });
  it("writes daily rows with money in millionths and sales in hundredths", async () => {
    const c = demo();
    const [raw] = await c.report(await connection("reddit"), request({ externalIds: [ID] }));
    expect(raw).toMatchSnapshot();
    expect(c.normalise(raw!, metricMap, "sales").rows).toEqual([{
      platform: "reddit", level: "ad", externalId: ID, date: "2026-12-18", hour: null, currency: "USD", attribution: "28d_click_1d_view", isFinal: false, source: "demo",
      metrics: {
        spend: 24.87, impressions: 3120, reach: 2650, clicks: 44, link_clicks: 44, results: 5, conversion_value: 212.5, video_starts: 2400, video_views_short: 1010, video_views_long: 700,
        video_p25: 900, video_p50: 520, video_p75: 310, video_p100: 190, engagement: 23,
      },
      extras: { reddit_upvotes: 20, reddit_comments: 3, reddit_key_conversions: 5, reddit_results_from_clicks: 4, reddit_results_from_views: 1, reddit_purchase_roas: expect.closeTo(8.544, 2) },
    }]);
  });
  it("sends days in the account's time zone, and moves a whole range to UTC itself", async () => {
    const c = demo(), account = await connection("reddit");
    const daily = await c.report(account, request({ externalIds: [ID], since: "2026-08-01", until: "2026-12-18" }));
    expect(daily.map((r) => [body(r).starts_at, body(r).ends_at, body(r).time_zone_id])).toEqual([["2026-08-01T00:00:00Z", "2026-10-30T00:00:00Z", "America/New_York"], ["2026-10-30T00:00:00Z", "2026-12-19T00:00:00Z", "America/New_York"]]);
    const [total] = await c.report(account, request({ externalIds: [ID], granularity: "total" }));
    expect(body(total!)).toMatchObject({ breakdowns: ["AD_ID"], starts_at: "2026-12-18T05:00:00Z", ends_at: "2026-12-20T05:00:00Z", filter: `ad:id==${ID}` });
    expect(body(total!)).not.toHaveProperty("time_zone_id");
    expect(c.normalise(total!, metricMap, "sales")).toEqual({ rows: [], breakdowns: [], reach: [{ externalId: ID, level: "ad", reach: 2650, impressions: 3120 }] });
  });
  it.each([["community", ["candles", "unknown"]], ["gender", ["female", "unknown"]], ["device", ["ios", "android", "desktop"]], ["country", ["US", "GB"]], ["placement", ["feed", "comments"]]])("splits by %s", async (breakdown, values) => {
    const c = demo(values.map((breakdownValue) => simRow({ externalId: ID, breakdownValue })));
    const [raw] = await c.report(await connection("reddit"), request({ externalIds: [ID], breakdown }));
    expect([requestProblems(raw!.request), answerProblems(raw!.request, raw!.response)]).toEqual([[], []]);
    expect((body(raw!).breakdowns as string[]).length).toBe(3);
    expect(c.normalise(raw!, metricMap, "sales").breakdowns.map((b) => b.value)).toEqual(values);
  });
  it("gives hours without people reached", async () => {
    const c = demo([simRow({ externalId: ID, hour: 21 })]);
    const [raw] = await c.report(await connection("reddit"), request({ externalIds: [ID], granularity: "hour", until: "2026-12-18" }));
    expect(raw?.response).toMatchObject({ data: { metrics: [{ hour: "2026-12-18T21:00:00-05:00" }] } });
    expect(c.normalise(raw!, metricMap, "sales").rows[0]).toMatchObject({ date: "2026-12-18", hour: 21, metrics: { reach: null, results: 5 } });
  });
  it("follows pages", async () => {
    const rows = Array.from({ length: 1_001 }, (_, i) => simRow({ externalId: String(i) }));
    const raws = await demo(rows).report(await connection("reddit"), request({ externalIds: rows.map((r) => r.externalId) }));
    expect(raws.map((r) => (r.response as { pagination: { next_url?: string } }).pagination.next_url ?? null)).toEqual([raws[1]!.request.url, null]);
  });
});
