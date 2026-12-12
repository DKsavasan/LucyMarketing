import type { EntityLevel, Platform, ReportRequest } from "@marketone/core";
import type { SimRow } from "@marketone/connectors";
import { referencesFor, type References } from "./benchmarks.ts";
import { dayNumber, dayText, LocalHours, toMs, type Instant } from "./clock.ts";
import { C, COLS, GroupRun, reachOf, type AdRun } from "./group-run.ts";
import { hash, hashText, Rng, splitCount, splitEvenly } from "./rng.ts";
import { settingsWith, type SimSettings } from "./settings.ts";
import { sliceTable, type SliceTable } from "./slices.ts";
import type { LearningState, SimGroupInput, SimOptions, SiteRow } from "./types.ts";

// Accumulator columns after the stored ones
const RESULTS = COLS, VIEWS = COLS + 1, VALUE = COLS + 2, REACH = COLS + 3, WIDTH = COLS + 4;
type Bin = Float64Array;

export interface Simulation {
  /** Counts as the platform would report them at `now`. Without externalIds it answers for every entity with the requested goal. */
  performance(req: ReportRequest, only?: { platform?: Platform }): SimRow[];
  /** What the business's own site counted through link tags, on the day it happened. App installs never reach the site, so they have no rows. */
  siteResults(i: { since: string; until: string; platform?: Platform }): SiteRow[];
  /** Progress towards leaving the learning phase, by the group's external ID. */
  learning(groupExternalId: string): LearningState | null;
  /** The coherent set of typical figures used for one group, in its account's currency, with the ones nobody publishes named. */
  references(groupExternalId: string): References | null;
  /** The seeded surprises. For tests and the demo's own checks; never show or store them. */
  hidden(): { groupId: string; landingLeak: boolean; standouts: { breakdown: string; value: string }[]; ads: { adId: string; weakOpening: boolean; tiresFast: boolean; fatiguePerPoint: number }[] }[];
}

// Runs are kept between calls, because a running demo asks the same question again every few seconds with a slightly later clock.
const MAX_CELLS = 14_000_000;
const runs = new Map<string, GroupRun>();
const rowKeys = new WeakMap<object, number>();
const contentKey = (o: object): number => { let k = rowKeys.get(o); if (k === undefined) { k = hashText(JSON.stringify(o)); rowKeys.set(o, k); } return k; };
function remember(key: string, make: () => GroupRun): GroupRun {
  const run = runs.get(key) ?? make();
  runs.delete(key); runs.set(key, run);
  return run;
}
function trim(): void {
  let cells = 0;
  for (const r of runs.values()) cells += r.cells;
  for (const [key, r] of runs) { if (cells <= MAX_CELLS || runs.size <= 1) break; cells -= r.cells; runs.delete(key); }
}

/** Reads the click and view windows out of an attribution setting such as "7d_click_1d_view" or "28-day swipe". Unknown words change nothing. */
export function attributionWindow(setting: string | null | undefined): { clickHours: number; views: boolean } {
  const text = (setting ?? "").toLowerCase();
  const clicks = /(\d+)[\s_-]*d(?:ay)?s?[\s_-]*(?:post[\s_-]*)?(?:click|swipe|engage)/.exec(text) ?? /(?:click|swipe|engage)[a-z]*[\s_-]*(\d+)/.exec(text);
  return { clickHours: clicks ? Number(clicks[1]) * 24 : Infinity, views: !/click|swipe|engage/.test(text) || /view|impression/.test(text) };
}

const unitsFor = (currency: string): number => {
  try { return 10 ** (new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2); }
  catch { return 100; }
};

