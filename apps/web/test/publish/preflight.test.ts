import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { AdCopy, graphemeLength, type AdFormat, type Goal, type Platform } from "@marketone/core";
import type { Row } from "@marketone/core/db";
import { createConnector, type DemoBackend, type RuleRow } from "@marketone/connectors";
import { decide, LEAVE_ADS, LEAVE_OUT, RAISE, readAnswer, type Makers } from "@/server/publish/decide.ts";
import { fitMinimums, shareOut } from "@/server/publish/budgets.ts";
import { shares } from "@/server/publish/entities.ts";
import { appIdsIn, taggedLink } from "@/server/publish/links.ts";
import type { LaunchData, PlatformSetup } from "@/server/publish/launch.ts";
import { mask } from "@/server/publish/mask.ts";
import { platformStatusFrom } from "@/server/publish/follow.ts";

const rule = (ruleKey: string, field: string, params: Record<string, unknown> & { kind: string }, fix: string, over: Partial<RuleRow> = {}): RuleRow =>
  ({ ruleKey, level: "ad", goal: null, kind: params.kind, field, params, fix, severity: "block", message: `${ruleKey} broken`, question: null, effectiveFrom: null, verified: true, ...over });
const NAMES: Record<Platform, string> = { meta: "Meta", tiktok: "TikTok", snapchat: "Snapchat", reddit: "Reddit", x: "X" };
const makers: Makers = { shorten: vi.fn(async (i: { text: string; limit: number }) => i.text.slice(0, i.limit).split(" ").slice(0, -1).join(" ")), crop: vi.fn(async () => null) };

interface Setup { platform: Platform; rules?: RuleRow[]; currency?: string; status?: string | null; formats?: AdFormat[] }
function launch(o: { setups: Setup[]; ads?: number; body?: string; headline?: string; daily?: Partial<Record<Platform, number>>; age?: [number, number]; countries?: string[]; link?: string | null; rates?: Record<string, number>; special?: string[] | null; legal?: string | null; groups?: number; aspect?: string; goal?: Goal }): LaunchData {
  const groups = Array.from({ length: o.groups ?? 1 }, (_, i) => ({
    row: { id: `group-${i + 1}`, name: `Audience ${i + 1}` } as Row<"audience_groups">,
    targeting: { countries: o.countries ?? ["US"], cities: [], ageMin: o.age?.[0] ?? 25, ageMax: o.age?.[1] ?? 44, genders: ["all" as const], languages: [], interests: [], keywords: [], communities: [], broad: true },
  }));
  const copy = AdCopy.parse({ platforms: Object.fromEntries(o.setups.map((s) => [s.platform, { headline: o.headline ?? "A bowl", body: o.body ?? "Made by hand", button: "SHOP_NOW" }])), overlay: { headline: "A bowl" } });
  const ads = groups.flatMap(({ row }) => Array.from({ length: o.ads ?? 1 }, (_, i) => ({ id: randomUUID(), name: `Ad ${i + 1}`, group_id: row.id, format: "image", status: "approved", copy: structuredClone(copy), ai_generated: true }) as unknown as Row<"ads">));
  const assets = new Map(ads.map((a) => [a.id, [{ id: randomUUID(), kind: "image", aspect: o.aspect ?? "1:1", position: 0, width: 1080, height: 1080, mime: "image/jpeg", storage_path: "a/b.jpg", params: {}, duration_seconds: null } as unknown as Row<"assets">]]));
  const setups = o.setups.map((s): PlatformSetup => ({
    platform: s.platform, name: NAMES[s.platform], row: {} as Row<"platforms">, saved: { formats: s.formats ?? ["image"], objective: "" } as unknown as Row<"campaign_platforms">, mode: "demo", connectionStatus: s.status === undefined ? "connected" : s.status, rules: s.rules ?? [],
    connection: s.status === null ? null : { id: "c", workspaceId: "w", platform: s.platform, mode: "demo", accountId: "1", accountName: "Account", currency: s.currency ?? "USD", timezone: "UTC", pixelId: "1", pixelStatus: "active", profileId: "1", profileName: null, extra: {}, scopes: [], connectionExpiresAt: null },
    mapping: { objective: "SALES", optimization: "", billingEvent: null, resultEvent: null, needsPixel: true, needsApp: false, params: {} },
  }));
  return {
    workspace: {} as Row<"workspaces">, brand: { name: "Corner Pottery", card: null } as unknown as Row<"brands">, groups, ads, assets, setups, rates: { USD: 1, ...o.rates }, now: new Date("2026-12-12T10:00:00Z"),
    campaign: { id: "campaign-1", name: "Spring bowls", goal: o.goal ?? "sales", currency: "USD", starts_on: null, ends_on: null, advanced: {} } as unknown as Row<"campaigns">,
    budgets: groups.flatMap(({ row }) => o.setups.map((s) => ({ groupId: row.id, platform: s.platform, daily: o.daily?.[s.platform] ?? 50 }))),
    specialKeys: o.special === undefined ? [] : o.special, special: [{ key: "housing", label: "Housing", description: "Homes", platform_values: { meta: { campaign: { special_ad_categories: ["HOUSING"] } } }, limits: {} } as unknown as Row<"special_categories">],
    appIds: { ios: null, android: null }, landingUrl: o.link === undefined ? "https://shop.example/bowls" : o.link, legalName: o.legal ?? null,
  };
}
const run = (data: LaunchData, answers: Record<string, string> = {}, made: { key: string; value: string }[] = []) => decide(data, { answers, made }, makers);
const FLOOR = (min: number, by?: Record<string, number>) => rule("min", "group.dailyBudget", { kind: "min_value", min, currency: "USD", ...(by ? { by_currency: by } : {}) }, "raise_budget", { level: "group" });

