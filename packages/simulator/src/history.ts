import type { AdCopy, AdFormat, AdTraits, AudienceTargeting, BuyerBrief, Goal, Platform, PlatformCopy } from "@marketone/core";
import { brandTaste, hiddenAppeals, type Appeal, type BrandTaste } from "./appeal.ts";
import { DAY, LocalHours, type Instant } from "./clock.ts";
import { hash, Rng } from "./rng.ts";
import { DEFAULT_SETTINGS } from "./settings.ts";
import { estimateAudience } from "./slices.ts";
import type { BudgetChange, PhaseEvent, SimGroupInput } from "./types.ts";

export interface HistoryProduct { id: string; name: string; description?: string | null; priceText?: string | null; url?: string | null; bestSeller?: boolean }
export interface HistoryFact { id: string; kind: string; text: string; quote?: string | null; attribution?: string | null; productId?: string | null }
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
  /** Longest text each platform takes, from platform_rules. Text is cut at a word. */
  limits?: Partial<Record<Platform, { headline?: number; body?: number }>>;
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

/** Cuts at a whole word and drops dangling punctuation. */
function fit(text: string, max: number | undefined): string {
  const clean = text.replace(/\s+/g, " ").trim();
  const letters = [...clean];
  if (!max || letters.length <= max) return clean;
  const cut = letters.slice(0, max + 1).join(""), space = cut.lastIndexOf(" ");
  return (space > max * 0.5 ? cut.slice(0, space) : letters.slice(0, max).join("")).replace(/[\s,;:.\-–(]+$/u, "");
}
const words = (t: string): number => t.split(/\s+/).filter(Boolean).length;

interface Line { text: string; factIds: string[]; phrase: string | null; proof: boolean; price: boolean; offer: boolean }
const PROOF: ReadonlySet<string> = new Set(["review", "rating", "press", "customer", "award", "number", "guarantee"]);
const OFFER: ReadonlySet<string> = new Set(["offer", "delivery", "price", "guarantee", "returns"]);

/** Opening lines for each hook, taken word for word from the brand's facts, products and buyers. A hook with no source is left out. */
function hookLines(i: HistoryInput, product: HistoryProduct | null, persona: HistoryPersona): Partial<Record<AdTraits["hookType"], Line[]>> {
  const facts = i.facts.filter((f) => !f.productId || !product || f.productId === product.id), out: Partial<Record<AdTraits["hookType"], Line[]>> = {};
  const line = (text: string, o: Partial<Line> = {}): Line => ({ text, factIds: [], phrase: null, proof: false, price: false, offer: false, ...o });
  const fromFact = (f: HistoryFact): Line => line(f.text, { factIds: [f.id], proof: PROOF.has(f.kind), price: f.kind === "price", offer: OFFER.has(f.kind) });
  const add = (k: AdTraits["hookType"], lines: Line[]): void => { if (lines.length > 0) out[k] = lines; };
  const name = product?.name ?? i.brand.name;

  add("testimonial", facts.filter((f) => f.quote).map((f) => line(`“${f.quote!.trim().replace(/^["“”']+|["“”']+$/g, "")}”${f.attribution ? ` ${f.attribution}` : ""}`, { factIds: [f.id], proof: true })));
  add("number", facts.filter((f) => /\d/.test(f.text) && !OFFER.has(f.kind)).map(fromFact));
  add("offer", [...facts.filter((f) => OFFER.has(f.kind)).map(fromFact), ...(product?.priceText ? [line(`${product.name}, ${product.priceText}`, { price: true, offer: true })] : [])]);
  add("question", [...persona.brief.phrases, ...persona.brief.objections].filter((p) => p.trim().endsWith("?")).map((p) => line(p, { phrase: p })));
  add("story", persona.brief.situation ? [line(persona.brief.situation, { phrase: persona.brief.situation })] : []);
  add("contrast", persona.brief.pains.map((p) => line(p, { phrase: p })));
  add("how_to", persona.brief.desiredResult ? [line(`${name}: ${persona.brief.desiredResult}`)] : []);
  add("statement", [...facts.filter((f) => f.kind === "benefit" || f.kind === "spec").map(fromFact), line(product?.description || i.brand.oneLiner)]);
  return out;
}

const VISUALS: Record<AdTraits["style"], string> = {
  product_photo: "The product alone, close up, on a plain background", lifestyle: "The product in use in an everyday place", ugc: "Filmed on a phone by someone using it",
  graphic: "Large words on a flat brand colour with a small product picture", illustration: "A simple drawing of the product", screen: "The product's screen in someone's hand",
};

/**
 * Two or three finished campaigns an established account could have run, built only from the brand's own words.
 * The hidden appeal follows the brand's fixed taste, so some traits really do win again and again and can be learned.
 */
export function planHistory(i: HistoryInput): History {
  if (i.platforms.length === 0) throw new Error("Pick at least one platform for the history");
  if (i.personas.length === 0) throw new Error("The history needs at least one persona");
  const taste = brandTaste(i.seed), days = Math.min(90, Math.max(60, Math.round(i.days ?? 75)));
  const zone = LocalHours.for(i.timezone), today = zone.dayOf(i.now), count = days >= 75 ? 3 : 2;
  const products = [...i.products].sort((a, b) => Number(b.bestSeller ?? false) - Number(a.bestSeller ?? false));
  const date = (day: number): string => new Date(day * DAY).toISOString().slice(0, 10);
  const length = Math.floor((days - 3) / count), campaigns: HistoryCampaign[] = [];

  for (let c = 0; c < count; c++) {
    const r = Rng.of("history", i.seed, c), first = today - days + c * length, last = first + length - 1 - r.int(2, 4);
    const startsAt = zone.at(first, r.int(8, 11)), endsAt = zone.at(last + 1);
    const goal = i.goals[0] === undefined ? "traffic" : c === 0 && i.goals.length > 1 && count > 2 ? i.goals[1]! : i.goals[0];
    const product = products[c % Math.max(1, products.length)] ?? null;
    const platforms = c === 0 ? i.platforms.slice(0, Math.max(1, Math.min(3, i.platforms.length))) : i.platforms;
    const people = i.personas.length > 1 ? [i.personas[c % i.personas.length]!, i.personas[(c + 1) % i.personas.length]!] : [i.personas[0]!];
    const campaignKey = `history-${c + 1}`, daily = i.dailyBudget * (0.8 + 0.2 * c);
    const weights = platforms.map(() => r.between(0.75, 1.25)), weightSum = weights.reduce((a, b) => a + b, 0);

    const groups = people.map((persona, g): HistoryGroup => {
      const key = `${campaignKey}-g${g + 1}`, isTest = g === 1, share = people.length === 1 ? 1 : isTest ? 0.3 : 0.7;
      const ads = planAds(i, { key, goal, product, persona, platforms, taste, rng: Rng.of("history", i.seed, key), startsAt, endsAt, pauseWeak: g === 0 });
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
    campaigns.push({
      key: campaignKey, name: `${product?.name ?? i.brand.name}, ${new Intl.DateTimeFormat("en", { month: "long", timeZone: i.timezone }).format(startsAt)}`, goal, productId: product?.id ?? null, landingUrl: product?.url ?? i.brand.website,
      startsOn: date(first), endsOn: date(last), launchedAt: startsAt.toISOString(), endedAt: endsAt.toISOString(), totalBudget: Math.round(total), currency: i.currency, platforms, groups,
    });
  }
  return { campaigns, taste };

  function round(v: number): number { return v >= 1000 ? Math.round(v) : Math.round(v * 100) / 100; }
  function spendPlanned(list: { at: string; dailyBudget: number }[], end: Date): number {
    return list.reduce((sum, b, n) => sum + (b.dailyBudget * ((n + 1 < list.length ? Date.parse(list[n + 1]!.at) : end.getTime()) - Date.parse(b.at))) / DAY, 0);
  }
}

function planAds(i: HistoryInput, o: { key: string; goal: Goal; product: HistoryProduct | null; persona: HistoryPersona; platforms: Platform[]; taste: BrandTaste; rng: Rng; startsAt: Date; endsAt: Date; pauseWeak: boolean }): Pick<HistoryGroup, "concepts" | "ads"> {
  const { rng, goal, product, persona, platforms, taste } = o, lines = hookLines(i, product, persona);
  const possible = Object.keys(lines) as AdTraits["hookType"][], liked = (h: string): number => taste.find((t) => t.trait === "hookType" && t.value === h)?.effect ?? 0;
  // One ad with a hook this brand's buyers like, one with a hook they do not, and two others, so there is something to compare.
  const ranked = rng.shuffle(possible), good = ranked.filter((h) => liked(h) > 0), bad = ranked.filter((h) => liked(h) < 0), plain = ranked.filter((h) => liked(h) === 0);
  const hooks = [...new Set([...good.slice(0, 1), ...plain.slice(0, 1), ...bad.slice(0, 1), ...good.slice(1), ...plain.slice(1)])].slice(0, 4);
  const styles = rng.shuffle<AdTraits["style"]>(["product_photo", "lifestyle", "ugc", "graphic"]), button = i.buttons?.[goal] ?? DEFAULT_BUTTONS[goal];
  const videoFirst = platforms.filter((p) => (i.bestFormats?.[`${goal}:${p}`] ?? DEFAULT_SETTINGS.bestFormats[p])[0] === "video").length >= platforms.length / 2;
  const formats: AdFormat[] = rng.shuffle<AdFormat>(videoFirst ? ["video", "video", "image", "image"] : ["image", "image", "video", "carousel"]);
  const offerFact = lines.offer?.[0], proofFact = [...(lines.testimonial ?? []), ...(lines.number ?? []).filter((l) => l.proof)][0];

  const drafts = hooks.map((hookType, n) => {
    const line = rng.pick(lines[hookType]!), style = styles[n % styles.length]!, format = formats[n % formats.length]!;
    const withOffer = line.offer || (offerFact !== undefined && rng.chance(0.55)), withProof = line.proof || (proofFact !== undefined && rng.chance(0.45));
    const extra = [...(withOffer && !line.offer && offerFact ? [offerFact] : []), ...(withProof && !line.proof && proofFact ? [proofFact] : [])];
    const about = product?.description || i.brand.whatTheySell || i.brand.oneLiner;
    const body = [line.text, ...extra.map((e) => e.text), ...(extra.length === 0 && about !== line.text ? [about] : [])].join("\n");
    const seconds = format === "video" ? rng.pick([9, 12, 15, 20]) : null;
    const traits: AdTraits = {
      hookType, format, style, angle: hookType === "offer" ? "price" : withProof ? "proof" : persona.brief.pains[0] ? "problem" : "benefit", framework: pickFramework(i, hookType, rng) ?? "", hasPerson: style === "ugc" || (style === "lifestyle" && rng.chance(0.6)),
      hasPrice: line.price || extra.some((e) => e.price), hasProof: withProof, realProductPhoto: style === "product_photo" || style === "lifestyle" || rng.chance(0.3), concreteOffer: withOffer, lengthSeconds: seconds, wordCount: words(body),
    };
    return { key: `${o.key}-a${n + 1}`, line, extra, body, style, format, traits, seconds, factIds: [...new Set([line, ...extra].flatMap((l) => l.factIds))], about };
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
    concepts: drafts.map((d) => ({
      key: `${d.key}-c`, frameworkKey: d.traits.framework || null, angle: d.traits.angle, hook: d.line.text, offer: offerFact && d.traits.concreteOffer ? offerFact.text : "", button, visualIdea: VISUALS[d.style], format: d.format, factIds: d.factIds,
      buyerPhrase: d.line.phrase, score: scores.get(d.key)!, rank: rankOf(d.key),
    })),
    ads: drafts.map((d, n): HistoryAd => {
      const copy = (p: Platform): PlatformCopy => ({ headline: fit(d.line.text, i.limits?.[p]?.headline ?? 60), body: fit(d.body, i.limits?.[p]?.body), button, brandName: i.brand.name, displayUrl: site });
      return {
        key: d.key, conceptKey: `${d.key}-c`, name: fit(`${product?.name ?? i.brand.name}: ${d.line.text}`, 60), format: d.format, traits: d.traits, factIds: d.factIds, explores: n === drafts.length - 1, videoSeconds: d.seconds,
        copy: { platforms: Object.fromEntries(platforms.map((p) => [p, copy(p)])), overlay: { headline: fit(d.line.text, 48), sub: d.extra[0] ? fit(d.extra[0].text, 60) : null, price: d.traits.hasPrice ? product?.priceText ?? null : null, button } },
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
