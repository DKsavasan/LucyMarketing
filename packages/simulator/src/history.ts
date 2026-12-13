import type { AdCopy, AdFormat, AdTraits, AudienceTargeting, BuyerBrief, Goal, Platform, PlatformCopy } from "@marketone/core";
import { brandTaste, hiddenAppeals, type Appeal, type BrandTaste } from "./appeal.ts";
import { DAY, LocalHours, type Instant } from "./clock.ts";
import { alike, OPENING, reader, telling, thingsOf, type Line, type Material, type Thing } from "./lines.ts";
import { hash, Rng } from "./rng.ts";
import { asHeadline, letters, wordsOf } from "./selling.ts";
import { DEFAULT_SETTINGS } from "./settings.ts";
import { estimateAudience } from "./slices.ts";
import type { BudgetChange, PhaseEvent, SimGroupInput } from "./types.ts";

export interface HistoryProduct { id: string; name: string; description?: string | null; priceText?: string | null; url?: string | null; bestSeller?: boolean }
export interface HistoryFact { id: string; kind: string; text: string; quote?: string | null; attribution?: string | null; rating?: number | null; productId?: string | null }
export interface HistoryPersona { id: string | null; name: string; description: string; brief: BuyerBrief; targeting: AudienceTargeting }
export interface HistoryInput {
  brand: { name: string; oneLiner: string; whatTheySell: string; website: string | null };
  products: HistoryProduct[]; facts: HistoryFact[]; personas: HistoryPersona[];
  platforms: Platform[];
  /** Goals to run, most important first. */
  goals: Goal[];
  /** Total a day over every group and platform, in `currency`. */
  dailyBudget: number; currency: string; timezone: string;
  seed: number; now: Instant;
  /** How far back the first campaign starts: 60 to 90. */
  days?: number;
  /** Sector accuracy of the judge, so history agrees with later campaigns. */
  judgeAccuracy: number;
  /** frameworks rows; without them the concepts carry no framework. */
  frameworks?: { key: string; hookTypes: string[] }[];
  /** goal_platforms.best_formats, as "goal:platform". */
  bestFormats?: Record<string, AdFormat[]>;
  /** The button's words per goal, in the brand's language. */
  buttons?: Partial<Record<Goal, string>>;
  /** Longest text each platform takes, from platform_rules. A text that is too long is replaced by a shorter one, never cut. */
  limits?: Partial<Record<Platform, { headline?: number; body?: number }>>;
  /** What the brand's website is written in, such as "en" or "tr". */
  language?: string;
  /** Names of offers and other things on sale that are not in `products`, so a fact about one is not used for another. */
  otherNames?: string[];
  /** Words that may not be in an ad, such as the names of competitors. */
  avoid?: string[];
}

export interface HistoryConcept { key: string; frameworkKey: string | null; angle: string; hook: string; offer: string; button: string; visualIdea: string; format: AdFormat; factIds: string[]; buyerPhrase: string | null; score: number; rank: number }
export interface HistoryAd {
  key: string; conceptKey: string; name: string; format: AdFormat; copy: AdCopy; traits: AdTraits; factIds: string[]; explores: boolean; videoSeconds: number | null;
  judgeScore: number; judgeRank: number; launchedAt: string;
  /** Set when the ad was switched off before the campaign ended. */
  pausedAt: string | null;
  /** For sim_ads. Hidden from the app. */
  appeal: Partial<Record<Platform, Appeal>>;
}
export interface HistoryGroup {
  key: string; personaId: string | null; name: string; description: string; brief: BuyerBrief; targeting: AudienceTargeting; isTest: boolean; budgetShare: number;
  audienceSize: Partial<Record<Platform, number>>;
  /** Every budget the group had on each platform, oldest first. The last one is the final budget. */
  budgets: Partial<Record<Platform, { at: string; dailyBudget: number; why: string }[]>>;
  concepts: HistoryConcept[]; ads: HistoryAd[];
}
export interface HistoryCampaign {
  key: string; name: string; goal: Goal; productId: string | null; landingUrl: string | null; startsOn: string; endsOn: string; launchedAt: string; endedAt: string;
  totalBudget: number; currency: string; platforms: Platform[]; groups: HistoryGroup[];
}
export interface History { campaigns: HistoryCampaign[]; taste: BrandTaste }