describe("the check before publishing", () => {
  it("fixes text, age and emoji by itself and says so in plain words", async () => {
    const data = launch({
      ads: 2, body: "Thrown by hand in our studio and glazed twice 🎉 so it lasts for years in a busy kitchen", age: [27, 41],
      setups: [{ platform: "tiktok", rules: [
        rule("emoji", "copy.body", { kind: "forbid_pattern", pattern: "\\p{Extended_Pictographic}", what: "emoji" }, "strip"), rule("length", "copy.body", { kind: "max_length", max: 40 }, "shorten"),
        rule("age", "targeting.age", { kind: "age_bracket", brackets: [[18, 24], [25, 44], [45, 65]] }, "nearest_bracket", { level: "group" }),
      ] }],
    });
    const { state, specs } = await run(data);
    expect(state.questions).toEqual([]);
    const ads = specs[0]!.groups[0]!.ads;
    for (const a of ads) { const body = a.copy.platforms.tiktok!.body; expect(graphemeLength(body)).toBeLessThanOrEqual(40); expect(body).not.toMatch(/\p{Extended_Pictographic}/u); }
    expect([specs[0]!.groups[0]!.targeting.ageMin, specs[0]!.groups[0]!.targeting.ageMax]).toEqual([25, 44]);
    expect(state.fixes.map((f) => [f.kind, f.ads.length])).toEqual(expect.arrayContaining([["strip", 2], ["shorten", 2], ["nearest_bracket", 0]]));
    expect(state.fixes.find((f) => f.kind === "shorten")!.label).toBe("Shortened the text to fit TikTok's limit of 40 characters.");
    for (const f of state.fixes) expect(f.label).not.toMatch(/this platform/);
    expect(data.ads[0]!.copy).toMatchObject({ platforms: { tiktok: { body: expect.stringContaining("🎉") } } });
    expect(state.checkMs).toBeLessThan(100);

    vi.mocked(makers.shorten).mockClear();
    const again = await run(data, {}, state.made);
    expect(makers.shorten).not.toHaveBeenCalled();
    expect(again.specs[0]!.groups).toEqual(specs[0]!.groups);
  });

  it("falls back to a clean cut when the writing model does not answer", async () => {
    const { specs, state } = await decide(launch({ headline: "A bowl that is thrown by hand in our own studio", setups: [{ platform: "snapchat", rules: [rule("h", "copy.headline", { kind: "max_length", max: 34 }, "shorten")] }] }), { answers: {}, made: [] }, { ...makers, shorten: async () => { throw new Error("down"); } });
    const headline = specs[0]!.groups[0]!.ads[0]!.copy.platforms.snapchat!.headline;
    expect(graphemeLength(headline)).toBeLessThanOrEqual(34);
    expect(headline.length).toBeGreaterThan(15);
    expect(state.questions).toEqual([]);
  });

  it("raises a budget to the minimum only out of the approved total", async () => {
    const { state, specs } = await run(launch({ setups: [{ platform: "meta", rules: [FLOOR(1)] }, { platform: "tiktok", rules: [FLOOR(20)] }], daily: { meta: 60, tiktok: 12 }, groups: 2 }));
    expect(state.questions).toEqual([]);
    expect(state.dailyTotal).toBe(state.approvedDailyTotal);
    expect(specs.find((s) => s.platform === "tiktok")!.groups.map((g) => g.dailyBudget)).toEqual([20, 20]);
    expect(specs.find((s) => s.platform === "meta")!.groups.map((g) => g.dailyBudget)).toEqual([52, 52]);
    expect(state.fixes[0]!.label).toMatch(/from \$12.* to \$20.*the total stays the same/);
  });

  it("asks once when the approved total is too small, and never spends more without a yes", async () => {
    const data = launch({ setups: [{ platform: "meta", rules: [FLOOR(5)] }, { platform: "tiktok", rules: [FLOOR(20)] }], daily: { meta: 6, tiktok: 6 }, groups: 2 });
    const first = await run(data);
    expect(first.state.questions).toHaveLength(1);
    expect(first.state.dailyTotal).toBe(24);
    const q = first.state.questions[0]!;
    expect(q.text).toMatch(/TikTok needs at least \$20/);
    expect(q.options.map((o) => o.value)).toEqual([RAISE, LEAVE_OUT]);
    const raised = await run(data, { [q.id]: RAISE });
    expect([raised.state.questions.length, raised.state.dailyTotal]).toEqual([0, 52]);
    const left = await run(data, { [q.id]: LEAVE_OUT });
    expect([left.state.questions.length, left.state.dailyTotal, left.state.platforms.map((p) => p.platform).join()]).toEqual([0, 24, "meta"]);
  });

  it("uses a platform's own minimum for the account's currency and converts the rest", async () => {
    const data = launch({ setups: [{ platform: "tiktok", currency: "GBP", rules: [FLOOR(20, { GBP: 20 })] }, { platform: "meta", rules: [] }], daily: { tiktok: 22, meta: 100 }, rates: { GBP: 0.8 } });
    const { state, specs } = await run(data);
    expect(state.platforms.find((p) => p.platform === "tiktok")!.dailyBudget).toBe(25);
    expect(specs.find((s) => s.platform === "tiktok")!.groups[0]!.dailyBudget).toBe(20);
  });

  it("splits an audience with more ads than the platform takes, and shares its budget", async () => {
    const { specs, state } = await run(launch({ ads: 5, setups: [{ platform: "tiktok", rules: [rule("count", "group.adCount", { kind: "max_count", max: 2 }, "split_group", { level: "group" })] }], daily: { tiktok: 90 } }));
    expect(specs[0]!.groups.map((g) => [g.groupId, g.ads.length, g.dailyBudget])).toEqual([["group-1", 2, 30], ["group-1#2", 2, 30], ["group-1#3", 1, 30]]);
    expect(state.fixes.some((f) => f.kind === "split_group")).toBe(true);
  });

  it("turns everything else into one question per problem, whatever number of ads has it", async () => {
    const data = launch({ ads: 4, headline: "LOUD BOWL", setups: [{ platform: "snapchat", rules: [rule("caps", "copy.headline", { kind: "forbid_pattern", pattern: "^[^a-z]+$", what: "all capitals" }, "ask", { question: "Can we write it in normal letters?" })] }, { platform: "meta" }] });
    (data.ads[3]!.copy as unknown as AdCopy).platforms.snapchat!.headline = "A quiet bowl";
    const { state } = await run(data);
    expect(state.questions).toHaveLength(1);
    const q = state.questions[0]!;
    expect([q.ads.length, q.options.map((o) => o.value)]).toEqual([3, [LEAVE_ADS, LEAVE_OUT]]);
    const after = await run(data, { [q.id]: readAnswer(q, LEAVE_ADS) });
    expect([after.state.questions.length, after.specs.find((s) => s.platform === "snapchat")!.groups[0]!.ads.length, after.specs.find((s) => s.platform === "meta")!.groups[0]!.ads.length]).toEqual([0, 1, 4]);
  });

  it("asks for a link once for every platform and checks what was typed", async () => {
    const needs = rule("link", "ad.link", { kind: "required" }, "ask", { question: "Where should people land?" });
    const data = launch({ link: null, setups: [{ platform: "meta", rules: [needs] }, { platform: "reddit", rules: [needs] }] });
    const { state } = await run(data);
    expect(state.questions).toHaveLength(1);
    const q = state.questions[0]!;
    expect(() => readAnswer(q, "javascript:alert(1)")).toThrow();
    const value = readAnswer(q, "shop.example/new");
    expect(value).toBe("https://shop.example/new");
    const after = await run(data, { [q.id]: value });
    expect(after.state.questions).toEqual([]);
    for (const s of after.specs) { const url = new URL(s.groups[0]!.ads[0]!.link); expect([url.searchParams.get("utm_source"), url.searchParams.get("utm_medium"), url.pathname]).toEqual([s.platform, "paid", "/new"]); }
  });

  it("asks where the ads run once for every platform, right there, and takes countries only", async () => {
    const needs = rule("country_needed", "targeting.countries", { kind: "min_count", min: 1 }, "ask", { level: "group", question: "Which countries should these ads run in?" });
    const data = launch({ countries: [], groups: 2, setups: [{ platform: "meta", rules: [needs] }, { platform: "reddit", rules: [needs] }] });
    data.workspace = { settings: { country: "GB" } } as unknown as LaunchData["workspace"];
    const { state } = await run(data), q = state.questions[0]!;
    expect(state.questions).toHaveLength(1);
    // It is settled on the page itself: the plan of a campaign with finished ads no longer takes a new audience
    expect(q).toMatchObject({ id: "meta|targeting.countries", text: "Which countries should these ads run in?", href: null, options: [], input: { kind: "countries", suggested: ["GB"] } });
    expect(readAnswer(q, "GB, IE,GB")).toBe("GB,IE");
    for (const wrong of ["Britain", "gb", "GB;US"]) expect(() => readAnswer(q, wrong), wrong).toThrow("Pick countries from the list.");
    data.groups[0]!.targeting.countries = ["GB"];
    expect((await run(data)).state.questions[0]!.detail).toBe("Audience 2 has none yet, and nobody sees an ad without one.");
  });

  it("handles a missing connection, a broken one and an unanswered category", async () => {
    const { state } = await run(launch({ special: null, setups: [{ platform: "meta" }, { platform: "tiktok", status: null }, { platform: "reddit", status: "expired" }] }));
    expect(state.questions.map((q) => q.id).sort()).toEqual(["meta|campaign.specialCategories", "reddit|connect", "tiktok|connect"]);
    const q = state.questions.find((x) => x.platform === "tiktok")!;
    expect(q).toMatchObject({ text: "TikTok is not connected yet. Connect it, or leave it out?", detail: "It is a sample account for trying things out. You need no password, and no real money is spent.", options: [{ value: "leave_out" }] });
    // The way back to this campaign
    expect(q.href?.to).toMatch(/^\/connections\?campaign=.+/);
  });
  it("offers only to connect when there is no other platform to fall back on", async () => {
    const { state } = await run(launch({ setups: [{ platform: "meta", status: null }] }));
    expect(state.questions).toMatchObject([{ id: "meta|connect", text: "Meta is not connected yet. Connect it to publish this campaign.", options: [] }]);
    expect(state.notes).toEqual([]);
    expect(state.approvedDailyTotal).toBeGreaterThan(0);
  });

  it("counts a rule for some countries only where the ads are shown", async () => {
    const payer = rule("payer", "campaign.advertiserLegalName", { kind: "required", countries: ["DE"] }, "use_default", { level: "campaign" });
    expect((await run(launch({ setups: [{ platform: "meta", rules: [payer] }] }))).state.questions).toEqual([]);
    expect((await run(launch({ countries: ["DE"], setups: [{ platform: "meta", rules: [payer] }] }))).state.questions[0]!.input?.kind).toBe("text");
  });

  it("marks a regulated product where the platform asks for it, whatever level that is on", async () => {
    const data = launch({ special: ["alcohol"], setups: [{ platform: "snapchat" }, { platform: "meta" }] });
    data.special = [{ key: "alcohol", label: "Alcohol", description: "", platform_values: { meta: {}, snapchat: { group: { targeting: { regulated_content: true } } } }, limits: {} } as unknown as Row<"special_categories">];
    const { specs } = await run(data);
    expect(specs.map((s) => [s.platform, s.specialCategories])).toEqual([["snapchat", ["alcohol"]], ["meta", []]]);
    const groups = createConnector("snapchat", "demo", { backend: {} as DemoBackend }).buildRequests(specs[0]!).filter((r) => r.kind === "group");
    expect(groups.length).toBeGreaterThan(0);
    for (const g of groups) expect(JSON.stringify(g.body)).toContain('"regulated_content":true');
  });

  it("leaves out a platform that does not take the kind of business, or not in that country", async () => {
    const category = (limits: object) => [{ key: "politics", label: "Politics", description: "", platform_values: { meta: { campaign: { special_ad_categories: ["ISSUES_ELECTIONS_POLITICS"] } }, tiktok: {} }, limits } as unknown as Row<"special_categories">];
    const data = launch({ special: ["politics"], countries: ["US", "DE"], setups: [{ platform: "meta" }, { platform: "tiktok" }] });
    data.special = category({ tiktok: { allowed: false }, meta: { allowed: true, approval: "Meta has to confirm who you are first." } });
    const { state, specs } = await run(data);
    expect(state.questions.map((q) => [q.id, q.options.map((o) => o.value)])).toEqual([["tiktok|category.politics", [LEAVE_OUT]]]);
    expect(state.notes).toContainEqual({ platform: "meta", text: "Meta has to confirm who you are first." });
    // Even if a launch got this far, the connector stops instead of sending the ads undeclared
    expect(() => createConnector("tiktok", "demo", { backend: {} as DemoBackend }).buildRequests(specs.find((s) => s.platform === "tiktok")!)).toThrow(/declare/);
    const left = await run(data, { "tiktok|category.politics": LEAVE_OUT });
    expect([left.state.questions, left.state.platforms.map((p) => p.platform)]).toEqual([[], ["meta"]]);
    data.special = category({ meta: { allowed: true, banned_countries: ["DE"] }, tiktok: {} });
    expect((await run(data)).state.questions[0]!.text).toBe("Meta does not run ads about politics in Germany. Leave Meta out?");
  });

  it("makes a missing shape with the renderer, once", async () => {
    const shape = rule("shape", "media.aspect", { kind: "aspect", allowed: ["9:16"], preferred: "9:16" }, "crop", { level: "asset" });
    const data = launch({ aspect: "1:1", setups: [{ platform: "snapchat", rules: [shape] }] });
    const crop = vi.fn(async (i: { data: LaunchData; adId: string; aspect: string }) => { i.data.assets.set(i.adId, [...i.data.assets.get(i.adId)!, { ...i.data.assets.get(i.adId)![0]!, id: "made", aspect: i.aspect }]); return "made"; });
    const { state, specs } = await decide(data, { answers: {}, made: [] }, { ...makers, crop });
    expect(crop).toHaveBeenCalledTimes(1);
    expect(state.questions).toEqual([]);
    expect(specs[0]!.groups[0]!.ads[0]!.media.map((m) => m.aspect)).toEqual(["9:16"]);
    expect(state.fixes[0]!.label).toBe("Made a 9:16 version of the picture for Snapchat.");
  });
  it("sends the picture of an ad whose video could not be finished", async () => {
    const data = launch({ aspect: "9:16", setups: [{ platform: "snapchat", formats: ["video"] }] });
    data.ads[0]!.format = "video";
    const ad = (await run(data)).specs[0]!.groups[0]!.ads[0]!;
    expect(ad.format).toBe("image");
    expect(ad.media.map((m) => [m.kind, m.aspect])).toEqual([["image", "9:16"]]);
    const picture = data.assets.get(data.ads[0]!.id)![0]!;
    data.assets.set(data.ads[0]!.id, [picture, { ...picture, id: "film", kind: "video", mime: "video/mp4" }]);
    const finished = (await run(data)).specs[0]!.groups[0]!.ads[0]!;
    expect([finished.format, finished.media.map((m) => m.kind)]).toEqual(["video", ["video"]]);
  });
});

