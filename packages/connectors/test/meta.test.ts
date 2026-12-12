import { GOALS, type MetricMapRow } from "@marketone/core";
import { describe, expect, it } from "vitest";
import { createConnector, refsIn, UnknownCategoryError } from "../src/index.ts";
import { ad, backend, connection, launch, mapRow, media, publish, request, silent, simRow, videoAd } from "./fixtures.ts";

const demo = (performance = [simRow()]) => createConnector("meta", "demo", { backend: backend({ performance: async () => performance }), ...silent });
const bodyOf = async (key: string, over: Parameters<typeof launch>[2] = {}, goal: Parameters<typeof launch>[1] = "sales") => {
  const { results } = await publish(demo(), await launch("meta", goal, over));
  return results.get(key)?.request.body as Record<string, unknown>;
};
const group = async (over: object) => { const spec = await launch("meta", "sales"); return [{ ...spec.groups[0]!, targeting: { ...spec.groups[0]!.targeting, ...over } }]; };

describe("campaign bodies", () => {
  it.each(GOALS)("%s", async (goal) => {
    const spec = await launch("meta", goal);
    const steps = demo().buildRequests(spec);
    expect(steps.map(({ key, method, url, contentType, body, dependsOn }) => ({ key, call: `${method} ${url} ${contentType}`, body, dependsOn }))).toMatchSnapshot();
    const keys = new Set(steps.map((s) => s.key));
    for (const s of steps) {
      for (const key of refsIn(s)) expect(keys).toContain(key);
      expect(refsIn(s).filter((k) => !s.dependsOn.includes(k))).toEqual([]);
    }
    const { results } = await publish(demo(), spec);
    expect([...results.values()].filter((r) => !r.ok)).toEqual([]);
  });

  it("creates everything paused, with the budget in cents on the ad set only", async () => {
    const spec = await launch("meta", "sales");
    for (const s of demo().buildRequests(spec).filter((x) => x.level)) expect(s.body).toMatchObject({ status: "PAUSED" });
    expect(await bodyOf("campaign")).not.toHaveProperty("daily_budget");
    expect(await bodyOf("group:g-1")).toMatchObject({ daily_budget: 2550, start_time: "2026-12-14T09:00:00-0500" });
  });
  it("counts whole yen and whole lira-style minor units the way Meta does", async () => {
    const at = async (currency: string) => (await bodyOf("group:g-1", { connection: await connection("meta", { currency }) })).daily_budget;
    expect([await at("JPY"), await at("TRY"), await at("HUF")]).toEqual([26, 2550, 26]);
  });
});

