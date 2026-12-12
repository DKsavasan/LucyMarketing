import type { References } from "./benchmarks.ts";
import { LocalHours, toMs } from "./clock.ts";
import { hash, Rng } from "./rng.ts";
import type { SimSettings } from "./settings.ts";
import type { AccountProfile, PhaseEvent, SimGroupInput } from "./types.ts";

/** Columns kept for every ad and hour. Spend is in the currency's smallest unit so sums stay exact. */
export const C = {
  spend: 0, impressions: 1, clicks: 2, linkClicks: 3, starts: 4, v2: 5, v3: 6, v5: 7, v6: 8, p25: 9, p50: 10, p75: 11, p100: 12, watch: 13,
  likes: 14, comments: 15, shares: 16, saves: 17, follows: 18, landing: 19, carts: 20, direct: 21,
} as const;
export const COLS = 22;

/** Results that arrive after the click. One entry holds `n` results of one ad and hour that became known at the same time. */
export interface LateResults { slot: number[]; arrives: number[]; n: number[]; fromViews: boolean[]; value: number[]; siteKeeps: number[] }

export interface AdRun {
  externalId: string; seed: number; isVideo: boolean; appeal: number; from: number;
  data: Int32Array; late: LateResults;
  /** Hidden facts, for tests and debugging only. */
  hidden: { weakOpening: boolean; tiresFast: boolean; fatiguePerPoint: number };
  timeline: { slot: number; on: boolean }[] | null;
  /** Video view thresholds in the order they happen, with the chance of getting from one to the next. */
  steps: { col: number; seconds: number; chance: number }[];
  startChance: number;
  shown: number;
}

export interface RunContext {
  profile: AccountProfile; refs: References; settings: SimSettings; seed: number; unitsPerCurrency: number; accountStart: number;
}

const on = (p: PhaseEvent["phase"]): boolean => p === "live" || p === "learning";
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** People reached by this many impressions: people keep seeing the same ads, and a small audience runs out. */
export function reachOf(impressions: number, pool: number, audience: number): number {
  if (impressions <= 0) return 0;
  const spread = pool * Math.log1p(impressions / pool);
  return Math.min(impressions, Math.ceil(audience * -Math.expm1(-spread / audience)));
}

/** Pool size at which 30 days of this delivery gives the usual frequency. */
function poolFor(impressions30: number, frequency: number): number {
  const f = clamp(frequency, 1.15, 8);
  let lo = 1e-3, hi = 1e3;
  for (let i = 0; i < 50; i++) { const x = Math.sqrt(lo * hi); if (x / Math.log1p(x) < f) lo = x; else hi = x; }
  return Math.max(50, impressions30 / lo);
}

function videoSteps(seconds: number, shortSeconds: number, hookOfStarts: number, completion: number): AdRun["steps"] {
  const length = Math.max(3, seconds), hook = clamp(hookOfStarts, 0.02, 0.97), end = Math.min(completion, hook * 0.85);
  const fade = Math.log(hook / end) / Math.max(0.15, Math.log(length / shortSeconds));
  const left = (t: number): number => (t <= shortSeconds ? Math.exp((Math.log(hook) * t) / shortSeconds) : Math.max(end, hook * (t / shortSeconds) ** -fade));
  const marks = [[C.v2, 2], [C.v3, 3], [C.v5, 5], [C.v6, 6], [C.p25, length * 0.25], [C.p50, length * 0.5], [C.p75, length * 0.75], [C.p100, length]] as const;
  let before = 1;
  return marks.map(([col, t]) => ({ col, seconds: Math.min(t, length) })).sort((a, b) => a.seconds - b.seconds || a.col - b.col)
    .map((m) => { const now = left(m.seconds), chance = Math.min(1, now / before); before = now; return { ...m, chance }; });
}

/**
 * One audience group on one platform, simulated hour by hour from launch. Every hour depends only on earlier hours and on
 * changes already in force, so a later budget change or pause can never alter it. Draws come from a stream per ad and hour.
 */
