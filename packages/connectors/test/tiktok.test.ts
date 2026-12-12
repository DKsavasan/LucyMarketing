import { GOALS, type MetricMapRow } from "@marketone/core";
import { describe, expect, it } from "vitest";
import { createConnector, definitionOf, refsIn, UnknownCategoryError } from "../src/index.ts";
import { ad, backend, connection, launch, mapRow, media, publish, request, silent, simRow, videoAd } from "./fixtures.ts";

const demo = (performance = [simRow({ externalId: "1800000000000000002" })]) => createConnector("tiktok", "demo", { backend: backend({ performance: async () => performance }), ...silent });
const NEW_YEAR = { startsAt: "2027-01-05T14:00:00.000Z", endsAt: "2027-02-04T14:00:00.000Z" };
const ids = { externalIds: ["1800000000000000002"] };

describe("campaign bodies", () => {
  const list = (spec: Awaited<ReturnType<typeof launch>>) => demo().buildRequests(spec).map(({ key, method, url, body, dependsOn }) => ({ key, call: `${method} ${url}`, body, dependsOn }));
  it.each(GOALS)("%s", async (goal) => {
    const spec = await launch("tiktok", goal);
    const steps = list(spec);
    expect(steps).toMatchSnapshot();
    expect(steps.some((s) => s.call.includes("/smart_plus/"))).toBe(false);
    const { results } = await publish(demo(), spec);
    expect([...results.values()].filter((r) => !r.ok)).toEqual([]);
  });
  it.each(["sales", "leads", "app_installs"] as const)("%s from the day TikTok only takes Smart+", async (goal) => {
    const spec = await launch("tiktok", goal, NEW_YEAR);
    const steps = list(spec);
    expect(steps).toMatchSnapshot();
    for (const s of steps.filter((x) => ["campaign", "group:g-1", "ad:ad-1"].includes(x.key))) expect(s.call).toContain("/smart_plus/");
    for (const key of ["campaign", "group:g-1"]) expect(steps.find((s) => s.key === key)?.body).toMatchObject({ request_id: expect.stringMatching(/^1\d{17}$/) });
    const { results } = await publish(demo(), spec);
    expect([...results.values()].filter((r) => !r.ok)).toEqual([]);
  });
  it("keeps traffic and awareness on the manual calls", async () => {
    for (const goal of ["traffic", "awareness"] as const) expect(list(await launch("tiktok", goal, NEW_YEAR)).some((s) => s.call.includes("/smart_plus/"))).toBe(false);
  });
  it("names every step it needs", async () => {
    for (const over of [{}, NEW_YEAR]) for (const s of demo().buildRequests(await launch("tiktok", "sales", over))) expect(refsIn(s).filter((k) => !s.dependsOn.includes(k))).toEqual([]);
  });
});

describe("ads", () => {
  const adBody = async (a: ReturnType<typeof ad>) => {
    const spec = await launch("tiktok", "traffic");
    const { results } = await publish(demo(), { ...spec, groups: [{ ...spec.groups[0]!, ads: [a] }] });
    return (results.get("ad:ad-1")?.request.body as { creatives: Record<string, unknown>[] }).creatives[0]!;
  };
  it("posts as the connected profile", async () => expect(await adBody(videoAd("ad-1"))).toMatchObject({ ad_format: "SINGLE_VIDEO", identity_type: "BC_AUTH_TT", identity_id: expect.any(String), identity_authorized_bc_id: expect.any(String), image_ids: [expect.any(String)], operation_status: "DISABLE" }));
  it("turns a picture into a carousel with music", async () => expect(await adBody(ad("ad-1"))).toMatchObject({ ad_format: "CAROUSEL_ADS", image_ids: [expect.any(String)], music_id: expect.stringMatching(/^7\d{18}$/) }));
  it("keeps carousel frames in order and in one shape", async () => {
    const frames = [1, 2, 3].flatMap((n) => [media("image", "1:1", { assetId: `sq-${n}` }), media("image", "9:16", { assetId: `tall-${n}` })]);
    expect((await adBody(ad("ad-1", { format: "carousel", media: frames }))).image_ids).toHaveLength(3);
  });
  it("tags the link", async () => expect((await adBody(ad("ad-1"))).landing_page_url).toBe("https://shop.harborcandles.com/soy?ref=home&utm_source=tiktok&utm_medium=paid&utm_campaign=winter-candles&utm_content=ad-1"));
});