export function simulate(groups: SimGroupInput[], options: SimOptions): Simulation {
  const { profile, benchmarks, seed, fx } = options;
  const settings: SimSettings = settingsWith(options.settings);
  const nowMs = toMs(options.now);
  const launches = groups.flatMap((g) => g.ads.map((a) => toMs(a.launchedAt)));
  const startedAt = profile.startedAt ? toMs(profile.startedAt) : launches.length > 0 ? launches.reduce((a, b) => Math.min(a, b)) : nowMs;
  const shared = JSON.stringify([profile, contentKey(benchmarks), seed, fx ?? null, options.settings ?? null, profile.age === "new" ? startedAt : 0]);

  const refCache = new Map<string, References>();
  const refsFor = (g: SimGroupInput): References => {
    const currency = g.currency ?? profile.currency, key = `${g.platform}|${g.goal}|${currency}`;
    let refs = refCache.get(key);
    if (!refs) {
      const rate = (c: string): number => { const r = c === "USD" ? 1 : fx?.[c]; if (!r) throw new Error(`No exchange rate from USD to ${c}. Pass it in fx.`); return r; };
      const convert = (amount: number, from: string, to = currency): number => (from === to ? amount : (amount / rate(from)) * rate(to));
      refs = referencesFor(benchmarks, { platform: g.platform, industry: profile.industry, goal: g.goal, country: profile.country, currency, aov: profile.aov === null ? null : convert(profile.aov, profile.currency) }, convert,
        { frequency: settings.usualFrequency, hook: settings.video.hook, completion: settings.video.completion, arrives: (settings.landing.arrives[0] + settings.landing.arrives[1]) / 2 });
      refCache.set(key, refs);
    }
    return refs;
  };
  const open = groups.map((g) => {
    const units = unitsFor(g.currency ?? profile.currency);
    const run = remember(`${shared}|${JSON.stringify(g)}`, () => new GroupRun(g, {
      profile, refs: refsFor(g), settings, seed, unitsPerCurrency: units, accountStart: LocalHours.for(g.timezone ?? profile.timezone).slotFrom(startedAt),
    }));
    return { g, run, units };
  });

  const ready = (run: GroupRun, until: number): number => { const stop = Math.min(run.hours.slotDone(nowMs), until); run.advance(stop); return Math.min(stop, run.next); };

  function performance(req: ReportRequest, only?: { platform?: Platform }): SimRow[] {
    const since = dayNumber(req.since), until = dayNumber(req.until);
    if (until < since) return [];
    const wanted = req.externalIds ? new Set(req.externalIds) : null;
    const window = attributionWindow(req.attribution);
    const perDay = req.granularity === "hour" ? 24 : 1, total = req.granularity === "total";
    const bins = total ? 1 : (until - since + 1) * perDay;
    const campaigns = new Map<string, { parts: (Bin | undefined)[][]; slices: string[]; units: number; video: boolean }>();
    const rows: SimRow[] = [];

    for (const { g, run, units } of open) {
      if (only?.platform && g.platform !== only.platform) continue;
      if (!wanted && g.goal !== req.goal) continue;
      const ads = req.level === "ad" && wanted ? run.ads.filter((a) => wanted.has(a.externalId)) : run.ads;
      if (req.level === "group" && wanted && !wanted.has(g.externalId)) continue;
      if (req.level === "campaign" && wanted && !wanted.has(g.campaignExternalId)) continue;
      if (ads.length === 0 || !Number.isFinite(run.start)) continue;
      const stop = ready(run, run.hours.daySlot(until + 1)), from = Math.max(run.start, run.hours.daySlot(since));
      if (stop <= from) continue;

      const table = req.breakdown ? sliceTable(req.breakdown, { key: run.key, platform: g.platform, targeting: g.targeting, country: profile.country, seed, settings }) : null;
      const slices = table?.values ?? [""], width = slices.length;
      const binOf = new Int32Array(stop - from);
      for (let slot = from; slot < stop; slot++) { const local = run.hours.localHour(slot); binOf[slot - from] = total ? 0 : perDay === 24 ? local - since * 24 : Math.floor(local / 24) - since; }

      const groupBins: (Bin | undefined)[] = new Array<Bin | undefined>(bins * width);
      for (const ad of ads) {
        const own = table ? slicedBins(run, ad, req.breakdown!, table, from, stop, binOf, bins, window) : plainBins(run, ad, from, stop, binOf, bins, window);
        if (req.level === "ad") { for (let b = 0; b < bins; b++) reach(own, b, width, run); emit(rows, own, slices, ad.externalId, "ad", ad.isVideo, units); }
        else for (let i = 0; i < own.length; i++) { const from = own[i]; if (!from) continue; const to = (groupBins[i] ??= new Float64Array(WIDTH)); for (let c = 0; c < WIDTH; c++) to[c] = to[c]! + from[c]!; }
      }
      if (req.level === "ad") continue;
      for (let b = 0; b < bins; b++) reach(groupBins, b, width, run);
      const video = run.ads.some((a) => a.isVideo);
      if (req.level === "group") { emit(rows, groupBins, slices, g.externalId, "group", video, units); continue; }
      const c = campaigns.get(g.campaignExternalId);
      if (!c) campaigns.set(g.campaignExternalId, { parts: [groupBins], slices: [...slices], units, video });
      else {
        // Groups of one campaign can have different slices (their own cities or age range), so line them up by name.
        for (const v of slices) if (!c.slices.includes(v)) c.slices.push(v);
        const index = slices.map((v) => c.slices.indexOf(v)), w = c.slices.length;
        const moved: (Bin | undefined)[] = new Array<Bin | undefined>(bins * w);
        for (let b = 0; b < bins; b++) for (let i = 0; i < width; i++) moved[b * w + index[i]!] = groupBins[b * width + i];
        c.parts = c.parts.map((p) => { const old = p.length / bins; if (old === w) return p; const q: (Bin | undefined)[] = new Array<Bin | undefined>(bins * w); for (let b = 0; b < bins; b++) for (let i = 0; i < old; i++) q[b * w + i] = p[b * old + i]; return q; });
        c.parts.push(moved); c.video ||= video;
      }
    }
    for (const [id, c] of campaigns) emit(rows, mergeGroups(c.parts, c.slices.length, bins), c.slices, id, "campaign", c.video, c.units);
    trim();
    return rows;

    function emit(out: SimRow[], list: (Bin | undefined)[], slices: string[], externalId: string, level: EntityLevel, isVideo: boolean, units: number): void {
      const w = slices.length;
      for (let i = 0; i < list.length; i++) {
        const b = list[i];
        if (!b || (b[C.impressions] === 0 && b[RESULTS] === 0)) continue;
        const bin = Math.floor(i / w);
        out.push({
          externalId, level, date: total ? req.since.slice(0, 10) : dayText(since + Math.floor(bin / perDay)), hour: perDay === 24 ? bin % 24 : null, breakdownValue: req.breakdown ? slices[i % w]! : null,
          spend: b[C.spend]! / units, impressions: b[C.impressions]!, reach: b[REACH]!, clicks: b[C.clicks]!, linkClicks: b[C.linkClicks]!, results: b[RESULTS]!, resultsFromViews: b[VIEWS]!, conversionValue: b[VALUE]! / units,
          videoStarts: b[C.starts]!, views2s: b[C.v2]!, views3s: b[C.v3]!, views5s: b[C.v5]!, views6s: b[C.v6]!, p25: b[C.p25]!, p50: b[C.p50]!, p75: b[C.p75]!, p100: b[C.p100]!, watchSeconds: b[C.watch]!,
          likes: b[C.likes]!, comments: b[C.comments]!, shares: b[C.shares]!, saves: b[C.saves]!, follows: b[C.follows]!, landingPageViews: b[C.landing]!, addToCarts: b[C.carts]!, isVideo,
        });
      }
    }
  }

  /** People reached in one bin, shared over its slices so the slices add up. One curve per audience keeps every range consistent. */
  function reach(list: (Bin | undefined)[], bin: number, width: number, run: GroupRun): void {
    let shown = 0;
    for (let i = 0; i < width; i++) shown += list[bin * width + i]?.[C.impressions] ?? 0;
    if (shown === 0) return;
    const people = reachOf(shown, run.pool, run.audience);
    if (width === 1) { list[bin]![REACH] = people; return; }
    const weights = Array.from({ length: width }, (_, i) => list[bin * width + i]?.[C.impressions] ?? 0), out = new Float64Array(width);
    splitEvenly(people, weights, out);
    for (let i = 0; i < width; i++) { const b = list[bin * width + i]; if (b) b[REACH] = out[i]!; }
  }
  /** Adds up a campaign's groups. Some people are in two audiences, so a campaign reaches fewer than its groups added together. */
  function mergeGroups(parts: (Bin | undefined)[][], width: number, bins: number): (Bin | undefined)[] {
    if (parts.length === 1) return parts[0]!;
    const out: (Bin | undefined)[] = new Array<Bin | undefined>(bins * width);
    for (let b = 0; b < bins; b++) {
      let sum = 0, most = 0;
      for (const p of parts) {
        let people = 0;
        for (let i = 0; i < width; i++) {
          const from = p[b * width + i];
          if (!from) continue;
          people += from[REACH]!;
          const to = (out[b * width + i] ??= new Float64Array(WIDTH));
          for (let c = 0; c < WIDTH; c++) to[c] = to[c]! + from[c]!;
        }
        sum += people; most = Math.max(most, people);
      }
      if (sum === 0) continue;
      const weights = Array.from({ length: width }, (_, i) => out[b * width + i]?.[REACH] ?? 0), shared = new Float64Array(width);
      splitEvenly(Math.ceil(0.85 * sum + 0.15 * most), weights, shared);
      for (let i = 0; i < width; i++) { const x = out[b * width + i]; if (x) x[REACH] = shared[i]!; }
    }
    return out;
  }

  function plainBins(run: GroupRun, ad: AdRun, from: number, stop: number, binOf: Int32Array, bins: number, window: { clickHours: number; views: boolean }): (Bin | undefined)[] {
    const out: (Bin | undefined)[] = new Array<Bin | undefined>(bins), data = ad.data, known = run.hours.slotDone(nowMs);
    const direct = run.input.goal === "traffic" || run.input.goal === "awareness";
    for (let slot = from; slot < stop; slot++) {
      const row = (slot - run.start) * COLS;
      if (data[row + C.impressions] === 0) continue;
      const b = (out[binOf[slot - from]!] ??= new Float64Array(WIDTH));
      for (let c = 0; c < COLS; c++) b[c] = b[c]! + data[row + c]!;
      if (direct) b[RESULTS] = b[RESULTS]! + data[row + C.direct]!;
    }
    const { late } = ad;
    for (let i = 0; i < late.n.length; i++) {
      const slot = late.slot[i]!, arrives = late.arrives[i]!, views = late.fromViews[i]!;
      if (slot < from || slot >= stop || arrives >= known || (views ? !window.views : arrives - slot > window.clickHours)) continue;
      const b = out[binOf[slot - from]!]!;
      b[RESULTS] = b[RESULTS]! + late.n[i]!; b[VALUE] = b[VALUE]! + late.value[i]!;
      if (views) b[VIEWS] = b[VIEWS]! + late.n[i]!;
    }
    return out;
  }

  /** The same hours split over slices. Each hour has its own stream per breakdown, and late results keep the slice they were born with. */
  function slicedBins(run: GroupRun, ad: AdRun, breakdown: string, t: SliceTable, from: number, stop: number, binOf: Int32Array, bins: number, window: { clickHours: number; views: boolean }): (Bin | undefined)[] {
    const w = t.values.length, out: (Bin | undefined)[] = new Array<Bin | undefined>(bins * w), data = ad.data, known = run.hours.slotDone(nowMs);
    const rng = new Rng(), id = hash(ad.seed, breakdown), direct = run.input.goal === "traffic" || run.input.goal === "awareness";
    const mk = (): Float64Array => new Float64Array(w);
    const shown = mk(), clicks = mk(), landed = mk(), part = mk(), weight = mk(), above = mk(), ones = mk().fill(1);
    let next = 0;
    const { late } = ad;
    while (next < late.n.length && late.slot[next]! < from) next++;
    for (let slot = from; slot < stop; slot++) {
      const row = (slot - run.start) * COLS, total = data[row + C.impressions]!;
      if (total === 0) continue;
      rng.at(id, slot);
      const base = binOf[slot - from]! * w;
      const put = (col: number, values: Float64Array): void => { for (let i = 0; i < w; i++) if (values[i]! > 0) { const b = (out[base + i] ??= new Float64Array(WIDTH)); b[col] = b[col]! + values[i]!; } };
      const child = (col: number, parent: Float64Array, rate: Float64Array, into: Float64Array): void => {
        for (let i = 0; i < w; i++) weight[i] = parent[i]! * rate[i]!;
        splitCount(data[row + col]!, weight, parent, rng, into);
        put(col, into);
      };
      splitCount(total, t.people, null, rng, shown); put(C.impressions, shown);
      for (let i = 0; i < w; i++) weight[i] = shown[i]! * t.cost[i]!;
      splitEvenly(data[row + C.spend]!, weight, part); put(C.spend, part);
      child(C.linkClicks, shown, t.clicks, clicks);
      for (let i = 0; i < w; i++) { above[i] = shown[i]! - clicks[i]!; weight[i] = above[i]! * t.clicks[i]!; }
      splitCount(data[row + C.clicks]! - data[row + C.linkClicks]!, weight, above, rng, part);
      for (let i = 0; i < w; i++) part[i] = part[i]! + clicks[i]!;
      put(C.clicks, part);
      for (const col of [C.likes, C.comments, C.shares, C.saves, C.follows]) if (data[row + col]! > 0) child(col, shown, t.clicks, part);
      child(C.landing, clicks, ones, landed);
      if (direct) {
        if (run.input.goal === "traffic") put(RESULTS, landed); else { child(C.direct, shown, ones, part); put(RESULTS, part); }
      }
      if (data[row + C.carts]! > 0) child(C.carts, landed, t.converts, part);
      if (ad.isVideo) {
        child(C.starts, shown, ones, above);
        for (const step of ad.steps) { child(step.col, above, ones, part); above.set(part); }
        for (let i = 0; i < w; i++) weight[i] = shown[i]!;
        splitEvenly(data[row + C.watch]!, weight, part); put(C.watch, part);
      }
      for (; next < late.n.length && late.slot[next]! === slot; next++) {
        const n = late.n[next]!, views = late.fromViews[next]!, arrives = late.arrives[next]!;
        for (let i = 0; i < w; i++) weight[i] = (views ? shown[i]! * t.clicks[i]! : landed[i]!) * t.converts[i]!;
        splitCount(n, weight, null, rng, part);
        if (arrives >= known || (views ? !window.views : arrives - slot > window.clickHours)) continue;
        put(RESULTS, part); if (views) put(VIEWS, part);
        splitEvenly(late.value[next]!, part, above); put(VALUE, above);
      }
    }
    return out;
  }

  function siteResults(i: { since: string; until: string; platform?: Platform }): SiteRow[] {
    const since = dayNumber(i.since), until = dayNumber(i.until), out: SiteRow[] = [], rng = new Rng();
    for (const { g, run } of open) {
      if (g.goal === "app_installs" || (i.platform && g.platform !== i.platform) || !Number.isFinite(run.start)) continue;
      const first = run.hours.daySlot(since), stop = ready(run, run.hours.daySlot(until + 1)), known = run.hours.slotDone(nowMs), last = Math.min(known, run.hours.daySlot(until + 1));
      for (const ad of run.ads) {
        const days = new Map<number, { visits: number; results: number }>();
        const at = (slot: number): { visits: number; results: number } => { const day = Math.floor(run.hours.localHour(slot) / 24); let d = days.get(day); if (!d) { d = { visits: 0, results: 0 }; days.set(day, d); } return d; };
        for (let slot = Math.max(first, run.start); slot < stop; slot++) {
          const landed = ad.data[(slot - run.start) * COLS + C.landing]!;
          if (landed > 0) at(slot).visits += rng.at(hash(ad.seed, "site"), slot).binomial(landed, settings.site.visitsTracked);
        }
        for (let k = 0; k < ad.late.n.length; k++) { const t = ad.late.arrives[k]!; if (t >= first && t < last && ad.late.siteKeeps[k]! > 0) at(t).results += ad.late.siteKeeps[k]!; }
        for (const [day, d] of [...days].sort((a, b) => a[0] - b[0])) if (d.visits > 0 || d.results > 0) out.push({ externalId: ad.externalId, platform: g.platform, date: dayText(day), visits: d.visits, results: g.goal === "traffic" ? d.visits : d.results });
      }
    }
    trim();
    return out;
  }

  const find = (id: string): (typeof open)[number] | undefined => open.find((o) => o.g.externalId === id);
  return {
    performance, siteResults,
    learning(id) {
      const o = find(id);
      if (!o) return null;
      const now = o.run.hours.slotDone(nowMs);
      if (Number.isFinite(o.run.start)) o.run.advance(now);
      const done = o.run.learnedAt !== null && o.run.learnedAt <= now;
      return { resultsLast7Days: Number.isFinite(o.run.start) ? o.run.resultsInWeek(now) : 0, needed: settings.learning.resultsPerWeek, done, doneAt: done ? new Date(o.run.hours.slotStart(o.run.learnedAt!)).toISOString() : null };
    },
    references(id) { const o = find(id); return o ? refsFor(o.g) : null; },
    hidden: () => open.map(({ g, run }) => ({
      groupId: g.externalId, ...run.hidden,
      standouts: ["age", "gender", "country", "placement", "device", "region", "community"].flatMap((breakdown) => { const t = sliceTable(breakdown, { key: run.key, platform: g.platform, targeting: g.targeting, country: profile.country, seed, settings }); return t.best ? [{ breakdown, value: t.best }] : []; }),
      ads: run.ads.map((a) => ({ adId: a.externalId, ...a.hidden })),
    })),
  };
}

/** Where an object is right now, given its timeline. Useful for DemoBackend.status. */
export function phaseAt<P extends { at: Instant }>(timeline: readonly P[], now: Instant): P | null {
  const t = toMs(now);
  let found: P | null = null;
  for (const e of timeline) if (toMs(e.at) <= t && (!found || toMs(e.at) >= toMs(found.at))) found = e;
  return found;
}

/** Drops every cached run. Results do not change, only the memory used. */
export function clearSimulationCache(): void { runs.clear(); }