export class GroupRun {
  readonly hours: LocalHours;
  readonly start: number;
  readonly ads: AdRun[];
  readonly pool: number;
  readonly audience: number;
  readonly key: string;
  readonly campaignKey: string;
  readonly hidden: { landingLeak: boolean };
  /** Slots before this one are simulated. Infinity when nothing ever launches. */
  next: number;
  /** Slot in which the 50th result of a week arrived, or null. */
  learnedAt: number | null = null;
  private capacity = 0;
  private readonly end: number;
  private readonly budget: { slot: number; daily: number }[];
  private readonly timeline: { slot: number; on: boolean }[] | null;
  private readonly rng = new Rng();
  private readonly arrivals: number[] = [];
  private readonly siteArrives: number;
  private readonly siteConverts: number;
  private readonly viewShare: number;
  private readonly hourSum: number;
  // State carried from hour to hour
  private level = 0;
  private lastBudget = 0;
  private impressions = 0;
  private reached = 0;
  private day = -1;
  private budgetIndex = -1;
  private dayPace = 1; private dayCost = 1; private dayGroupConversion = 1; private slow = 1;
  private readonly adDay: { share: number; click: number; convert: number; cost: number; hook: number }[];

  constructor(readonly input: SimGroupInput, private readonly ctx: RunContext) {
    const { settings: s, refs, profile } = ctx;
    this.hours = LocalHours.for(input.timezone ?? profile.timezone);
    this.key = input.key ?? input.externalId;
    this.campaignKey = input.campaignKey ?? input.campaignExternalId;
    this.audience = Math.max(500, input.audienceSize);
    this.budget = input.budget.map((b) => ({ ms: toMs(b.at), daily: Math.max(0, b.dailyBudget) })).sort((a, b) => a.ms - b.ms).map((b) => ({ slot: this.hours.slotFrom(b.ms), daily: b.daily }));
    this.timeline = this.events(input.timeline);
    this.end = input.endsAt ? this.hours.slotFrom(input.endsAt) : Infinity;
    const base = hash(ctx.seed, input.platform, this.campaignKey, this.key);
    this.ads = input.ads.map((a) => this.prepareAd(a, base));
    this.adDay = this.ads.map(() => ({ share: 1, click: 1, convert: 1, cost: 1, hook: 1 }));
    this.start = Math.min(...this.ads.map((a) => a.from), Infinity);
    this.next = this.start;

    const first = this.budget.find((b) => b.daily > 0)?.daily ?? 0;
    this.pool = poolFor(((first * 30) / refs.cpm) * 1000, refs.frequency);
    const site = Rng.of(ctx.seed, this.campaignKey, "site");
    this.siteArrives = site.between(...s.landing.arrives);
    const leak = site.chance(s.landing.leakChance);
    this.hidden = { landingLeak: leak };
    this.siteConverts = leak ? s.landing.leakConverts : 1;
    if (leak) this.siteArrives *= s.landing.leakArrives;
    this.viewShare = s.viewShare[input.goal] ?? 0;
    this.hourSum = s.hourSpend.reduce((a, b) => a + b, 0);
  }

  private events(list: PhaseEvent[] | undefined): { slot: number; on: boolean }[] | null {
    if (!list?.length) return null;
    // Sorted by time first: two changes inside one hour must leave the later one in force.
    return list.map((e) => ({ ms: toMs(e.at), on: on(e.phase) })).sort((a, b) => a.ms - b.ms).map((e) => ({ slot: this.hours.slotFrom(e.ms), on: e.on }));
  }
  private prepareAd(a: SimGroupInput["ads"][number], base: number): AdRun {
    const { settings: s, refs } = this.ctx, platform = this.input.platform;
    const seed = hash(base, a.key ?? a.externalId), traits = Rng.of(seed, "ad");
    const weakOpening = traits.chance(s.opening.weakChance) && a.isVideo;
    const tiresFast = traits.chance(s.fatigue.fast.chance);
    const fatiguePerPoint = (tiresFast ? s.fatigue.fast.perPoint : s.fatigue.perPoint) * traits.lognormal(s.fatigue.spread);
    const hook = refs.hookRate * Math.exp(s.quality.hook * a.appeal) * traits.lognormal(0.1) * (weakOpening ? s.opening.weakFactor : 1);
    const timeline = this.events(a.timeline), launch = this.hours.slotFrom(a.launchedAt);
    const live = timeline?.find((e) => e.on)?.slot;
    return {
      externalId: a.externalId, seed, isVideo: a.isVideo, appeal: clamp(a.appeal, -3, 3), from: timeline ? Math.max(launch, live ?? Infinity) : launch,
      data: new Int32Array(0), late: { slot: [], arrives: [], n: [], fromViews: [], value: [], siteKeeps: [] }, hidden: { weakOpening, tiresFast, fatiguePerPoint }, timeline, shown: 0,
      startChance: s.video.starts,
      steps: a.isVideo ? videoSteps(a.videoSeconds ?? s.video.seconds, s.video.shortSeconds[platform] ?? 2, hook / s.video.starts, refs.completionRate) : [],
    };
  }
  get cells(): number { return this.capacity * this.ads.length * COLS; }