describe("targeting", () => {
  it("names who benefits and who pays only when the EU is targeted", async () => {
    expect(await bodyOf("group:g-1")).not.toHaveProperty("dsa_payor");
    expect(await bodyOf("group:g-1", { groups: await group({ countries: ["US", "FR"] }) })).toMatchObject({ dsa_beneficiary: "Harbor Candles LLC", dsa_payor: "Harbor Candles LLC" });
  });
  it("declares a special category and keeps to the audience its row allows", async () => {
    expect(await bodyOf("campaign")).toMatchObject({ special_ad_categories: [] });
    const housing = { specialCategories: ["HOUSING"], specialCategoryLimits: { meta: { age_min: 18, age_max: 65, genders: "all", narrow_interests: false, min_radius_km: 25 } }, groups: await group({ cities: ["Portland"] }) };
    expect(await bodyOf("campaign", housing)).toMatchObject({ special_ad_categories: ["HOUSING"], special_ad_category_country: ["US"] });
    const t = (await bodyOf("group:g-1", housing)).targeting as object;
    expect(t).toMatchObject({ age_min: 18, age_max: 65, geo_locations: { cities: [{ name: "Portland", radius: 25, distance_unit: "kilometer" }] } });
    expect(t).not.toHaveProperty("genders");
    expect(t).not.toHaveProperty("flexible_spec");
  });
  it("never lowers an age limit for a category that only sets a minimum", async () => {
    const gambling = { specialCategories: ["ONLINE_GAMBLING_AND_GAMING"], specialCategoryLimits: { meta: { age_min: 18, age_min_by_country: { US: 21 } } } };
    expect((await bodyOf("group:g-1", { ...gambling, groups: await group({ ageMin: 18, ageMax: 40 }) })).targeting).toMatchObject({ age_min: 21, age_max: 40 });
    expect((await bodyOf("group:g-1", { ...gambling, groups: await group({ ageMin: 30, ageMax: 40 }) })).targeting).toMatchObject({ age_min: 30, age_max: 40, genders: [2] });
  });
  it.each([["housing", "HOUSING"], ["employment", "EMPLOYMENT"], ["credit", "FINANCIAL_PRODUCTS_SERVICES"], ["CREDIT", "FINANCIAL_PRODUCTS_SERVICES"], ["politics", "ISSUES_ELECTIONS_POLITICS"], ["gambling", "ONLINE_GAMBLING_AND_GAMING"]])("declares %s in Meta's own word", async (key, word) => {
    for (const named of [key, word]) expect(await bodyOf("campaign", { specialCategories: [named] })).toMatchObject({ special_ad_categories: [word], special_ad_category_country: ["US"] });
  });
  it("declares nothing for a category Meta has no word for and asks nothing about", async () => {
    for (const key of ["alcohol", "health", "NONE"]) expect(await bodyOf("campaign", { specialCategories: [key] })).toMatchObject({ special_ad_categories: [] });
    expect(await bodyOf("campaign", { specialCategories: ["housing", "credit", "HOUSING"] })).toMatchObject({ special_ad_categories: ["HOUSING", "FINANCIAL_PRODUCTS_SERVICES"] });
  });
  it("builds nothing for a category nobody has told it about", async () => {
    const spec = await launch("meta", "sales", { specialCategories: ["housing", "weapons"] });
    for (const c of [demo(), createConnector("meta", "live")]) expect(() => c.buildRequests(spec)).toThrow(UnknownCategoryError);
    expect(() => demo().buildRequests(spec)).toThrow('We do not know how to declare "weapons" ads on meta');
  });
  it("marks each creative of a political campaign", async () => {
    expect(await bodyOf("creative:ad-1", { specialCategories: ["politics"] })).toMatchObject({ authorization_category: "POLITICAL" });
    expect(await bodyOf("creative:ad-1", { specialCategories: ["ISSUES_ELECTIONS_POLITICS"] })).toMatchObject({ authorization_category: "POLITICAL" });
    expect(await bodyOf("creative:ad-1")).not.toHaveProperty("authorization_category");
  });
  it("uses looked-up IDs and refuses to invent them on a live account", async () => {
    const c = await connection("meta", { mode: "live", extra: { pageId: "1", targetingIds: { interests: { Candles: "6003111111111" } } } });
    const live = createConnector("meta", "live");
    const spec = await launch("meta", "traffic", { connection: c });
    expect(() => live.buildRequests(spec)).toThrow(/"Home decor"/);
    const known = live.buildRequests({ ...spec, groups: await group({ interests: ["Candles"] }) }).find((s) => s.kind === "group");
    expect(known?.body).toMatchObject({ targeting: { flexible_spec: [{ interests: [{ id: "6003111111111", name: "Candles" }] }] } });
  });
});

describe("bids", () => {
  const set = async (advanced: Record<string, unknown>, over: Parameters<typeof bodyOf>[1] = {}) => bodyOf("group:g-1", { advanced, ...over });
  it("sends the amount with the strategies that need one, in the smallest unit of the account's currency", async () => {
    for (const bidStrategy of ["COST_CAP", "LOWEST_COST_WITH_BID_CAP"]) expect(await set({ bidStrategy, bidAmount: 9.5 })).toMatchObject({ bid_strategy: bidStrategy, bid_amount: 950 });
    expect(await set({ bidStrategy: "COST_CAP", bidAmount: 1200 }, { connection: await connection("meta", { currency: "JPY" }) })).toMatchObject({ bid_amount: 1200 });
  });
  it("leaves the amount out where Meta bids by itself", async () => {
    for (const advanced of [{}, { bidAmount: 9 }, { bidStrategy: "LOWEST_COST_WITHOUT_CAP", bidAmount: 9 }]) {
      const body = await set(advanced);
      expect(body).toMatchObject({ bid_strategy: "LOWEST_COST_WITHOUT_CAP" });
      expect(body).not.toHaveProperty("bid_amount");
    }
  });
  it("refuses a strategy that came without its amount", async () => {
    for (const advanced of [{ bidStrategy: "COST_CAP" }, { bidStrategy: "LOWEST_COST_WITH_BID_CAP", bidAmount: 0 }]) {
      const c = demo(), spec = await launch("meta", "sales", { advanced });
      const step = c.buildRequests(spec).find((s) => s.kind === "group")!;
      expect(await c.create(step, { campaign: "1" }, spec)).toMatchObject({ ok: false, error: { code: "100", userAction: "fix_ad" }, response: { error: { error_data: '{"blame_field_specs":[["bid_amount"]]}' } } });
    }
  });
});

