import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { RuleParams, type Platform } from "@marketone/core";
import { describe, expect, it } from "vitest";
import { createConnector, definitionOf, type LaunchSpec, type RuleRow } from "../src/index.ts";
import { SPECIAL_CATEGORIES as META_CATEGORIES } from "../src/meta/config.ts";
import { SPECIAL_CATEGORIES as TIKTOK_CATEGORIES } from "../src/tiktok/config.ts";
import { ad, connection, launch, media } from "./fixtures.ts";

const seedFile = fileURLToPath(new URL("../../../supabase/seeds/10_platforms.sql", import.meta.url));
const sql = existsSync(seedFile) ? readFileSync(seedFile, "utf8") : "";
const section = (from: string, to: string): string => { const start = sql.indexOf(from); return sql.slice(start, sql.indexOf(to, start)); };

interface SeededRule { key: string; level: RuleRow["level"]; goals?: RuleRow["goal"][]; field: string; params: Record<string, unknown> & { kind: string }; fix: string; severity?: RuleRow["severity"]; message: string; question?: string; from?: string; v: boolean }
/** The platform_rules rows as seeded, one per goal, the way the app loads them. */
const rulesOf = (platform: Platform): RuleRow[] => {
  const list = new RegExp(`\\('${platform}', \\$j\\$(\\[[\\s\\S]*?\\])\\$j\\$\\)`).exec(section("insert into seed_platform_rules values", "drop table seed_platform_rules"))?.[1] ?? "[]";
  return (JSON.parse(list) as SeededRule[]).flatMap((r) => (r.goals ?? [null]).map((goal) => ({
    ruleKey: r.key, level: r.level, goal, kind: r.params.kind, field: r.field, params: r.params, fix: r.fix, severity: r.severity ?? "block", message: r.message, question: r.question ?? null, effectiveFrom: r.from ?? null, verified: r.v,
  })));
};
const categories = [...section("insert into public.special_categories", "on conflict (key)").matchAll(/\('(\w+)', '[^']*', '[^']*',\s*\$j\$([\s\S]*?)\$j\$,\s*\$j\$([\s\S]*?)\$j\$/g)]
  .map((m) => ({ key: m[1]!, limits: JSON.parse(m[2]!) as Partial<Record<Platform, { allowed?: boolean }>>, values: JSON.parse(m[3]!) as Partial<Record<Platform, { campaign?: Record<string, unknown>; creative?: Record<string, unknown> }>> }));

const PLATFORMS: Platform[] = ["meta", "tiktok", "snapchat", "reddit", "x"];

describe("seeded rules", () => {
  it.each(PLATFORMS)("%s rows are read whole, with nothing in params left out", (platform) => {
    const rules = rulesOf(platform);
    expect(rules.length).toBeGreaterThan(10);
    for (const r of rules) expect({ key: r.ruleKey, ...RuleParams.parse(r.params) }).toMatchObject({ key: r.ruleKey, ...r.params });
  });

  /** The broken rules of one kind, for a launch that is otherwise the same every time. */
  const broken = async (platform: Platform, key: string, change: (s: LaunchSpec) => LaunchSpec, rate?: (from: string, to: string) => number | null) =>
    createConnector(platform, "live", rate ? { rate } : {}).validate(change(await launch(platform, "traffic", { advertiserLegalName: null })), rulesOf(platform)).filter((i) => i.ruleKey === key);
  const shownIn = (...countries: string[]) => (s: LaunchSpec): LaunchSpec => ({ ...s, groups: s.groups.map((g) => ({ ...g, targeting: { ...g.targeting, countries } })) });
  const paying = (currency: string, dailyBudget: number) => (s: LaunchSpec): LaunchSpec => ({ ...s, connection: { ...s.connection, currency }, groups: s.groups.map((g) => ({ ...g, dailyBudget })) });

  it("asks who pays for a Meta ad only where the EU can see it", async () => {
    expect(await broken("meta", "eu_payer_name", shownIn("US", "TR"))).toEqual([]);
    expect(await broken("meta", "eu_payer_name", shownIn("US", "DE"))).toMatchObject([{ field: "campaign.advertiserLegalName", severity: "block" }]);
  });
  it.each([["USD", 20], ["EUR", 20], ["TRY", 200], ["JPY", 2000]])("holds a %s TikTok account to TikTok's own minimum", async (currency, least) => {
    const rate = () => 999;
    expect(await broken("tiktok", "min_daily_budget", paying(currency, least), rate)).toEqual([]);
    expect(await broken("tiktok", "min_daily_budget", paying(currency, least - 1), rate)).toMatchObject([{ groupId: "g-1", limit: least, actual: least - 1, severity: "block" }]);
  });
  it("converts a minimum in dollars for an account in another currency, and says so without a rate", async () => {
    const rate = (from: string, to: string) => (from === "USD" && to === "TRY" ? 40 : null);
    expect(await broken("meta", "min_daily_budget", paying("TRY", 39), rate)).toMatchObject([{ limit: 40, severity: "block" }]);
    expect(await broken("meta", "min_daily_budget", paying("TRY", 40), rate)).toEqual([]);
    expect(await broken("meta", "min_daily_budget", paying("TRY", 40))).toMatchObject([{ severity: "warn", params: { unconverted: true } }]);
  });
  it("counts the cards of a carousel, not the files", async () => {
    const cards = (n: number) => (s: LaunchSpec): LaunchSpec => {
      const files = Array.from({ length: n }, (_, i) => (["1:1", "4:5", "9:16"] as const).map((aspect) => media("image", aspect, { assetId: `${i}-${aspect}` }))).flat();
      return { ...s, groups: s.groups.map((g) => ({ ...g, ads: [ad("ad-1", { format: "carousel", media: files })] })) };
    };
    for (const platform of ["meta", "tiktok", "reddit"] as const) {
      expect(await broken(platform, "carousel_cards", cards(3))).toEqual([]);
      expect(await broken(platform, "carousel_cards", cards(1))).toMatchObject([{ adId: "ad-1", actual: 1, limit: 2 }]);
    }
    expect(await broken("reddit", "carousel_cards", cards(7))).toMatchObject([{ actual: 7, limit: 6 }]);
    expect(await broken("meta", "carousel_cards", (s) => s)).toEqual([]);
  });
});

describe("seeded special categories", () => {
  const words = (values: Record<string, unknown> | undefined): unknown[] => Object.values(values ?? {}).flat();
  it.each([["meta", META_CATEGORIES], ["tiktok", TIKTOK_CATEGORIES]] as const)("%s declares each one in the seeded words, and knows every category it runs", (platform, own) => {
    expect(categories).toHaveLength(7);
    const run = categories.filter((c) => c.limits[platform]?.allowed !== false);
    expect(Object.keys(own).sort()).toEqual(run.map((c) => c.key).sort());
    for (const c of run) expect([c.key, ...own[c.key]!]).toEqual([c.key, ...words(c.values[platform]?.campaign)]);
  });
  it("go into the Meta campaign, and into the creative where the row says so", async () => {
    for (const c of categories) {
      const steps = definitionOf("meta").buildRequests(await launch("meta", "traffic", { specialCategories: [c.key], connection: await connection("meta") }));
      expect(steps[0]!.body).toMatchObject(c.values.meta?.campaign ?? { special_ad_categories: [] });
      for (const s of steps.filter((x) => x.kind === "creative")) expect(s.body).toMatchObject(c.values.meta?.creative ?? {});
    }
  });
});