  private grow(slots: number): void {
    if (slots <= this.capacity) return;
    this.capacity = Math.max(slots, Math.ceil(this.capacity * 1.6), 24 * 8);
    for (const ad of this.ads) { const data = new Int32Array(this.capacity * COLS); data.set(ad.data); ad.data = data; }
  }
  private static isOn(list: { slot: number; on: boolean }[] | null, slot: number): boolean {
    if (!list) return true;
    let state = false;
    for (const e of list) { if (e.slot > slot) break; state = e.on; }
    return state;
  }

  /** Simulates every hour before `until`. Asking again for a later time carries on from here. */
  advance(until: number): void {
    const stop = Math.min(until, this.end);
    if (stop <= this.next || this.ads.length === 0) return;
    this.grow(stop - this.start);
    while (this.next < stop) { this.step(this.next); this.next++; }
  }

  private newDay(slot: number, day: number, weekday: number): void {
    const { settings: s, refs, profile, seed, accountStart } = this.ctx, r = this.rng, input = this.input;
    const days = (slot - this.start) / 24;
    let week = 0;
    const today = Math.floor((slot - this.start) / 24);
    for (let d = Math.max(0, today - 7); d < today; d++) week += this.arrivals[d] ?? 0;
    const learned = clamp(week / s.learning.resultsPerWeek, 0, 1);
    if (learned >= 1 && this.learnedAt === null) this.learnedAt = slot;
    this.level = Math.max(this.level, learned, s.learning.settleTo * clamp(days / s.learning.settleDays, 0, 1));
    const unsettled = 1 - this.level;

    const young = profile.age === "new" ? Math.exp(-Math.max(0, slot - accountStart) / 24 / s.newAccount.settleDays) * s.newAccount.weakerBy : 0;
    r.at(hash(seed, input.platform, "market"), day);
    const market = r.lognormal(s.noise.market);
    r.at(hash(seed, input.platform, this.campaignKey, this.key, "day"), day);
    this.dayPace = clamp(s.pacing.average * r.lognormal(s.pacing.spread), 0.6, s.pacing.max);
    this.dayGroupConversion = r.lognormal(s.noise.day * 0.7 + s.learning.noise * 0.6 * unsettled);
    const used = this.reached / this.audience;
    this.slow = used > s.saturation.slowsAbove ? Math.max(0.35, 1 - (used - s.saturation.slowsAbove) * 1.6) : 1;
    this.dayCost = refs.cpm * s.settled.cost * market * s.weekdayCost[weekday]! * (1 + s.learning.extraCost * unsettled) * (1 + s.saturation.extraCost * used * used) * (1 + young * 0.5);

    const known = this.impressions / (this.impressions + 4000);
    for (let i = 0; i < this.ads.length; i++) {
      const ad = this.ads[i]!, d = this.adDay[i]!, z = ad.appeal;
      r.at(ad.seed, -day);
      const wobble = s.noise.day + s.learning.noise * unsettled;
      const seen = ad.shown > 0 ? ad.shown / reachOf(ad.shown, this.pool, this.audience) : 1;
      const tired = Math.exp(-ad.hidden.fatiguePerPoint * Math.max(0, seen - (ad.hidden.tiresFast ? s.fatigue.fast.fromFrequency : s.fatigue.fromFrequency)));
      // The auction moves money to the better ad as evidence builds, with lucky early favourites.
      d.share = Math.exp(s.quality.auction * z * (0.25 + 0.75 * known) + r.normal() * (0.12 + 0.45 * (1 - known))) * (0.4 + 0.6 * tired);
      d.click = Math.exp(s.quality.click * z) * tired * (1 - s.learning.lostClicks * unsettled) * (1 - young) * r.lognormal(wobble);
      d.convert = Math.exp(s.quality.conversion * z) * (0.6 + 0.4 * tired) * (1 - s.learning.lostConversions * unsettled) * (1 - young * 0.5) * r.lognormal(wobble * 0.6);
      d.cost = Math.exp(-s.quality.cost * z) * r.lognormal(0.05);
      d.hook = 0.5 + 0.5 * tired;
    }
  }