const DEFAULT_BUTTONS: Record<Goal, string> = { sales: "Shop now", leads: "Get in touch", app_installs: "Get the app", traffic: "Learn more", awareness: "Learn more" };

/** Different openings a campaign needs to be worth adding, and an audience group to be worth comparing. */
const ENOUGH_ADS = 3, ENOUGH_IN_GROUP = 2, ADS_IN_GROUP = [4, 3], TRIED = 6, BROAD = 5;
const HEADLINE = 60, BODY = 260;
const words = (t: string): number => t.split(/\s+/).filter(Boolean).length;
const same = (t: string): string => wordsOf(t).join(" ");
/** A website can claim to be in a language that does not exist. */
const localeOf = (l = "en"): string => { try { return Intl.getCanonicalLocales(l)[0] ?? "en"; } catch { return "en"; } };
const monthOf = (at: Date, timeZone: string): string => new Intl.DateTimeFormat("en", { month: "long", timeZone }).format(at);

const VISUALS: Record<AdTraits["style"], string> = {
  product_photo: "The product alone, close up, on a plain background", lifestyle: "The product in use in an everyday place", ugc: "Filmed on a phone by someone using it",
  graphic: "Large words on a flat brand colour with a small product picture", illustration: "A simple drawing of the product", screen: "The product's screen in someone's hand",
};

/**
 * Up to three finished campaigns an established account could have run, built only from the brand's own words. A brand with few good facts
 * gets fewer campaigns and fewer ads, because a bad ad says more about Lucy than a missing one. None at all when nothing is known.
 * The hidden appeal follows the brand's fixed taste, so some traits really do win again and again and can be learned.
 */