describe("special categories", () => {
  const housing = { specialCategories: ["HOUSING"], specialCategoryLimits: { tiktok: { age_min: 18, age_max: 65, genders: "all", narrow_interests: false, declared_in: ["US", "CA"] } } };
  const bodies = async (countries: string[]) => {
    const spec = await launch("tiktok", "traffic", housing);
    const steps = demo().buildRequests({ ...spec, groups: spec.groups.map((g) => ({ ...g, targeting: { ...g.targeting, countries } })) });
    return [steps[0]!.body, steps[1]!.body];
  };
  it("declares them and widens the audience where TikTok asks for it", async () => {
    const [campaign, group] = await bodies(["US"]);
    expect(campaign).toMatchObject({ special_industries: ["HOUSING"] });
    expect(group).toMatchObject({ gender: "GENDER_UNLIMITED" });
    for (const key of ["age_groups", "interest_category_ids"]) expect(group).not.toHaveProperty(key);
  });
  it("declares our own keys in TikTok's words, and refuses one it has no word for", async () => {
    const campaign = async (specialCategories: string[]) => demo().buildRequests(await launch("tiktok", "traffic", { specialCategories }))[0]!.body;
    expect(await campaign(["credit", "employment"])).toMatchObject({ special_industries: ["CREDIT", "EMPLOYMENT"] });
    expect(await campaign(["alcohol"])).not.toHaveProperty("special_industries");
    // TikTok runs no political ads, so there is no word to send
    await expect(campaign(["politics"])).rejects.toThrow(UnknownCategoryError);
  });
  it("leaves the plan alone elsewhere", async () => {
    const [campaign, group] = await bodies(["DE"]);
    expect(campaign).not.toHaveProperty("special_industries");
    expect(group).toMatchObject({ gender: "GENDER_FEMALE", age_groups: ["AGE_25_34", "AGE_35_44", "AGE_45_54"] });
  });
});

describe("refusals", () => {
  const refuse = async (body: string, headline = "x") => {
    const spec = await launch("tiktok", "traffic");
    const a = ad("ad-1", { copy: { platforms: { tiktok: { headline, body, button: "Shop now" } }, overlay: { headline: "x" } } });
    const c = demo(), withAd = { ...spec, groups: [{ ...spec.groups[0]!, ads: [a] }] };
    const step = c.buildRequests(withAd).find((s) => s.key === "ad:ad-1")!;
    return c.create(step, Object.fromEntries(refsIn(step).map((k) => [k, "1"])), withAd);
  };
  it("refuses text over the limit with a 200-style answer and a code", async () => {
    expect(await refuse("a".repeat(101))).toMatchObject({ ok: false, response: { code: 40002, message: expect.stringContaining("ad_text") }, error: { code: "40002", userAction: "fix_ad", retryable: false } });
    expect(await refuse("a".repeat(100))).toMatchObject({ ok: true });
  });
  it("refuses emoji", async () => expect(await refuse("Glow \u{1F56F}")).toMatchObject({ ok: false, error: { code: "40002" } }));
});

describe("switching on and changing", () => {
  const entity = (externalId: string, level: "campaign" | "group" | "ad" = "group") => ({ level, externalId, parentExternalId: null });
  it("uses the Smart+ calls for Smart+ objects", async () => {
    const c = demo(), spec = await launch("tiktok", "sales", NEW_YEAR);
    const { refs } = await publish(c, spec);
    const on = await c.activate(spec, [entity(refs["ad:ad-1"]!, "ad")]);
    expect(on[0]?.request).toMatchObject({ url: "https://business-api.tiktok.com/open_api/v1.3/smart_plus/ad/status/update/", body: { smart_plus_ad_ids: [refs["ad:ad-1"]], operation_status: "ENABLE" } });
    const manual = await publish(c, await launch("tiktok", "traffic"));
    expect((await c.pause(spec.connection, entity(manual.refs.campaign!, "campaign"))).request).toEqual({
      method: "POST", url: "https://business-api.tiktok.com/open_api/v1.3/campaign/status/update/", body: { advertiser_id: spec.connection.accountId, campaign_ids: [manual.refs.campaign], operation_status: "DISABLE" },
    });
  });
  it("changes a budget with the budget call", async () => {
    const r = await demo().update(await connection("tiktok"), entity("1800000000000000002"), { dailyBudget: 32.499 });
    expect(r.request).toMatchObject({ url: expect.stringContaining("/adgroup/budget/update/"), body: { budget: [{ adgroup_id: "1800000000000000002", budget: 32.5 }] } });
  });
});