describe("creative", () => {
  const creative = async (a: ReturnType<typeof ad>) => { const g = await group({}); return bodyOf("creative:ad-1", { groups: [{ ...g[0]!, ads: [a] }] }); };
  it("uses one story when there is one picture", async () => {
    const c = await creative(ad("ad-1", { media: [media("image", "1:1")] }));
    expect(c).toMatchObject({ object_story_spec: { link_data: { image_hash: expect.stringMatching(/^[0-9a-f]{32}$/), call_to_action: { type: "SHOP_NOW" } } } });
    expect(c).not.toHaveProperty("asset_feed_spec");
  });
  it("gives each group of placements its own shape", async () => {
    const c = await creative(ad("ad-1"));
    expect(c).toMatchObject({ asset_feed_spec: { optimization_type: "PLACEMENT", images: [{ adlabels: [{ name: "stories_and_reels" }] }, { adlabels: [{ name: "search_and_column" }] }, { adlabels: [{ name: "feeds" }] }] } });
  });
  it("builds a carousel from frames of one shape", async () => {
    const frames = [1, 2, 3].flatMap((n) => [media("image", "1:1", { assetId: `sq-${n}` }), media("image", "9:16", { assetId: `tall-${n}` })]);
    const c = await creative(ad("ad-1", { format: "carousel", media: frames }));
    expect(c).toMatchObject({ object_story_spec: { link_data: { multi_share_optimized: false, child_attachments: [{}, {}, {}] } } });
  });
  it("sends a video with its cover and button", async () => {
    const c = await creative(videoAd("ad-1"));
    expect(c).toMatchObject({ object_story_spec: { video_data: { video_id: expect.any(String), image_hash: expect.any(String), title: expect.any(String), call_to_action: { value: { link: expect.stringContaining("utm_content=ad-1") } } } } });
  });
});

describe("refusals", () => {
  it("answers a missing pixel the way Meta does", async () => {
    const spec = await launch("meta", "sales", { connection: await connection("meta", { pixelId: null }) });
    const c = demo();
    const step = c.buildRequests(spec).find((s) => s.kind === "group")!;
    const r = await c.create(step, { campaign: "1" }, spec);
    expect(r).toMatchObject({ ok: false, error: { code: "100", userAction: "fix_ad" }, response: { error: { message: "Invalid parameter", code: 100, error_data: '{"blame_field_specs":[["promoted_object.pixel_id"]]}' } } });
  });
});

describe("changes", () => {
  it("pauses, resumes and edits with the calls Meta documents", async () => {
    const c = demo(), account = await connection("meta"), entity = { level: "group" as const, externalId: "120210000000000001", parentExternalId: null };
    expect((await c.pause(account, entity)).request).toEqual({ method: "POST", url: "https://graph.facebook.com/v27.0/120210000000000001", body: { status: "PAUSED" } });
    expect(await c.resume(account, entity)).toMatchObject({ request: { body: { status: "ACTIVE" } }, plainStatus: "live" });
    expect((await c.update(account, entity, { dailyBudget: 40, endsAt: "2027-01-20T14:00:00Z" })).request.body).toEqual({ daily_budget: 4000, end_time: "2027-01-20T09:00:00-0500" });
  });
});