export function planHistory(input: HistoryInput): History {
  const i: HistoryInput = { ...input, language: localeOf(input.language) };
  if (i.platforms.length === 0) throw new Error("Pick at least one platform for the history");
  if (i.personas.length === 0) throw new Error("The history needs at least one persona");
  const taste = brandTaste(i.seed), days = Math.min(90, Math.max(60, Math.round(i.days ?? 75)));
  const zone = LocalHours.for(i.timezone), today = zone.dayOf(i.now), count = days >= 75 ? 3 : 2;
  const date = (day: number): string => new Date(day * DAY).toISOString().slice(0, 10);
  const length = Math.floor((days - 3) / count), things = thingsOf(i), read = reader(i, things);
  // With few good lines, smaller groups leave enough for another campaign
  const campaigns = ADS_IN_GROUP.map(planAll).sort((a, b) => b.length - a.length)[0]!;
  // Two campaigns for the same product are told apart by their month, and two in one month by when in it they began
  const plain = campaigns.map((c) => c.name), months = campaigns.map((c) => monthOf(new Date(c.launchedAt), i.timezone));
  campaigns.forEach((c, n) => {
    if (plain.filter((x) => x === plain[n]).length < 2) return;
    const same = campaigns.map((_, m) => m).filter((m) => plain[m] === plain[n] && months[m] === months[n]), when = same.length > 1 ? `${["early", "mid", "late"][same.indexOf(n) * (same.length === 2 ? 2 : 1)]} ` : "";
    c.name = `${plain[n]}, ${when}${months[n]}`;
  });
  return { campaigns, taste };

  /** The latest campaign gets the best product and the best words, then the ones before it while there is something new to say. */
  function planAll(perGroup: number): HistoryCampaign[] {
    const done: Planned[] = [];
    for (let c = count - 1; c >= 0; c--) {
      const soFar: SoFar = { openings: new Set(done.flatMap((d) => d.openings)), people: done.flatMap((d) => d.people), heard: done.at(-1)?.heard ?? new Map() }, sold = done.map((d) => d.thing);
      const order: (Thing | null)[] = things.length ? [...things].sort((a, b) => Number(a.bare) - Number(b.bare) || Number(sold.includes(a)) - Number(sold.includes(b))).slice(0, TRIED) : [null];
      let best: Planned | null = null;
      for (const thing of order) {
        const planned = planOne(c, thing, perGroup, soFar);
        if (planned && (!best || (Number(planned.wanted) - Number(best.wanted) || planned.openings.length - best.openings.length) > 0)) best = planned;
        if (best?.wanted && best.openings.length >= ENOUGH_ADS) break;
      }
      // A lamp for people who asked for a mattress is worse than one campaign less
      if (best && (done.length === 0 || (best.wanted && best.openings.length >= ENOUGH_ADS))) done.push(best);
    }
    return done.map((d) => d.campaign).reverse();
  }
  function planOne(c: number, thing: Thing | null, perGroup: number, soFar: SoFar): Planned | null {
    const r = Rng.of("history", i.seed, c), first = today - days + c * length, last = first + length - 1 - r.int(2, 4);
    const startsAt = zone.at(first, r.int(8, 11)), endsAt = zone.at(last + 1);
    const goal = i.goals[0] === undefined ? "traffic" : c === 0 && i.goals.length > 1 && count > 2 ? i.goals[1]! : i.goals[0];
    const platforms = c === 0 ? i.platforms.slice(0, Math.max(1, Math.min(3, i.platforms.length))) : i.platforms;
    const campaignKey = `history-${c + 1}`, daily = i.dailyBudget * (0.8 + 0.2 * c), taken = new Set(soFar.openings), openings: string[] = [], heard = new Map(soFar.heard);
    const weights = platforms.map(() => r.between(0.75, 1.25)), weightSum = weights.reduce((a, b) => a + b, 0);

    const written = peopleFor(i, thing, soFar.people, c).map(({ persona, wanted }, g) => {
      const key = `${campaignKey}-g${g + 1}`, ads = planAds(i, { key, goal, name: thing?.name ?? i.brand.name, price: thing?.price ?? null, material: read(thing, persona, wanted), taken, heard, most: perGroup, platforms, taste, hasPain: persona.brief.pains.length > 0, rng: Rng.of("history", i.seed, key), startsAt, endsAt, pauseWeak: g === 0 });
      if (ads.ads.length < (g === 0 ? 1 : ENOUGH_IN_GROUP)) return null;
      for (const o of ads.openings) { taken.add(o); openings.push(o); }
      return { key, persona, wanted, ads };
    });
    const people = written.filter((w) => w !== null);
    if (people.length === 0) return null;
    const groups = people.map(({ key, persona, ads: { openings: _, ...ads } }, g): HistoryGroup => {
      const isTest = g === 1, share = people.length === 1 ? 1 : isTest ? 0.3 : 0.7;
      const budgets: HistoryGroup["budgets"] = {};
      const base = platforms.map((_, p) => round((daily * share * weights[p]!) / weightSum));
      platforms.forEach((platform, p) => { budgets[platform] = [{ at: startsAt.toISOString(), dailyBudget: base[p]!, why: "Start of the campaign" }]; });
      if (g === 0 && platforms.length > 1) {
        // Money moves once, from the platform where these ads do worst to the one where they do best.
        const fitOf = (p: Platform): number => ads.ads.reduce((sum, a) => sum + (a.appeal[p]?.appeal ?? 0), 0);
        const order = [...platforms].sort((a, b) => fitOf(b) - fitOf(a)), best = order[0]!, worst = order.at(-1)!;
        const at = zone.at(first + r.int(6, 10), 10).toISOString(), moved = round(budgets[worst]![0]!.dailyBudget * r.between(0.25, 0.4));
        budgets[worst]!.push({ at, dailyBudget: round(budgets[worst]![0]!.dailyBudget - moved), why: "Moved to the platform that was doing better" });
        budgets[best]!.push({ at, dailyBudget: round(budgets[best]![0]!.dailyBudget + moved), why: "Took budget from the platform that was doing worse" });
      }
      return {
        key, personaId: persona.id, name: persona.name, description: persona.description, brief: persona.brief, targeting: persona.targeting, isTest, budgetShare: share,
        audienceSize: Object.fromEntries(platforms.map((platform) => [platform, estimateAudience({ targeting: persona.targeting, platform, seed: hash(i.seed, persona.name) })])), budgets, ...ads,
      };
    });
    const total = groups.reduce((sum, g) => sum + platforms.reduce((s, p) => s + spendPlanned(g.budgets[p]!, endsAt), 0), 0);
    return {
      thing, wanted: people[0]!.wanted, people: people.map((p) => p.persona), openings, heard,
      campaign: {
        key: campaignKey, name: thing?.name ?? i.brand.name, goal, productId: thing?.product?.id ?? null, landingUrl: thing?.product?.url ?? i.brand.website,
        startsOn: date(first), endsOn: date(last), launchedAt: startsAt.toISOString(), endedAt: endsAt.toISOString(), totalBudget: Math.round(total), currency: i.currency, platforms, groups,
      },
    };
  }
  function round(v: number): number { return v >= 1000 ? Math.round(v) : Math.round(v * 100) / 100; }
  function spendPlanned(list: { at: string; dailyBudget: number }[], end: Date): number {
    return list.reduce((sum, b, n) => sum + (b.dailyBudget * ((n + 1 < list.length ? Date.parse(list[n + 1]!.at) : end.getTime()) - Date.parse(b.at))) / DAY, 0);
  }
}