describe("reports", () => {
  const v = "v1.3";
  const map: MetricMapRow[] = [
    mapRow("tiktok", v, "spend", "spend"), mapRow("tiktok", v, "metrics.impressions", "impressions"), mapRow("tiktok", v, "reach", "reach"), mapRow("tiktok", v, "clicks", "link_clicks"), mapRow("tiktok", v, "conversion", "results"),
    mapRow("tiktok", v, "total_landing_page_view", "results", { goal: "traffic" }), mapRow("tiktok", v, "reach", "results", { goal: "awareness" }), mapRow("tiktok", v, "total_purchase_value", "conversion_value", { goal: "sales" }),
    mapRow("tiktok", v, "video_views_p100", "video_p100"), mapRow("tiktok", v, "average_video_play * video_play_actions", "watch_seconds"), mapRow("tiktok", v, "ctr", "extras.ctr"),
  ];
  it("writes integrated report rows with text numbers and reads them back", async () => {
    const c = demo();
    const [raw] = await c.report(await connection("tiktok"), request(ids));
    expect(raw?.response).toMatchSnapshot();
    expect(c.normalise(raw!, map, "sales").rows).toEqual([{
      platform: "tiktok", level: "ad", externalId: ids.externalIds[0], date: "2026-12-18", hour: null, currency: "USD", attribution: "7d_click_1d_view", isFinal: false, source: "demo",
      metrics: { spend: 24.87, impressions: 3120, reach: 2650, link_clicks: 44, results: 5, conversion_value: 212.5, video_p100: 190, watch_seconds: 9120 }, extras: { ctr: 1.41 },
    }]);
  });
  it("asks for at most 30 days at a time", async () => {
    const raws = await demo([simRow({ ...{ externalId: ids.externalIds[0]! }, date: "2026-10-05" }), simRow({ externalId: ids.externalIds[0]!, date: "2026-12-01" })]).report(await connection("tiktok"), request({ ...ids, since: "2026-10-01", until: "2026-12-18" }));
    const spans = raws.map((r) => { const q = new URL(r.request.url).searchParams; return [q.get("start_date"), q.get("end_date"), (r.response as { data: { list: unknown[] } }).data.list.length]; });
    expect(spans).toEqual([["2026-10-01", "2026-10-30", 1], ["2026-10-31", "2026-11-29", 0], ["2026-11-30", "2026-12-18", 1]]);
  });
  it("asks for Smart+ ads by their own dimension", async () => {
    const smart = definitionOf("tiktok").idFormat("ad", "s", { url: "https://x/smart_plus/ad/create/" } as never);
    const raws = await demo([simRow({ externalId: smart })]).report(await connection("tiktok"), request({ externalIds: [smart, ids.externalIds[0]!] }));
    expect(raws.map((r) => JSON.parse(new URL(r.request.url).searchParams.get("dimensions")!)[0])).toEqual(["ad_id", "ad_id_v2"]);
    expect(raws.flatMap((r) => demo().normalise(r, map, "sales").rows).map((r) => r.externalId)).toEqual([smart]);
  });
  it("splits by age from the audience report, joining the ages TikTok joins", async () => {
    const externalId = ids.externalIds[0]!;
    const c = demo(["25-34", "55-64", "65+"].map((breakdownValue) => simRow({ externalId, breakdownValue, results: 2 })));
    const [raw] = await c.report(await connection("tiktok"), request({ ...ids, breakdown: "age" }));
    expect(raw?.request.url).toContain("report_type=AUDIENCE");
    expect(c.normalise(raw!, map, "sales").breakdowns.map((b) => [b.value, b.metrics.results, b.metrics.impressions])).toEqual([["25-34", 2, 3120], ["55+", 4, 6240]]);
  });
  it.each([["gender", ["female", "unknown"]], ["device", ["ios", "android", "desktop"]], ["country", ["US", "GB"]], ["placement", ["feed", "search"]]])("splits by %s", async (breakdown, values) => {
    const c = demo(values.map((breakdownValue) => simRow({ externalId: ids.externalIds[0]!, breakdownValue })));
    const [raw] = await c.report(await connection("tiktok"), request({ ...ids, breakdown }));
    expect(c.normalise(raw!, map, "sales").breakdowns.map((b) => b.value)).toEqual(values);
  });
  it("gives hours without reach, and a range as reach only", async () => {
    const hourly = demo([simRow({ externalId: ids.externalIds[0]!, hour: 21, date: "2026-12-18" })]);
    const [raw] = await hourly.report(await connection("tiktok"), request({ ...ids, granularity: "hour", until: "2026-12-18" }));
    expect(hourly.normalise(raw!, map, "sales").rows[0]).toMatchObject({ hour: 21, date: "2026-12-18", metrics: { reach: null, results: 5 } });
    const [total] = await demo().report(await connection("tiktok"), request({ ...ids, granularity: "total" }));
    expect(demo().normalise(total!, map, "sales")).toEqual({ rows: [], breakdowns: [], reach: [{ externalId: ids.externalIds[0], level: "ad", reach: 2650, impressions: 3120 }] });
  });
});