describe("reports", () => {
  const v = "v27.0";
  const map: MetricMapRow[] = [
    ...["spend", "impressions", "reach", "clicks"].map((f) => mapRow("meta", v, f, f)), mapRow("meta", v, "inline_link_clicks", "link_clicks"),
    mapRow("meta", v, "actions[action_type=purchase].value", "results", { goal: "sales" }), mapRow("meta", v, "actions[action_type=lead].value", "results", { goal: "leads" }), mapRow("meta", v, "actions[action_type=landing_page_view].value", "results", { goal: "traffic" }),
    mapRow("meta", v, "actions[action_type=mobile_app_install].value", "results", { goal: "app_installs" }), mapRow("meta", v, "reach", "results", { goal: "awareness" }),
    mapRow("meta", v, "action_values[action_type=purchase].value", "conversion_value", { goal: "sales" }),
    mapRow("meta", v, "video_play_actions[action_type=video_view].value", "video_starts"), mapRow("meta", v, "video_p100_watched_actions[action_type=video_view].value", "video_p100"),
    mapRow("meta", v, "video_avg_time_watched_actions[action_type=video_view].value * video_play_actions[action_type=video_view].value", "watch_seconds"), mapRow("meta", v, "ctr", "extras.ctr"),
  ];

  it("writes Insights rows and reads the same numbers back", async () => {
    const c = demo(), account = await connection("meta");
    const [raw] = await c.report(account, request());
    expect(raw?.response).toMatchSnapshot();
    expect(decodeURIComponent(raw?.request.url ?? "")).toContain('time_range={"since":"2026-12-18","until":"2026-12-19"}');
    const { rows } = c.normalise(raw!, map, "sales");
    expect(rows).toEqual([{
      platform: "meta", level: "ad", externalId: "1", date: "2026-12-18", hour: null, currency: "USD", attribution: "7d_click_1d_view", isFinal: false, source: "demo",
      metrics: { spend: 24.87, impressions: 3120, reach: 2650, clicks: 61, link_clicks: 44, results: 5, conversion_value: 212.5, video_starts: 2400, video_p100: 190, watch_seconds: 9120 }, extras: { ctr: 1.955128 },
    }]);
  });
  it.each(GOALS)("finds the result of %s", async (goal) => {
    const c = demo([simRow({ results: goal === "awareness" ? 2650 : 5 })]);
    const [raw] = await c.report(await connection("meta"), request({ goal }));
    expect(c.normalise(raw!, map, goal).rows[0]?.metrics.results).toBe(goal === "awareness" ? 2650 : 5);
  });
  it("reads a day without sales as zero sales, and a picture as having no video numbers", async () => {
    const c = demo([simRow({ results: 0, resultsFromViews: 0, conversionValue: 0, isVideo: false })]);
    const [raw] = await c.report(await connection("meta"), request());
    expect(c.normalise(raw!, map, "sales").rows[0]?.metrics).toMatchObject({ results: 0, conversion_value: 0, video_starts: null, watch_seconds: null });
  });
  it("leaves reach and video out of hourly rows", async () => {
    const c = demo([simRow({ hour: 9 })]);
    const [raw] = await c.report(await connection("meta"), request({ granularity: "hour" }));
    expect(JSON.stringify(raw?.response)).toContain('"hourly_stats_aggregated_by_advertiser_time_zone":"09:00:00 - 09:59:59"');
    expect(JSON.stringify(raw?.response)).not.toMatch(/"reach"|video_play/);
    expect(c.normalise(raw!, map, "sales").rows[0]).toMatchObject({ hour: 9, metrics: { reach: null, video_starts: null, results: 5 } });
  });
  it.each([["age", ["25-34", "65+"]], ["gender", ["female", "unknown"]], ["placement", ["feed", "stories", "reels", "marketplace"]], ["device", ["ios", "android", "desktop"]], ["country", ["US", "DE"]]])("splits by %s", async (breakdown, values) => {
    const c = demo(values.map((breakdownValue) => simRow({ breakdownValue })));
    const [raw] = await c.report(await connection("meta"), request({ breakdown }));
    const out = c.normalise(raw!, map, "sales");
    expect(out.rows).toEqual([]);
    expect(out.breakdowns.map((b) => [b.breakdown, b.value])).toEqual(values.map((x) => [breakdown, x]));
  });
  it("gives reach for a whole range on its own", async () => {
    const c = demo([simRow({ date: "2026-12-18", impressions: 9000, reach: 5100 })]);
    const [raw] = await c.report(await connection("meta"), request({ granularity: "total", until: "2026-12-24" }));
    expect(c.normalise(raw!, map, "sales")).toEqual({ rows: [], breakdowns: [], reach: [{ externalId: "1", level: "ad", reach: 5100, impressions: 9000 }] });
  });
  it("splits a big report into pages that point at each other", async () => {
    const many = Array.from({ length: 1100 }, (_, i) => simRow({ externalId: String(i) }));
    const raws = await demo(many).report(await connection("meta"), { ...request(), externalIds: undefined });
    const pages = raws.map((r) => r.response as { data: unknown[]; paging: { next?: string; cursors: { after: string } } });
    expect(pages.map((p) => p.data.length)).toEqual([500, 500, 100]);
    expect(raws[1]?.request.url).toBe(pages[0]?.paging.next);
    expect(pages[2]?.paging.next).toBeUndefined();
  });
});

it("joins the same placement on Facebook and Instagram into one slice", async () => {
  const c = demo(), account = await connection("meta");
  const [raw] = await c.report(account, request({ breakdown: "placement" }));
  const row = (publisher_platform: string, platform_position: string, spend: string) => ({ ad_id: "1", date_start: "2026-12-18", date_stop: "2026-12-18", publisher_platform, platform_position, spend, reach: "10" });
  const response = { data: [row("facebook", "facebook_stories", "1.10"), row("instagram", "instagram_stories", "2.20"), row("instagram", "feed", "4")] };
  const out = c.normalise({ ...raw!, response }, [mapRow("meta", "v27.0", "spend", "spend"), mapRow("meta", "v27.0", "reach", "reach")], "sales");
  expect(out.breakdowns.map((b) => [b.value, b.metrics])).toEqual([["stories", { spend: 3.3, reach: null }], ["feed", { spend: 4, reach: 10 }]]);
});