describe("the small parts", () => {
  it("tags links without losing what was there", () => {
    const url = new URL(taggedLink("http://shop.example/a?size=2#top", { platform: "x", campaignId: "c", campaignName: "Spring Bowls", groupId: "g", adId: "a" }));
    expect([url.protocol, url.hash, url.searchParams.get("size"), url.searchParams.get("utm_campaign"), url.searchParams.get("utm_content")]).toEqual(["https:", "#top", "2", "spring-bowls", "a"]);
  });
  it("finds store links", () => expect(appIdsIn(["https://apps.apple.com/us/app/bowls/id123456789", "https://play.google.com/store/apps/details?id=com.bowls.app&hl=en"])).toEqual({ ios: "123456789", android: "com.bowls.app" }));
  it("keeps totals exact", () => {
    expect(shares([1, 1, 1], 3, 100, "USD")).toEqual([33.34, 33.33, 33.33]);
    const fit = fitMinimums([{ groupId: "a", platform: "meta", daily: 33.33, min: 1 }, { groupId: "b", platform: "tiktok", daily: 7.77, min: 20 }], "USD");
    expect(fit.rows.reduce((s, r) => s + r.daily, 0)).toBeCloseTo(41.1, 6);
    expect(shareOut([{ groupId: "a", platform: "meta", daily: 10, min: 0 }, { groupId: "b", platform: "x", daily: 5, min: 0 }], ["x"], "USD")).toEqual([{ groupId: "a", platform: "meta", daily: 15, min: 0 }]);
  });
  it("hides secrets in what is stored and shown", () => {
    expect(mask({ access_token: "abc", name: "Bowl", file: "http://x/storage/v1/object/sign/a.jpg?token=eyJabc.def&w=1" })).toEqual({ access_token: "hidden", name: "Bowl", file: "http://x/storage/v1/object/sign/a.jpg?token=hidden&w=1" });
  });
  it("reads a platform's state from its ads", () => {
    expect([["live", "rejected"], ["in_review", "rejected"], ["rejected"], ["paused", "rejected"], ["ended"]].map((s) => platformStatusFrom(s as never))).toEqual(["live", "in_review", "failed", "paused", "ended"]);
  });
});