interface Planned { campaign: HistoryCampaign; thing: Thing | null; /** Its first audience is not after something else. */ wanted: boolean; people: HistoryPersona[]; openings: string[]; heard: ReadonlyMap<string, number> }
interface SoFar { openings: ReadonlySet<string>; people: HistoryPersona[]; /** How often a sentence has been in an ad, so the next ad says something else. */ heard: ReadonlyMap<string, number> }

/** Two audiences for a campaign: the ones whose needs sound like this product, taking turns, and not the ones who want something else from the shop. */
function peopleFor(i: HistoryInput, thing: Thing | null, met: HistoryPersona[], c: number): { persona: HistoryPersona; wanted: boolean }[] {
  // "Shelves" and "shelving" are the same wish
  const root = (t: string): Set<string> => new Set([...telling(t)].map((w) => w.slice(0, 5)));
  const all = i.personas, own = root(thing?.name ?? ""), about = root(thing?.product?.description ?? ""), brand = root(i.brand.name);
  const others = new Set([...i.products.map((p) => p.name), ...(i.otherNames ?? [])].flatMap((n) => [...root(n)]).filter((w) => !own.has(w) && !about.has(w) && !brand.has(w)));
  const fit = (p: HistoryPersona): { f: number; names: boolean } => {
    const words = root([p.name, p.description, p.brief.situation, p.brief.jobToBeDone, p.brief.desiredResult, ...p.brief.pains].join(" ")), shared = (set: ReadonlySet<string>): number => Math.min(2, [...set].filter((w) => words.has(w)).length);
    return { f: shared(own) * 2 + shared(about) - shared(others), names: shared(own) > 0 };
  };
  const times = (p: HistoryPersona): number => met.filter((m) => m === p).length;
  const turn = all.map((_, n) => all[(c + n) % all.length]!).map((p, n) => ({ p, n, ...fit(p) })).sort((a, b) => b.f - times(b.p) * 1.5 - (a.f - times(a.p) * 1.5) || a.n - b.n);
  // In a shop that sells many things, a second audience has to name this one. Others may be looking for something else
  return turn.slice(0, 2).filter((x, n) => n === 0 || (x.f >= 0 && (i.products.length <= BROAD || x.names))).map((x) => ({ persona: x.p, wanted: x.f >= 0 }));
}