  private step(slot: number): void {
    const { settings: s } = this.ctx, local = this.hours.localHour(slot), day = Math.floor(local / 24), hour = local - day * 24, weekday = (day + 4) % 7;
    while (this.budgetIndex + 1 < this.budget.length && this.budget[this.budgetIndex + 1]!.slot <= slot) {
      this.budgetIndex++;
      const daily = this.budget[this.budgetIndex]!.daily;
      // A big change sends the platform back to learning for a while.
      if (this.lastBudget > 0 && daily > 0 && Math.abs(daily / this.lastBudget - 1) > s.learning.resetOnBudgetChange) this.level *= 0.6;
      if (daily > 0) this.lastBudget = daily;
    }
    if (day !== this.day) { this.day = day; this.newDay(slot, day, weekday); }
    const daily = this.budgetIndex < 0 ? 0 : this.budget[this.budgetIndex]!.daily;
    if (daily <= 0 || !GroupRun.isOn(this.timeline, slot)) return;

    let shares = 0;
    for (let i = 0; i < this.ads.length; i++) { const ad = this.ads[i]!; if (slot >= ad.from && GroupRun.isOn(ad.timeline, slot)) shares += this.adDay[i]!.share; }
    if (shares <= 0) return;
    const target = ((daily * s.hourSpend[hour]!) / this.hourSum) * this.dayPace * this.slow;
    const row = (slot - this.start) * COLS, before = this.reached;
    const goal = this.input.goal, asks = goal === "sales" || goal === "leads" || goal === "app_installs";
    let shownNow = 0;
    for (let i = 0; i < this.ads.length; i++) {
      const ad = this.ads[i]!;
      if (slot < ad.from || !GroupRun.isOn(ad.timeline, slot)) continue;
      shownNow += this.hour(ad, this.adDay[i]!, slot, row, hour, weekday, (target * this.adDay[i]!.share) / shares, asks);
    }
    if (shownNow === 0) return;
    this.impressions += shownNow;
    this.reached = reachOf(this.impressions, this.pool, this.audience);
    if (goal === "awareness") this.creditNewPeople(row, this.reached - before, shownNow);
    if (goal === "traffic" || goal === "awareness") {
      let n = 0;
      for (const ad of this.ads) n += ad.data[row + C.direct]!;
      const d = Math.floor((slot - this.start) / 24);
      this.arrivals[d] = (this.arrivals[d] ?? 0) + n;
    }
  }

  /** On awareness the result is a person reached for the first time, credited to the ads in proportion, so it adds up at every level. */
  private creditNewPeople(row: number, people: number, shown: number): void {
    let left = people, rest = shown;
    for (const ad of this.ads) {
      const n = ad.data[row + C.impressions]!;
      if (n === 0) continue;
      const mine = rest === n ? left : Math.min(n, Math.round((left * n) / rest));
      ad.data[row + C.direct] = Math.min(n, mine); left -= mine; rest -= n;
    }
  }

