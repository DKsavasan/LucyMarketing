import { describe, expect, it } from "vitest";
import type { InsightDraft } from "@marketone/core";
import { changesWords, placeWords } from "@/components/results/words.ts";
import { parseResults, resultsHref } from "@/lib/results-params.ts";
import { changeBudget } from "@/server/results/budget-math.ts";
import { csvCell, csvName, csvStream } from "@/server/results/csv.ts";
import { firstOpenDay, isFinal, reachWindow, windowsFor } from "@/server/results/ranges.ts";
import { silentHours } from "@/server/results/silence.ts";
import { narrowTargeting } from "@/server/results/split.ts";
import { ago, attributionText } from "@/server/results/view-freshness.ts";
import { checkWording } from "@/server/results/wording.ts";

describe("the results address", () => {
  it("survives a round trip and drops anything malformed", () => {
    const id = "3c8f3b1e-5d0c-4c62-9a39-0d7ce1f6a001";
    const s = parseResults(new URLSearchParams(`platform=meta&campaign=${id}&range=last_7&compare=true&sort=-spend`));
    expect(parseResults(new URL(resultsHref(s), "http://x"))).toEqual(s);
    expect(parseResults({ platform: "myspace", campaign: "1 or 1=1", range: "ever", table: "users" })).toMatchObject({ platform: null, campaign: null, range: "last_30", table: null });
  });
  it("puts custom days the right way round and ignores half a range", () => {
    expect(parseResults({ range: "custom", from: "2026-03-10", to: "2026-03-01" })).toMatchObject({ from: "2026-03-01", to: "2026-03-10" });
    expect(parseResults({ range: "custom", from: "2026-03-10" })).toMatchObject({ range: "last_30", from: null });
  });
});

describe("budget changes", () => {
  const rows = [{ groupId: "a", platform: "meta" as const, daily: 10 }, { groupId: "b", platform: "meta" as const, daily: 20.01 }, { groupId: "a", platform: "tiktok" as const, daily: 5 }];
  it("shares a change out in whole cents that add up", () => {
    const out = changeBudget(rows, { platform: "meta", delta: -3.33, currency: "GBP" })!;
    expect(out.reduce((s, c) => s + c.from - c.to, 0)).toBeCloseTo(3.33, 9);
    for (const c of out) expect(Math.round(c.to * 100)).toBeCloseTo(c.to * 100, 6);
  });
  it("never goes below the platform's minimum", () => {
    expect(changeBudget(rows, { platform: "meta", delta: -28, currency: "GBP", minPerGroup: 5 })).toBeNull();
    for (const c of changeBudget(rows, { platform: "meta", delta: -18, currency: "GBP", minPerGroup: 5 })!) expect(c.to).toBeGreaterThanOrEqual(5);
    expect(changeBudget(rows, { platform: "x", delta: 5, currency: "GBP" })).toBeNull();
  });
  it("knows currencies without cents", () => { for (const c of changeBudget([{ groupId: "a", platform: "meta", daily: 1000 }, { groupId: "b", platform: "meta", daily: 501 }], { platform: "meta", delta: -101, currency: "JPY" })!) expect(Number.isInteger(c.to)).toBe(true); });
});

