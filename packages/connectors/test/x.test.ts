import { GOALS } from "@marketone/core";
import { describe, expect, it } from "vitest";
import { createConnector, refsIn, type LaunchAd, type LaunchSpec, type PlannedRequest, type SimRow } from "../src/index.ts";
import { ad, backend, connection, launch, media, publish, request, silent, simRow, videoAd } from "./fixtures.ts";
import { metricMap } from "./seeds.ts";

const ID = "1a2b3c";
const demo = (performance: SimRow[] = [simRow({ externalId: ID })]) => createConnector("x", "demo", { backend: backend({ performance: async () => performance }), ...silent });
const withAd = (spec: LaunchSpec, a: LaunchAd): LaunchSpec => ({ ...spec, groups: [{ ...spec.groups[0]!, ads: [a] }] });
const withAudience = (spec: LaunchSpec, over: Partial<LaunchSpec["groups"][number]["targeting"]>): LaunchSpec => ({ ...spec, groups: spec.groups.map((g) => ({ ...g, targeting: { ...g.targeting, ...over } })) });
const step = (spec: LaunchSpec, key: string): PlannedRequest => { const s = demo().buildRequests(spec).find((x) => x.key === key); if (!s) throw new Error(`No step ${key}`); return s; };
const criteria = (spec: LaunchSpec): [string, string][] => (step(spec, "group:g-1:targeting").body as { params: { targeting_type: string; targeting_value: string } }[]).map((c) => [c.params.targeting_type, c.params.targeting_value]);
const params = (r: { request: { url: string } } | undefined): Record<string, string> => Object.fromEntries(new URL(r!.request.url).searchParams);

describe("campaign bodies", () => {
  it.each(GOALS)("%s", async (goal) => {
    const spec = await launch("x", goal);
    expect(demo().buildRequests(spec).map(({ key, method, url, contentType, body, dependsOn }) => ({ key, call: `${method} ${url}`, contentType, body, dependsOn }))).toMatchSnapshot();
    const { results } = await publish(demo(), spec);
    expect([...results].filter(([, r]) => !r.ok || !r.externalId || refsIn(r.request).length > 0)).toEqual([]);
  });
  it("names every step it needs", async () => {
    for (const goal of GOALS) for (const s of demo().buildRequests(await launch("x", goal))) expect(refsIn(s).filter((k) => !s.dependsOn.includes(k))).toEqual([]);
  });
  it("sends form calls as text only, and creates everything that can be paused as paused", async () => {
    for (const s of demo().buildRequests(await launch("x", "sales"))) {
      if (s.contentType === "application/x-www-form-urlencoded") expect(Object.values(s.body as object).every((v) => typeof v === "string")).toBe(true);
      if (s.level === "campaign" || s.level === "group") expect(s.body).toMatchObject({ entity_status: "PAUSED" });
    }
  });
  it("gives the campaign the budgets of its ad groups together", async () => {
    const spec = await launch("x", "traffic");
    const two = { ...spec, groups: [spec.groups[0]!, { ...spec.groups[0]!, groupId: "g-2", dailyBudget: 10.1, ads: [] }] };
    expect(step(two, "campaign").body).toMatchObject({ daily_budget_amount_local_micro: "35600000", budget_optimization: "LINE_ITEM" });
    expect(step(two, "group:g-2").body).toMatchObject({ daily_budget_amount_local_micro: "10100000" });
  });
  it("uses X's own ID formats", async () => {
    const { refs } = await publish(demo(), await launch("x", "sales"));
    expect(refs).toMatchObject({
      campaign: expect.stringMatching(/^[a-z0-9]{5}$/), "group:g-1": expect.stringMatching(/^[a-z0-9]{5}$/), "ad:ad-1": expect.stringMatching(/^[a-z0-9]{6}$/), "creative:ad-1": expect.stringMatching(/^\d{19}$/),
      "creative:ad-1:card": expect.stringMatching(/^card:\/\/\d{19}$/), "media:asset-image-1x1": expect.stringMatching(/^3_\d{19}$/), "media:asset-video-9x16": `13_${refs["media:asset-video-9x16:init"]}`,
    });
    expect((await publish(demo(), await launch("x", "sales"))).refs).toEqual(refs);
  });
});

