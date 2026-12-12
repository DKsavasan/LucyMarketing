import { GOALS, PLATFORMS, type EntityLevel, type Platform } from "@marketone/core";
import { describe, expect, it } from "vitest";
import { createConnector, definitionOf, demoExternalId, rowsFor, type Connection } from "../src/index.ts";
import type { Phase } from "../src/base/index.ts";
import { backend, connection, launch, publish, request, silent, simRow } from "./fixtures.ts";
import { breakdowns, metricMap, platform, platforms } from "./seeds.ts";

const version = (v: string): string => v.toLowerCase().replace(/^v/, "");
const LEVELS: EntityLevel[] = ["campaign", "group", "ad"];
const PHASES: Phase[] = ["paused", "submitted", "in_review", "learning", "live", "rejected", "ended"];

/** Normalised metrics a platform cannot give in a daily row, with the reason. Anything else that comes out empty is a mistake on one of the two sides. */
const NOT_IN_DAYS: Partial<Record<Platform, string[]>> = {
  // People reached has a call of its own on X, and it is what awareness counts as a result.
  x: ["reach", "awareness results"],
};

it("has a row and a connector for each platform", () => expect(platforms.map((p) => p.key).sort()).toEqual([...PLATFORMS].sort()));

/** Words the seeds leave out on purpose or by omission, each with what it means here. */
const NOT_SEEDED: Partial<Record<Platform, Record<string, string>>> = {
  // An ad past its end keeps the word ACTIVE on Meta. The seeded note says to look at end_time, and the connector does.
  meta: { ACTIVE: "ended" },
  // The seeds list the words for ads and say the other levels share their endings. These two endings only exist on campaigns and ad groups.
  tiktok: { AD_STATUS_ENABLE: "live", AD_STATUS_TIME_DONE: "ended" },
};

describe.each(PLATFORMS)("%s and its seeded rows", (key) => {
  const seeded = platform(key), { config } = definitionOf(key);
  const asAd = (w: string): string => w.replace(/^(CAMPAIGN|ADGROUP)_STATUS_/, "AD_STATUS_");
  /** The plain words the seeds, or a known exception, give for one of the platform's words. */
  const plainOf = (w: string): string[] => [...seeded.statuses.filter((s) => s.word === asAd(w)).map((s) => s.plain), ...[NOT_SEEDED[key]?.[asAd(w)]].filter((x) => x !== undefined)];

  it("agree on the facts", async () => {
    expect(version(config.apiVersion)).toBe(version(seeded.apiVersion));
    expect((await connection(key)).accountId).toMatch(seeded.accountId);
    expect(seeded.hosts.filter((h) => !config.apiHosts.includes(h))).toEqual([]);
    expect(config.defaultAttribution).toBe(seeded.attribution);
  });

  it.each(GOALS)("give every mapped number for %s", async (goal) => {
    const id = demoExternalId(key, "ad", "seeds");
    const c = createConnector(key, "demo", { backend: backend({ performance: async () => [simRow({ externalId: id })] }), ...silent });
    const raws = await c.report(await connection(key), request({ externalIds: [id], goal }));
    const rows = raws.flatMap((r) => c.normalise(r, metricMap, goal).rows);
    expect(rows).toHaveLength(1);
    const { metrics } = rows[0]!;
    const mapped = rowsFor(metricMap, raws[0]!, goal).map((m) => m.targetField).filter((t) => !t.startsWith("extras."));
    const empty = mapped.filter((t) => metrics[t as keyof typeof metrics] === null).filter((t) => !NOT_IN_DAYS[key]?.some((x) => x === t || x === `${goal} ${t}`));
    expect(empty).toEqual([]);
    expect(metrics).toMatchObject({ spend: 24.87, impressions: 3120 });
    if (key !== "x" || goal !== "awareness") expect(metrics.results).toBeGreaterThan(0);
    if (goal === "sales") expect(metrics.conversion_value).toBe(212.5);
  });

  it.each(LEVELS)("use the same status words for a %s", async (level) => {
    const c = createConnector(key, "demo", { backend: backend({ status: async () => PHASES.map((phase) => ({ externalId: demoExternalId(key, level, phase), level, phase, reason: null })) }), ...silent });
    const read = await c.syncStatus(await connection(key), PHASES.map((phase) => ({ level, externalId: demoExternalId(key, level, phase) })));
    expect(read).toHaveLength(PHASES.length);
    expect(read.filter((r) => !plainOf(r.statusWord).includes(r.plainStatus)).map((r) => `${r.statusWord} is ${r.plainStatus} here and ${plainOf(r.statusWord).join() || "missing"} in the seeds`)).toEqual([]);
  });

  it("use the same status words when ads are made, switched on and stopped", async () => {
    const c = createConnector(key, "demo", { backend: backend(), ...silent }), spec = await launch(key, "sales");
    const { results, refs } = await publish(c, spec);
    const made = [...results].filter(([, r]) => r.platformStatus !== null).map(([, r]) => r.platformStatus);
    const all = [{ level: "campaign" as const, externalId: refs.campaign! }, { level: "group" as const, externalId: refs["group:g-1"]! }, { level: "ad" as const, externalId: refs["ad:ad-1"]! }];
    const on = (await c.activate(spec, all)).map((r) => r.platformStatus);
    const parent: Record<EntityLevel, string | null> = { campaign: null, group: refs.campaign!, ad: refs["group:g-1"]! };
    const off = await Promise.all(all.map((e) => c.pause(spec.connection as Connection, { ...e, parentExternalId: parent[e.level] })));
    expect([...new Set([...made, ...on, ...off.map((r) => r.platformStatus)])].filter((w) => plainOf(w ?? "").length === 0)).toEqual([]);
  });

  it("split results by the names the seeds offer", async () => {
    const id = demoExternalId(key, "ad", "seeds");
    const rows = breakdowns.filter((b) => b.platform === key);
    expect(rows.length).toBeGreaterThan(0);
    const c = createConnector(key, "demo", { backend: backend({ performance: async () => [simRow({ externalId: id, breakdownValue: "18-24", hour: null })] }), ...silent });
    for (const b of rows) {
      // The app gets hours from its hourly pull, not as a split.
      const raws = await c.report(await connection(key), request({ externalIds: [id], ...(b.key === "hour" ? { granularity: "hour" as const } : { breakdown: b.key }) }));
      const asked = `${raws[0]?.request.url} ${JSON.stringify(raws[0]?.request.body)}`;
      expect([b.key, b.source.split(/[\s,+]+/).filter((name) => /^\w+$/.test(name) && !asked.includes(name))]).toEqual([b.key, []]);
    }
  });
});