interface AdsFor {
  key: string; goal: Goal; name: string; price: string | null; material: Material; /** Openings other ads already have. */ taken: ReadonlySet<string>; /** Counts every sentence this group uses. */ heard: Map<string, number>; /** Ads at most. */ most: number;
  platforms: Platform[]; taste: BrandTaste; hasPain: boolean; rng: Rng; startsAt: Date; endsAt: Date; pauseWeak: boolean;
}
function planAds(i: HistoryInput, o: AdsFor): Pick<HistoryGroup, "concepts" | "ads"> & { openings: string[] } {
  const { rng, goal, platforms, taste, material } = o, mine: string[] = [];
  const isNew = (l: Line): boolean => ![...o.taken, ...mine].some((m) => alike(m, l.forms[0]!, o.name));
  const possible = Object.keys(material.hooks) as AdTraits["hookType"][], liked = (h: string): number => taste.find((t) => t.trait === "hookType" && t.value === h)?.effect ?? 0;
  // One ad with a hook this brand's buyers like, one with a hook they do not, and two others, so there is something to compare.
  const ranked = rng.shuffle(possible), good = ranked.filter((h) => liked(h) > 0), bad = ranked.filter((h) => liked(h) < 0), plain = ranked.filter((h) => liked(h) === 0);
  const order = [...new Set([...good.slice(0, 1), ...plain.slice(0, 1), ...bad.slice(0, 1), ...good.slice(1), ...plain.slice(1), ...bad.slice(1)])];
  // A second ad of the same kind only where there would be too few to compare
  const openings = [...order, ...order].flatMap((hookType, turn): { hookType: AdTraits["hookType"]; line: Line }[] => {
    const left = material.hooks[hookType]!.filter(isNew);
    if (left.length === 0 || mine.length >= (turn < order.length ? o.most : ENOUGH_ADS)) return [];
    const line = rng.pick(left.slice(0, 3));
    mine.push(same(line.forms[0]!));
    return [{ hookType, line }];
  });
  if (openings.length === 0) return { concepts: [], ads: [], openings: [] };
  for (const line of material.spare.filter(isNew)) if (mine.length < ENOUGH_ADS) { mine.push(same(line.forms[0]!)); openings.push({ hookType: "statement", line }); }
  const styles = rng.shuffle<AdTraits["style"]>(["product_photo", "lifestyle", "ugc", "graphic"]), button = i.buttons?.[goal] ?? DEFAULT_BUTTONS[goal];
  const videoFirst = platforms.filter((p) => (i.bestFormats?.[`${goal}:${p}`] ?? DEFAULT_SETTINGS.bestFormats[p])[0] === "video").length >= platforms.length / 2;
  const formats: AdFormat[] = rng.shuffle<AdFormat>(videoFirst ? ["video", "video", "image", "image"] : ["image", "image", "video", "carousel"]);
  const limit = (p: Platform, field: "headline" | "body"): number => i.limits?.[p]?.[field] ?? (field === "headline" ? HEADLINE : BODY);

  const drafts = openings.map(({ hookType, line }, n) => {
    const opening = line.forms.find((f) => letters(f) <= OPENING)!, style = styles[n % styles.length]!, format = formats[n % formats.length]!;
    const fresh = (l: Line): boolean => !line.forms.some((f) => alike(f, l.body ?? l.forms[0]!, o.name)), often = (l: Line): number => o.heard.get(l.body ?? "") ?? 0;
    const rarest = (list: Line[]): Line[] => list.map((l, at) => ({ l, at })).sort((a, b) => often(a.l) - often(b.l) || a.at - b.at).map((x) => x.l);
    const deals = rarest(material.extras.filter((l) => l.offer && fresh(l))), proofs = rarest(material.extras.filter((l) => l.proof && !l.offer && fresh(l)));
    const withOffer = line.offer || (deals.length > 0 && rng.chance(0.55)), withProof = line.proof || (proofs.length > 0 && rng.chance(0.45));
    const extra = [...(withOffer && !line.offer ? deals.slice(0, 1) : []), ...(withProof && !line.proof ? proofs.slice(0, 1) : [])], about = rarest(material.about.filter(fresh));
    const seconds = format === "video" ? rng.pick([9, 12, 15, 20]) : null;
    // What the ad adds comes first in line for the room there is, and after the words about the product in the text
    const spoken = new Set<string>(), write = (p: Platform): string => {
      const chosen: { text: string; at: number }[] = [], room = Math.min(limit(p, "body"), BODY);
      for (const [l, at] of [...extra.map((l) => [l, 1] as const), ...about.map((l) => [l, 0] as const), ...deals.map((l) => [l, 1] as const), ...proofs.map((l) => [l, 1] as const)]) {
        if (chosen.length >= (room > 130 ? 3 : 2) || (chosen.length > 0 && at === 1 && !extra.includes(l))) break;
        if (l.body && !chosen.some((x) => alike(x.text, l.body!, o.name)) && letters([...chosen.map((x) => x.text), l.body].join(" ")) <= room) chosen.push({ text: l.body, at });
      }
      for (const x of chosen) spoken.add(x.text);
      const text = chosen.sort((a, b) => a.at - b.at).map((x) => x.text).join(" ");
      // Some platforms need a text. The name of the product and who makes it is always true
      return text || [o.name === i.brand.name ? `${i.brand.name}.` : `${o.name}, ${i.brand.name}.`].find((t) => same(t) !== same(opening) && letters(t) <= room) || "";
    };
    const bodies = new Map(platforms.map((p) => [p, write(p)] as const)), body = (p: Platform): string => bodies.get(p)!;
    for (const t of spoken) o.heard.set(t, (o.heard.get(t) ?? 0) + 1);
    const shown = { price: line.price || extra.some((e) => e.price), proof: withProof, offer: withOffer }, longest = [...bodies.values()].reduce((a, b) => (letters(b) > letters(a) ? b : a));
    const traits: AdTraits = {
      hookType, format, style, angle: hookType === "offer" ? "price" : withProof ? "proof" : o.hasPain ? "problem" : "benefit", framework: pickFramework(i, hookType, rng) ?? "", hasPerson: style === "ugc" || (style === "lifestyle" && rng.chance(0.6)),
      hasPrice: shown.price, hasProof: shown.proof, realProductPhoto: style === "product_photo" || style === "lifestyle" || rng.chance(0.3), concreteOffer: shown.offer, lengthSeconds: seconds, wordCount: words(`${opening} ${longest}`),
    };
    const headline = (p: Platform): string => [...line.forms, ...material.plain].find((f) => letters(f) <= limit(p, "headline")) ?? [...material.plain].sort((a, b) => letters(a) - letters(b))[0]!;
    const sub = [...extra, ...about.slice(0, 1)].map((l) => l.forms.find((f) => letters(f) <= HEADLINE) ?? (l.body && letters(l.body) <= HEADLINE ? asHeadline(l.body) : null)).find((t) => t && t !== opening && !material.plain.includes(t)) ?? null;
    const offer = shown.offer ? (line.offer ? line : extra.find((e) => e.offer)) : null;
    return { key: `${o.key}-a${n + 1}`, line, opening, headline, body, sub, offer: offer ? (offer.forms[0] ?? offer.body ?? "") : "", style, format, traits, seconds, factIds: [...new Set([line, ...extra].flatMap((l) => l.factIds))] };
  });

  // The twins notice what is on the page, not what the buyers will really do.
  const scores = new Map(drafts.map((d) => [d.key, Math.round(Math.min(4.8, Math.max(1.6, 3.15 + (d.traits.concreteOffer ? 0.2 : -0.1) + (d.traits.hasProof ? 0.2 : -0.1) + 0.25 * liked(d.traits.hookType) + 0.42 * rng.normal())) * 100) / 100]));
  const rankOf = (key: string): number => 1 + [...scores.values()].filter((v) => v > scores.get(key)!).length;
  const appeals = new Map(platforms.map((platform) => [platform, hiddenAppeals({
    platform, goal, judgeAccuracy: i.judgeAccuracy, seed: hash(i.seed, o.key), taste, ...(i.bestFormats?.[`${goal}:${platform}`] ? { bestFormats: i.bestFormats[`${goal}:${platform}`]! } : {}),
    ads: drafts.map((d) => ({ key: d.key, traits: d.traits, twinScore: scores.get(d.key)! })),
  })]));
  const average = (key: string): number => platforms.reduce((sum, p) => sum + appeals.get(p)![key]!.appeal, 0) / platforms.length;
  const weakest = drafts.reduce((a, b) => (average(b.key) < average(a.key) ? b : a)).key;
  const pausedAt = new Date(o.startsAt.getTime() + rng.int(8, 11) * DAY + rng.int(0, 5) * 3_600_000);

  const site = i.brand.website?.replace(/^https?:\/\/(www\.)?/, "").replace(/\/.*$/, "") ?? null;
  return {
    openings: mine,
    concepts: drafts.map((d) => ({
      key: `${d.key}-c`, frameworkKey: d.traits.framework || null, angle: d.traits.angle, hook: d.opening, offer: d.offer, button, visualIdea: VISUALS[d.style], format: d.format, factIds: d.factIds,
      buyerPhrase: d.line.phrase, score: scores.get(d.key)!, rank: rankOf(d.key),
    })),
    ads: drafts.map((d, n): HistoryAd => {
      const copy = (p: Platform): PlatformCopy => ({ headline: d.headline(p), body: d.body(p), button, brandName: i.brand.name, displayUrl: site });
      return {
        key: d.key, conceptKey: `${d.key}-c`, name: d.opening, format: d.format, traits: d.traits, factIds: d.factIds, explores: n === drafts.length - 1, videoSeconds: d.seconds,
        // A price that already stands in the opening is not repeated next to it
        copy: { platforms: Object.fromEntries(platforms.map((p) => [p, copy(p)])), overlay: { headline: d.opening, sub: d.sub, price: d.traits.hasPrice && !d.line.price ? o.price : null, button } },
        judgeScore: scores.get(d.key)!, judgeRank: rankOf(d.key), launchedAt: o.startsAt.toISOString(), pausedAt: o.pauseWeak && drafts.length > 2 && d.key === weakest && pausedAt < o.endsAt ? pausedAt.toISOString() : null,
        appeal: Object.fromEntries(platforms.map((p) => [p, appeals.get(p)![d.key]!])),
      };
    }),
  };
}
function pickFramework(i: HistoryInput, hook: string, rng: Rng): string | null {
  if (!i.frameworks?.length) return null;
  const fitting = i.frameworks.filter((f) => f.hookTypes.includes(hook));
  return rng.pick(fitting.length > 0 ? fitting : i.frameworks).key;
}