describe("media", () => {
  it("sends a long video in parts that cover every byte", async () => {
    const spec = withAd(await launch("x", "traffic"), videoAd("ad-1", { media: [media("video", "1:1", { bytes: 12_000_000 })] }));
    const steps = demo().buildRequests(spec).filter((s) => s.key.includes(":append-"));
    expect(steps.map((s) => s.body)).toEqual([[0, 4_999_999], [5_000_000, 9_999_999], [10_000_000, 11_999_999]].map((bytes, segment_index) => ({ segment_index, media: expect.objectContaining({ bytes }) })));
    const { results, refs } = await publish(demo(), spec);
    expect(results.get("media:asset-video-1x1")?.request).toEqual({ method: "GET", url: `https://api.x.com/2/media/upload?command=STATUS&media_id=${refs["media:asset-video-1x1:init"]}`, body: null });
  });
  it("uploads a file two ads share once", async () => {
    const spec = await launch("x", "traffic");
    expect(demo().buildRequests({ ...spec, groups: [{ ...spec.groups[0]!, ads: [ad("ad-1"), ad("ad-2")] }] }).filter((s) => s.kind === "media")).toHaveLength(1);
  });
});

describe("posts", () => {
  it("puts the link on the card and keeps the post off the account's page", async () => {
    const { results, refs } = await publish(demo(), await launch("x", "traffic"));
    expect(results.get("creative:ad-1:card")?.request.body).toMatchObject({ components: [{ type: "MEDIA", media_key: refs["media:asset-image-1x1"] }, { type: "DETAILS", title: "Candles that burn for 60 hours", destination: { type: "WEBSITE", url: expect.stringContaining("utm_source=x") } }] });
    const post = results.get("creative:ad-1")?.request.body as Record<string, string>;
    expect(post).toMatchObject({ nullcast: "true", card_uri: refs["creative:ad-1:card"], as_user_id: expect.stringMatching(/^\d+$/) });
    expect(post.text).not.toContain("http");
    expect(results.get("ad:ad-1")?.request.body).toEqual({ line_item_id: refs["group:g-1"], tweet_ids: refs["creative:ad-1"] });
  });
  it("writes the link into a post without a picture", async () => {
    const post = step(withAd(await launch("x", "leads"), ad("ad-1", { format: "text", media: [] })), "creative:ad-1");
    expect(post.body).toMatchObject({ text: expect.stringMatching(/Poured by hand[^]*\n\nhttps:\/\/shop\.harborcandles\.com\//) });
    expect(post.body).not.toHaveProperty("card_uri");
  });
  it("lets people swipe through a carousel", async () => {
    const frames = [1, 2, 3].map((n) => media("image", "1:1", { assetId: `f-${n}` }));
    expect(step(withAd(await launch("x", "traffic"), ad("ad-1", { format: "carousel", media: frames })), "creative:ad-1:card").body).toMatchObject({ components: [{ type: "SWIPEABLE_MEDIA", media_keys: ["{{ref:media:f-1}}", "{{ref:media:f-2}}", "{{ref:media:f-3}}"] }, { type: "DETAILS" }] });
  });
  it("gives app ads a button and both stores", async () => {
    const spec = await launch("x", "app_installs", { appIds: { ios: "1234567890", android: "com.harbor.candles" } });
    expect(step(spec, "group:g-1").body).toMatchObject({ ios_app_store_identifier: "1234567890", android_app_store_identifier: "com.harbor.candles" });
    expect(step(spec, "creative:ad-1:card").body).toMatchObject({ components: [{}, { type: "BUTTON", label: { type: "ENUM", value: "SHOP" }, destination: { type: "APP", iphone_app_id: "1234567890", googleplay_app_id: "com.harbor.candles" } }] });
  });
});

describe("audience", () => {
  it("sends one value per entry and a single age range", async () => {
    const spec = withAudience(await launch("x", "sales"), { countries: ["US", "GB"], keywords: ["soy wax"], languages: ["en", "en-GB"] });
    const all = criteria(spec);
    expect(all.map(([type]) => type)).toEqual(["LOCATION", "LOCATION", "AGE", "GENDER", "LANGUAGE", "INTEREST", "INTEREST", "BROAD_KEYWORD"]);
    expect(Object.fromEntries(all)).toMatchObject({ AGE: "AGE_25_TO_54", GENDER: "2", LANGUAGE: "en", BROAD_KEYWORD: "soy wax" });
  });
  it.each([[18, 65, "AGE_OVER_18"], [30, 45, "AGE_25_TO_49"], [21, 34, "AGE_21_TO_34"], [60, 65, "AGE_OVER_50"]])("turns %i to %i into %s", async (ageMin, ageMax, word) => {
    expect(criteria(withAudience(await launch("x", "sales"), { ageMin, ageMax })).filter(([type]) => type === "AGE")).toEqual([["AGE", word]]);
  });
  it("looks for similar people only when asked", async () => {
    const spec = await launch("x", "sales");
    expect(step(spec, "group:g-1").body).not.toHaveProperty("audience_expansion");
    expect(step(withAudience(spec, { broad: true }), "group:g-1").body).toMatchObject({ audience_expansion: "BROAD" });
  });
  it("will not make up an ID on a real account", async () => {
    const spec = await launch("x", "sales");
    expect(() => demo().buildRequests({ ...spec, connection: { ...spec.connection, mode: "live" } })).toThrow(/has no ID for/);
  });
});

describe("refusals", () => {
  const send = async (spec: LaunchSpec, key: string) => { const s = step(spec, key); return demo().create(s, Object.fromEntries(refsIn(s).map((k) => [k, "1"])), spec); };
  it("refuses a campaign without a payment method", async () => {
    const spec = await launch("x", "traffic");
    expect(await send({ ...spec, connection: { ...spec.connection, extra: {} } }, "campaign")).toMatchObject({ ok: false, response: { errors: [{ code: "FUNDING_INSTRUMENT_NOT_FOUND", parameter: "funding_instrument_id" }] }, error: { userAction: "fix_account", retryable: false } });
  });
  it("refuses an ad group for sales without a pixel event", async () => {
    const spec = await launch("x", "sales");
    expect(await send({ ...spec, connection: { ...spec.connection, pixelId: null } }, "group:g-1")).toMatchObject({ ok: false, error: { code: "MISSING_PARAMETER", raw: { errors: [{ parameter: "primary_web_event_tag" }] } } });
  });
  it("counts a link as 23 characters in the length of a post", async () => {
    const spec = await launch("x", "leads");
    const post = (n: number) => withAd(spec, ad("ad-1", { format: "text", media: [], copy: { platforms: { x: { headline: "", body: "a".repeat(n), button: "" } }, overlay: { headline: "x" } } }));
    expect(await send(post(255), "creative:ad-1")).toMatchObject({ ok: true });
    expect(await send(post(256), "creative:ad-1")).toMatchObject({ ok: false, error: { userAction: "fix_ad", raw: { errors: [{ parameter: "text" }] } } });
  });
  it("refuses a title over 70 characters", async () => {
    const copy = { platforms: { x: { headline: "a".repeat(71), body: "b", button: "" } }, overlay: { headline: "x" } };
    expect(await send(withAd(await launch("x", "traffic"), ad("ad-1", { copy })), "creative:ad-1:card")).toMatchObject({ ok: false, error: { raw: { errors: [{ parameter: "title" }] } } });
  });
  it("repeats the words of an error it knows and can be tried again", async () => {
    const spec = await launch("x", "traffic");
    const c = createConnector("x", "demo", { backend: backend(), ...silent, simulateError: () => ({ code: "TOO_MANY_REQUESTS", field: "", message: "Rate limit exceeded" }) });
    expect(await c.create(step(spec, "campaign"), {}, spec)).toMatchObject({ ok: false, response: { errors: [{ code: "TOO_MANY_REQUESTS", message: "Rate limit exceeded" }] }, error: { retryable: true } });
  });
});

describe("switching on and changing", () => {
  it("switches on with query parameters, and only looks at the post", async () => {
    const c = demo(), spec = await launch("x", "sales");
    const { refs } = await publish(c, spec);
    const account = `https://ads-api.x.com/12/accounts/${spec.connection.accountId}`;
    const on = await c.activate(spec, [{ level: "ad", externalId: refs["ad:ad-1"]! }, { level: "group", externalId: refs["group:g-1"]! }, { level: "campaign", externalId: refs.campaign! }]);
    expect(on.map((r) => [r.request, r.platformStatus, r.parentExternalId])).toEqual([
      [{ method: "PUT", url: `${account}/campaigns/${refs.campaign}?entity_status=ACTIVE`, body: null }, "UNKNOWN", null],
      [{ method: "PUT", url: `${account}/line_items/${refs["group:g-1"]}?entity_status=ACTIVE`, body: null }, "UNKNOWN", refs.campaign],
      [{ method: "GET", url: `${account}/promoted_tweets/${refs["ad:ad-1"]}`, body: null }, "UNDER_REVIEW", refs["group:g-1"]],
    ]);
  });
  it("stops one ad by taking it out of its ad group, and cannot edit it", async () => {
    const c = demo(), account = await connection("x"), entity = { level: "ad" as const, externalId: ID, parentExternalId: "9z8y7" };
    expect(await c.pause(account, entity)).toMatchObject({ ok: true, plainStatus: "paused", request: { method: "DELETE" }, response: { data: { deleted: true } } });
    expect(await c.update(account, entity, { name: "New" })).toMatchObject({ ok: false, error: { code: "CANNOT_EDIT", retryable: false } });
  });
  it("changes budget and end date of an ad group in one call", async () => {
    const r = await demo().update(await connection("x"), { level: "group", externalId: "9z8y7", parentExternalId: null }, { dailyBudget: 32.5, endsAt: "2027-02-01T10:00:00+03:00" });
    expect(params(r)).toEqual({ daily_budget_amount_local_micro: "32500000", end_time: "2027-02-01T07:00:00Z" });
  });
});

describe("status", () => {
  it("reads review, running and expired", async () => {
    const phases = [["a", "campaign", "in_review"], ["b", "group", "live"], ["c", "ad", "in_review"], ["d", "ad", "rejected"], ["e", "ad", "learning"], ["f", "ad", "paused"], ["g", "ad", "ended"], ["h", "campaign", "ended"], ["i", "group", "paused"]] as const;
    const c = createConnector("x", "demo", { backend: backend({ status: async () => phases.map(([externalId, level, phase]) => ({ externalId, level, phase, reason: null })) }), ...silent });
    const read = await c.syncStatus(await connection("x"), phases.map(([externalId, level]) => ({ externalId, level })));
    expect(Object.fromEntries(read.map((r) => [r.externalId, `${r.statusWord} ${r.plainStatus}`]))).toEqual({
      a: "INCOMPLETE submitted", b: "RUNNING live", c: "UNDER_REVIEW in_review", d: "REJECTED rejected", e: "RUNNING live", f: "PAUSED paused", g: "EXPIRED ended", h: "EXPIRED ended", i: "PAUSED paused",
    });
  });
});

describe("reports", () => {
  it("writes every metric as a list with one number per day", async () => {
    const c = demo([simRow({ externalId: ID }), simRow({ externalId: ID, date: "2026-12-19", spend: 10, results: 0, resultsFromViews: 0, conversionValue: 0 })]);
    const [raw, more] = await c.report(await connection("x"), request({ externalIds: [ID] }));
    expect(more).toBeUndefined();
    expect(raw).toMatchSnapshot();
    const { rows } = c.normalise(raw!, metricMap, "sales");
    expect(rows).toEqual([expect.objectContaining({
      platform: "x", externalId: ID, date: "2026-12-18", hour: null, attribution: "30d_click_1d_view", isFinal: false,
      metrics: {
        spend: 24.87, impressions: 3120, reach: null, clicks: 61, link_clicks: 44, results: 5, conversion_value: 212.5, video_starts: 2400, video_views_short: 1010, video_views_long: 610,
        video_p25: 900, video_p50: 520, video_p75: 310, video_p100: 190, engagement: 90,
      },
      extras: { x_reposts: 4, x_replies: 3, x_likes: 20, x_follows: 2 },
    }), expect.objectContaining({ date: "2026-12-19", metrics: expect.objectContaining({ spend: 10, results: 0, conversion_value: 0 }) })]);
  });
  it.each([["awareness", null], ["traffic", 44], ["sales", 5], ["leads", 5], ["app_installs", 5]] as const)("finds the results of a %s campaign", async (goal, results) => {
    const c = demo();
    const [raw] = await c.report(await connection("x"), request({ externalIds: [ID], goal }));
    expect(c.normalise(raw!, metricMap, goal).rows[0]?.metrics.results).toBe(results);
  });
  it("leaves out days without any numbers", async () => {
    const c = demo();
    const [raw] = await c.report(await connection("x"), request({ externalIds: [ID, "quiet"], since: "2026-12-13" }));
    expect(raw?.response).toMatchObject({ time_series_length: 7, data: [{ id: ID }, { id: "quiet" }] });
    expect(c.normalise(raw!, metricMap, "sales").rows.map((r) => [r.externalId, r.date])).toEqual([[ID, "2026-12-18"]]);
  });
  it("asks for 20 objects and 7 days at a time, from midnight to midnight on the account's clock", async () => {
    const rows = Array.from({ length: 21 }, (_, i) => simRow({ externalId: `ad${i}` }));
    const raws = await demo(rows).report(await connection("x"), request({ externalIds: rows.map((r) => r.externalId), since: "2026-12-10" }));
    expect(raws.map((r) => [params(r).start_time, params(r).end_time, params(r).entity_ids?.split(",").length])).toEqual([
      ["2026-12-10T05:00:00Z", "2026-12-17T05:00:00Z", 20], ["2026-12-10T05:00:00Z", "2026-12-17T05:00:00Z", 1], ["2026-12-17T05:00:00Z", "2026-12-20T05:00:00Z", 20], ["2026-12-17T05:00:00Z", "2026-12-20T05:00:00Z", 1],
    ]);
  });
  it("gets people reached from its own call, for a campaign and a week at most", async () => {
    const c = demo([simRow({ externalId: "9z8y7", level: "campaign" })]), account = await connection("x");
    const week = request({ level: "campaign", externalIds: ["9z8y7"], since: "2026-12-13", granularity: "total" });
    const [raw, more] = await c.report(account, week);
    expect(more).toBeUndefined();
    expect(raw).toMatchObject({ request: { url: expect.stringContaining(`/stats/accounts/${account.accountId}/reach/campaigns?campaign_ids=9z8y7`) }, response: { data: [{ id: "9z8y7", total_audience_reach: 2650, average_frequency: 1.1774 }] } });
    expect(c.normalise(raw!, metricMap, "awareness").reach).toEqual([{ externalId: "9z8y7", level: "campaign", reach: 2650, impressions: 3120 }]);
    expect(await c.report(account, { ...week, since: "2026-12-12" })).toEqual([]);
    const [ads] = await c.report(account, request({ externalIds: ["9z8y7"], granularity: "total" }));
    expect(c.normalise(ads!, metricMap, "sales")).toEqual({ rows: [], breakdowns: [], reach: [] });
  });
  it.each([["age", "AGE", ["18-24", "65+"]], ["gender", "GENDER", ["female", "male", "unknown"]], ["device", "PLATFORMS", ["ios", "android", "desktop"]], ["region", "REGIONS", ["New York"]]])("splits by %s in a background job, without site results", async (breakdown, segment, values) => {
    const c = demo(values.map((breakdownValue) => simRow({ externalId: ID, breakdownValue })));
    const [raw] = await c.report(await connection("x"), request({ externalIds: [ID], breakdown, since: "2026-11-15" }));
    expect(raw?.request).toMatchObject({ method: "POST", url: expect.stringContaining("/stats/jobs/accounts/") });
    expect(params(raw)).toMatchObject({ segmentation_type: segment, metric_groups: "ENGAGEMENT,BILLING,VIDEO" });
    const { rows, breakdowns } = c.normalise(raw!, metricMap, "sales");
    expect([rows, breakdowns.map((b) => [b.value, b.date, b.metrics.impressions, b.metrics.results])]).toEqual([[], values.map((v) => [v, "2026-12-18", 3120, null])]);
  });
  it("keeps hours on their own day", async () => {
    const c = demo([simRow({ externalId: ID, hour: 0 }), simRow({ externalId: ID, hour: 21 }), simRow({ externalId: ID, date: "2026-12-19", hour: 3 })]);
    const raws = await c.report(await connection("x"), request({ externalIds: [ID], granularity: "hour" }));
    expect(raws.map((r) => (r.response as { time_series_length: number }).time_series_length)).toEqual([24, 24]);
    expect(raws.flatMap((r) => c.normalise(r, metricMap, "sales").rows.map((x) => [x.date, x.hour, x.metrics.impressions]))).toEqual([["2026-12-18", 0, 3120], ["2026-12-18", 21, 3120], ["2026-12-19", 3, 3120]]);
  });
  it("counts 23 hours on the day the clocks go forward", async () => {
    const c = demo([simRow({ externalId: ID, date: "2027-03-14", hour: 23 })]);
    const [raw] = await c.report(await connection("x"), request({ externalIds: [ID], granularity: "hour", since: "2027-03-14", until: "2027-03-14" }));
    expect(raw?.response).toMatchObject({ time_series_length: 23 });
    expect(c.normalise(raw!, metricMap, "sales").rows).toHaveLength(1);
  });
});