  private hour(ad: AdRun, d: GroupRun["adDay"][number], slot: number, row: number, hour: number, weekday: number, money: number, asks: boolean): number {
    const { settings: s, refs, unitsPerCurrency } = this.ctx, r = this.rng.at(ad.seed, slot), data = ad.data;
    const cpm = this.dayCost * d.cost, shown = r.poisson((money / cpm) * 1000 * r.lognormal(s.noise.hour));
    if (shown === 0) return 0;
    const e = s.engagement;
    data[row + C.impressions] = shown;
    data[row + C.spend] = Math.round(((shown * cpm) / 1000) * (1 + 0.04 * r.normal()) * unitsPerCurrency);
    ad.shown += shown;
    const rate = clamp(refs.ctr * d.click, 0, 0.5), clicks = r.binomial(shown, rate);
    data[row + C.linkClicks] = clicks;
    data[row + C.clicks] = clicks + r.binomial(shown - clicks, clamp(rate * e.otherClicks, 0, 0.4));
    data[row + C.likes] = r.binomial(shown, clamp(rate * e.likes, 0, 0.4));
    data[row + C.comments] = r.binomial(shown, clamp(rate * e.comments, 0, 0.1));
    data[row + C.shares] = r.binomial(shown, clamp(rate * e.shares, 0, 0.1));
    data[row + C.saves] = r.binomial(shown, clamp(rate * e.saves, 0, 0.1));
    data[row + C.follows] = r.binomial(shown, clamp(rate * e.follows, 0, 0.1));
    if (ad.isVideo) this.video(ad, d, row, shown, r);

    const arrived = r.binomial(clicks, this.siteArrives);
    data[row + C.landing] = arrived;
    if (this.input.goal === "traffic") data[row + C.direct] = arrived;
    if (!asks) return shown;
    const convert = refs.conversionRate * s.settled.conversion * d.convert * this.dayGroupConversion * this.siteConverts * s.hourConversion[hour]! * s.weekdayConversion[weekday]!;
    const landed = this.hidden.landingLeak ? this.siteArrives / s.landing.leakArrives : this.siteArrives;
    const perVisit = clamp((convert * (1 - this.viewShare)) / landed, 0, 0.9);
    if (this.input.goal === "sales") data[row + C.carts] = r.binomial(arrived, clamp(perVisit * s.cartsPerSale, 0, 0.75));
    const fromClicks = r.binomial(arrived, perVisit), fromViews = r.poisson(shown * rate * convert * this.viewShare);
    this.results(ad, slot, fromClicks, false, r);
    this.results(ad, slot, fromViews, true, r);
    return shown;
  }

  private video(ad: AdRun, d: GroupRun["adDay"][number], row: number, shown: number, r: Rng): void {
    const data = ad.data;
    let left = r.binomial(shown, ad.startChance), watched = 0, at = 0;
    data[row + C.starts] = left;
    for (let k = 0; k < ad.steps.length; k++) {
      const m = ad.steps[k]!, now = r.binomial(left, k === 0 ? m.chance * d.hook : m.chance);
      watched += ((left + now) / 2) * (m.seconds - at);
      data[row + m.col] = now; left = now; at = m.seconds;
    }
    data[row + C.watch] = Math.round(watched);
  }

  private lag(u: number): number {
    const { curve, scale } = this.ctx.settings.lateness;
    for (let i = 1; i < curve.length; i++) {
      const [a, from] = curve[i - 1]!, [b, to] = curve[i]!;
      if (u <= b) return Math.floor((from + ((u - a) / (b - a)) * (to - from)) * (scale[this.input.goal] ?? 1));
    }
    return Math.floor(curve.at(-1)![1] * (scale[this.input.goal] ?? 1));
  }
  private results(ad: AdRun, slot: number, count: number, fromViews: boolean, r: Rng): void {
    if (count <= 0) return;
    const { settings: s, refs, unitsPerCurrency } = this.ctx, late = ad.late;
    const parts = Math.min(count, 24);
    for (let k = 0; k < parts; k++) {
      const n = Math.floor(count / parts) + (k < count % parts ? 1 : 0);
      // Someone who only saw the ad is counted within a day; a click can take a week.
      const lag = fromViews ? Math.floor(r.next() * 24) : this.lag(parts === count ? r.next() : (k + r.next()) / parts);
      const value = this.input.goal === "sales" ? Math.round(refs.aov * n * r.lognormal(s.orderSpread / Math.sqrt(n)) * unitsPerCurrency) : 0;
      late.slot.push(slot); late.arrives.push(slot + lag); late.n.push(n); late.fromViews.push(fromViews); late.value.push(value);
      late.siteKeeps.push(fromViews ? 0 : r.binomial(n, s.site.resultsKept));
      const d = Math.floor((slot + lag - this.start) / 24);
      this.arrivals[d] = (this.arrivals[d] ?? 0) + n;
    }
  }

  /** Results that arrived in the seven days before this slot. */
  resultsInWeek(slot: number): number {
    const from = slot - 168;
    let n = 0;
    if (this.input.goal === "traffic" || this.input.goal === "awareness") {
      for (const ad of this.ads) for (let k = Math.max(from, this.start); k < Math.min(slot, this.next); k++) n += ad.data[(k - this.start) * COLS + C.direct]!;
      return n;
    }
    for (const ad of this.ads) for (let i = ad.late.n.length - 1; i >= 0; i--) { const t = ad.late.arrives[i]!; if (t >= from && t < slot) n += ad.late.n[i]!; if (ad.late.slot[i]! < from - 168) break; }
    return n;
  }
}