/** Turns a planned campaign into simulator input. `ids` returns the platform's own ID for a campaign, group or ad. */
export function historyToSim(c: HistoryCampaign, ids: (i: { platform: Platform; level: "campaign" | "group" | "ad"; key: string }) => string): SimGroupInput[] {
  return c.groups.flatMap((g) => c.platforms.map((platform): SimGroupInput => ({
    externalId: ids({ platform, level: "group", key: g.key }), campaignExternalId: ids({ platform, level: "campaign", key: c.key }), key: g.key, campaignKey: c.key, platform, goal: c.goal,
    budget: g.budgets[platform]!.map(({ at, dailyBudget }): BudgetChange => ({ at, dailyBudget })), audienceSize: g.audienceSize[platform]!, targeting: g.targeting, endsAt: c.endedAt,
    ads: g.ads.map((a) => {
      const timeline: PhaseEvent[] = [{ at: a.launchedAt, phase: "live" }, ...(a.pausedAt ? [{ at: a.pausedAt, phase: "paused" as const }] : [])];
      return { externalId: ids({ platform, level: "ad", key: a.key }), key: a.key, appeal: a.appeal[platform]!.appeal, isVideo: a.format === "video", videoSeconds: a.videoSeconds, launchedAt: a.launchedAt, timeline };
    }),
  })));
}