describe("CSV", () => {
  it("never lets a cell run as a formula", () => {
    for (const bad of ["=1+1", "+44 20", "-2+3", "@SUM(A1)", "\t=1", " =cmd|' /C calc'!A0", "＝1+1", "|calc"]) expect(csvCell(bad).replace(/^"/, "").startsWith("'")).toBe(true);
    expect(csvCell('Say "hi", now')).toBe('"Say ""hi"", now"');
    expect(csvCell(-2.5)).toBe("-2.5");
    expect(csvCell(null)).toBe("");
    expect(csvCell(Number.NaN)).toBe("");
  });
  it("streams every row, with the mark Excel needs", async () => {
    const bytes = new Uint8Array(await new Response(csvStream(Array.from({ length: 450 }, (_, i) => [i, "é"]))).arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes).trim().split("\r\n")).toHaveLength(450);
    expect(csvName(['Café "x"/../y', "ads"])).toBe("cafe-x..y-ads.csv");
  });
});

describe("dates", () => {
  it("covers a period in pieces without gaps or overlaps", () => {
    const pieces = windowsFor("2026-01-01", "2026-03-31", 30), days = pieces.reduce((s, w) => s + (Date.parse(w.until) - Date.parse(w.since)) / 86_400_000 + 1, 0);
    expect(pieces).toHaveLength(3);
    expect(days).toBe(90);
    expect(pieces[0]).toEqual({ since: "2026-03-02", until: "2026-03-31" });
    expect(windowsFor("2026-02-02", "2026-02-01", 30)).toEqual([]);
  });
  it("closes a day in the ad account's own time zone", () => {
    const now = new Date("2026-03-10T02:00:00Z");
    expect(firstOpenDay(now, "America/Los_Angeles", 3)).toBe("2026-03-06");
    expect(isFinal("2026-03-05", now, "America/Los_Angeles", 3)).toBe(true);
    expect(isFinal("2026-03-06", now, "America/Los_Angeles", 3)).toBe(false);
    expect(reachWindow("month", "2026-03-10", "2026-01-01")).toEqual({ since: "2026-03-01", until: "2026-03-10" });
  });
  it("says how long ago in words", () => { expect(ago(0)).toBe("just now"); expect(ago(12)).toContain("12 minutes"); expect(ago(180)).toContain("3 hours"); });
});

describe("a broken pixel", () => {
  const hour = (n: number, link_clicks: number, results: number) => ({ date: `2026-03-0${1 + Math.floor(n / 24)}`, hour: n % 24, link_clicks, results });
  it("is only reported when results should have come in", () => {
    const good = Array.from({ length: 24 }, (_, n) => hour(n, 20, 2));
    expect(silentHours([...good, ...Array.from({ length: 12 }, (_, n) => hour(24 + n, 20, 0))])).toBe(12);
    expect(silentHours([...good, hour(24, 20, 0)])).toBeNull();
    expect(silentHours([...good, ...Array.from({ length: 12 }, (_, n) => hour(24 + n, 0, 0))])).toBeNull();
    expect(silentHours(Array.from({ length: 24 }, (_, n) => hour(n, 20, 0)))).toBeNull();
    // One sale after two clicks is luck, not a rate to measure the next days against
    expect(silentHours([hour(0, 2, 1), ...Array.from({ length: 23 }, (_, n) => hour(n + 1, 2, 0))])).toBeNull();
  });
});

describe("the wording of a finding", () => {
  const draft: InsightDraft = { kind: "weak_ad", severity: "warn", what: "Ad 2 costs £12.50 per lead.", why: "The others cost £3.10.", moneyAtStake: 9, actionLabel: "Switch it off", action: null, evidence: [{ label: "Leads", value: "20" }], dedupeKey: "k" };
  it("is kept when every number is one the app worked out", () => {
    expect(checkWording(draft, { what: "Ad 2 is expensive at £12.50 a lead.", why: "Your other ads bring leads for £3.10.", actionLabel: "Turn it off" })).toEqual({ what: "Ad 2 is expensive at £12.50 a lead.", why: "Your other ads bring leads for £3.10.", actionLabel: "Turn it off" });
  });
  it.each([["a changed number", "Ad 2 costs £13 a lead."], ["an invented number", "Ad 2 costs £12.50, 4x too much."], ["a dropped number", "Ad 2 is expensive."], ["nothing", " "]])("falls back on %s", (_, what) => {
    expect(checkWording(draft, { what, why: draft.why, actionLabel: draft.actionLabel }).what).toBe(draft.what);
  });
});

describe("small helpers", () => {
  it("narrows an audience only to what platforms can target", () => {
    const t = { countries: ["GB"], cities: [], ageMin: 18, ageMax: 65, genders: [], languages: [], interests: [], keywords: [], communities: [], broad: true };
    expect(narrowTargeting(t, { age: "25-34", gender: "female" })).toMatchObject({ ageMin: 25, ageMax: 34, genders: ["female"] });
    expect(narrowTargeting(t, { age: "65+" })).toMatchObject({ ageMin: 65, ageMax: 65 });
    expect(narrowTargeting(t, { gender: "unknown" })).toBeNull();
    expect(narrowTargeting(t, { placement: "feed" })).toBeNull();
  });
  it("does not count a change that was taken back", () => {
    const list = (...statuses: ("applied" | "undone")[]) => statuses.map((status) => ({ status }));
    expect(changesWords(list("applied"))).toBe("1 change made lately");
    expect(changesWords(list("applied", "undone", "applied"))).toBe("2 changes made lately");
    expect(changesWords(list("undone"))).toBe("1 change undone");
  });
  it("only calls buyers real when the results are", () => {
    const say = (source: "demo" | "live", said: number | null, came: number | null, state: "good" | "early" = "good") => Object.values(placeWords({ judge: said === null ? null : { score: 4.1, rank: said }, real: { rank: came, of: 5, costPerResult: 27 } } as never, { source, verdict: { state } } as never)).join(" ");
    const cases = [[2, 1], [1, 1], [1, null], [null, null], [1, 1, "early"]] as const;
    for (const [said, came, state] of cases) { expect(say("demo", said, came, state)).not.toMatch(/real/i); expect(say("demo", said, came, state)).toMatch(/simulat/i); expect(say("live", said, came, state)).not.toMatch(/simulat/i); }
    expect(say("demo", 2, 1)).toBe("The panel put it 2nd of 5. Simulated buyers put it 1st. Simulated buyers 5");
    expect(say("live", 2, 1)).toBe("The panel put it 2nd of 5. Real buyers put it 1st. Real buyers 5");
  });
  it("never shows an attribution setting it cannot put into words", () => { expect(attributionText(null)).toBeNull(); });
});
