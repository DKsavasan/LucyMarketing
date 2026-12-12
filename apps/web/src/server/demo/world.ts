import "server-only";
import { addDays, AudienceTargeting, startOfDay, type EntityLevel, type Goal, type Platform } from "@marketone/core";
import type { Row } from "@marketone/core/db";
import { phaseAt, reviewTimeline, REVIEW_REASONS, simulate, type SimAdInput, type SimGroupInput, type SimPhase, type Simulation } from "@marketone/simulator";
import { must, ok, serviceDb } from "@/server/db.ts";
import { memo } from "@/server/memo.ts";
import { benchmarkRows } from "@/server/results/reference.ts";
import { chunk, pages } from "@/server/results/rpc.ts";
import { groupBy } from "@/server/results/util.ts";
import { convert } from "@/server/plan/fx.ts";
import { fxRates, pinAds, pinGroups } from "./pins.ts";
import { demoSettings, type DemoSettings } from "./settings.ts";
import { demoDb, type EntityEventRow, type PinnedAppeal, type PinnedProfile, type SimGroupRow } from "./tables.ts";
import { adTimeline, budgetsOf, isPausedAt, parentTimeline, phaseFromChildren } from "./timeline.ts";

const ENTITY = "id, workspace_id, campaign_id, connection_id, platform, level, external_id, parent_external_id, group_id, ad_id, plain_status, daily_budget, created_at" as const;
type Entity = Pick<Row<"platform_entities">, "id" | "workspace_id" | "campaign_id" | "connection_id" | "platform" | "level" | "external_id" | "parent_external_id" | "group_id" | "ad_id" | "plain_status" | "daily_budget" | "created_at">;
const CAMPAIGN = "id, workspace_id, brand_id, goal, currency, product_id, status, ends_on, ended_at, launched_at, is_history" as const;
type Campaign = Pick<Row<"campaigns">, "id" | "workspace_id" | "brand_id" | "goal" | "currency" | "product_id" | "status" | "ends_on" | "ended_at" | "launched_at" | "is_history">;
interface Account { id: string; platform: Platform; currency: string; timezone: string }

/** Everything the demo platforms know about one workspace: its objects and what happened to them. */
export interface World { workspaceId: string; entities: Entity[]; byExternalId: Map<string, Entity>; campaigns: Map<string, Campaign>; accounts: Map<string, Account>; events: Map<string, EntityEventRow[]> }

async function readWorld(workspaceId: string): Promise<World> {
  const db = serviceDb();
  const [entities, accounts, events] = await Promise.all([
    pages<Entity>((from, to) => db.from("platform_entities").select(ENTITY).eq("workspace_id", workspaceId).eq("is_demo", true).order("created_at").order("id").range(from, to)),
    db.from("ad_connections").select("id, platform, currency, timezone").eq("workspace_id", workspaceId).then(must),
    pages<EntityEventRow>((from, to) => demoDb(db).from("demo_entity_events").select("*").eq("workspace_id", workspaceId).order("id").range(from, to)),
  ]);
  const ids = [...new Set(entities.map((e) => e.campaign_id))];
  const campaigns = (await Promise.all(chunk(ids, 100).map((part) => db.from("campaigns").select(CAMPAIGN).in("id", part).then(must)))).flat();
  return {
    workspaceId, entities, byExternalId: new Map(entities.map((e) => [e.external_id, e])), campaigns: new Map(campaigns.map((c) => [c.id, c])),
    accounts: new Map(accounts.map((a) => [a.id, { ...a, platform: a.platform as Platform }])), events: groupBy(events, (e) => e.entity_id),
  };
}

// A pull asks for many reports at once; they all describe the same moment
const recent = memo<World>(1500, 50);
export const forgetWorld = (workspaceId: string): void => recent.delete(workspaceId);
export async function worldFor(workspaceId: string, o: { fresh?: boolean; externalIds?: string[] } = {}): Promise<World> {
  if (o.fresh) recent.delete(workspaceId);
  const world = await recent.get(workspaceId, () => readWorld(workspaceId));
  if (o.fresh || !o.externalIds?.some((id) => !world.byExternalId.has(id))) return world;
  recent.delete(workspaceId);
  return recent.get(workspaceId, () => readWorld(workspaceId));
}

const eventsOf = (w: World, e: Entity | undefined): EntityEventRow[] => (e ? (w.events.get(e.id) ?? []) : []);
const submittedAt = (w: World, e: Entity): string | null => eventsOf(w, e).find((x) => x.kind === "submitted")?.at ?? null;

/** The moment a campaign stops on this account: the end of its last day there, or earlier when somebody ended it. */
export function endOf(c: Pick<Campaign, "ends_on" | "ended_at">, timezone: string): number {
  const planned = c.ends_on ? startOfDay(addDays(c.ends_on, 1), timezone).getTime() : Infinity;
  return Math.min(planned, c.ended_at ? Date.parse(c.ended_at) : Infinity);
}

/**
 * Plans the review of every ad that was switched on and has not been planned yet, and saves it, so the answer never changes however often it is asked.
 * The platform chosen on the demo page sends back one ad per campaign.
 */
export async function planReviews(world: World, platform: Platform): Promise<boolean> {
  const waiting = world.entities.filter((e) => e.platform === platform && e.level === "ad" && e.ad_id && submittedAt(world, e) && !eventsOf(world, e).some((x) => x.kind === "in_review") && !world.campaigns.get(e.campaign_id)?.is_history);
  if (waiting.length === 0) return false;
  const db = serviceDb(), settings = await demoSettings(world.workspaceId);
  const ads = new Map((await Promise.all(chunk([...new Set(waiting.map((e) => e.ad_id!))], 100).map((ids) => db.from("ads").select("id, format, sim_ads (components)").in("id", ids).then(must)))).flat().map((a) => [a.id, a]));
  for (const [campaignId, own] of groupBy(waiting, (e) => e.campaign_id)) {
    const campaign = world.campaigns.get(campaignId)!;
    const { groups } = await pinned(world, campaign, own);
    const keys = await adKeys(own.map((e) => e.ad_id!));
    const inOrder = [...own].sort((a, b) => (keys.get(a.ad_id!) ?? "").localeCompare(keys.get(b.ad_id!) ?? "", "en", { numeric: true }) || a.external_id.localeCompare(b.external_id));
    const sentBack = world.entities.some((e) => e.campaign_id === campaignId && e.platform === platform && eventsOf(world, e).some((x) => x.kind === "rejected"));
    const victim = settings.rejectPlatform === platform && !sentBack ? inOrder[settings.seed % inOrder.length]! : null;
    const still = victim && ads.get(victim.ad_id!)?.format;
    // Reviewers only complain about things the ad has
    const reasons = REVIEW_REASONS[platform].filter((r) => (r.field === "media.video" ? still === "video" : r.field.startsWith("media.") ? still !== "text" && still !== "video" : true));
    const plan = reviewTimeline({ platform, adIds: inOrder.map((e) => e.id), seed: `${groups[0]?.seed ?? settings.seed}|${groups[0]?.campaign_key ?? ""}`, speed: speedOf(settings), rejectAdIds: victim ? [victim.id] : [], ...(reasons.length ? { reasons } : {}) });
    const rows = inOrder.flatMap((e) => {
      const from = Date.parse(submittedAt(world, e)!);
      return plan.ads[e.id]!.filter((x) => x.phase !== "submitted").map((x) => ({ workspace_id: world.workspaceId, entity_id: e.id, kind: x.phase, at: new Date(from + x.simMs).toISOString(), reason: x.reason?.text ?? null }));
    });
    const { error } = await demoDb(db).from("demo_entity_events").insert(rows);
    // Two status calls can plan the same review at once; the first one counts
    if (error && error.code !== "23505") throw new Error(`Database: ${error.message}`);
  }
  return true;
}

/** A review is watched in real seconds. However fast the clock runs, it never takes more than about a simulated day. */
const FASTEST_REVIEW = 4_000;
/** Demo seconds per real second. During a fast run the clock stands still inside each tick, so its average counts. */
const speedOf = ({ run, clockSpeed }: DemoSettings): number => Math.min(FASTEST_REVIEW, Math.max(1, run?.status === "playing" ? (run.days * 86_400) / run.realSeconds : clockSpeed));

async function adKeys(adIds: string[]): Promise<Map<string, string>> {
  const rows = (await Promise.all(chunk([...new Set(adIds)], 100).map((ids) => serviceDb().from("sim_ads").select("ad_id, components").in("ad_id", ids).then(must)))).flat();
  return new Map(rows.map((r) => [r.ad_id, (r.components as unknown as PinnedAppeal).key]));
}

async function pinned(world: World, campaign: Campaign, entities: Entity[]): Promise<{ groups: SimGroupRow[] }> {
  const groupIds = [...new Set(entities.flatMap((e) => e.group_id ?? []))], adIds = [...new Set(entities.flatMap((e) => (e.level === "ad" && e.ad_id ? [e.ad_id] : [])))];
  const launched = entities.flatMap((e) => submittedAt(world, e) ?? []).sort()[0] ?? campaign.launched_at ?? new Date().toISOString();
  const groups = await pinGroups(campaign, groupIds, { now: new Date(launched), currencies: [...world.accounts.values()].map((a) => a.currency) });
  if (adIds.length) await pinAds(campaign, groups, adIds);
  return { groups };
}

export interface SimCampaign { campaign: Campaign; sim: Simulation; groups: Map<string, Entity> }
/** One campaign as the simulator plays it, on every platform asked for. Null when none of its ads was ever switched on. */
export async function simulateCampaign(world: World, campaignId: string, now: Date, platforms?: Platform[]): Promise<SimCampaign | null> {
  const campaign = world.campaigns.get(campaignId);
  if (!campaign) return null;
  const entities = world.entities.filter((e) => e.campaign_id === campaignId && (!platforms || platforms.includes(e.platform as Platform)));
  const running = entities.filter((e) => e.level === "ad" && e.ad_id && e.group_id && submittedAt(world, e));
  if (running.length === 0) return null;
  const { groups: pins } = await pinned(world, campaign, running);
  const db = serviceDb(), adIds = [...new Set(running.map((e) => e.ad_id!))];
  const [ads, budgets, rates, benchmarks] = await Promise.all([
    Promise.all(chunk(adIds, 100).map((ids) => db.from("ads").select("id, format, traits, sim_ads (components)").in("id", ids).then(must))).then((x) => new Map(x.flat().map((a) => [a.id, a]))),
    db.from("budget_allocations").select("group_id, platform, daily_budget").eq("campaign_id", campaignId).then(must), fxRates(), benchmarkRows(),
  ]);

  const groupEntities = new Map<string, Entity>(), inputs: SimGroupInput[] = [];
  for (const [parentId, own] of groupBy(running, (e) => `${e.connection_id}|${e.parent_external_id ?? e.group_id}`)) {
    const first = own[0]!, pin = pins.find((p) => p.group_id === first.group_id), account = world.accounts.get(first.connection_id);
    if (!pin || !account) continue;
    const platform = first.platform as Platform, siblings = entities.filter((e) => e.level === "group" && e.platform === platform && e.group_id === first.group_id);
    const group = siblings.find((e) => `${e.connection_id}|${e.external_id}` === parentId) ?? siblings[0];
    if (!group) continue;
    const top = entities.find((e) => e.level === "campaign" && e.connection_id === first.connection_id), part = siblings.indexOf(group);
    const launched = own.map((e) => submittedAt(world, e)!).sort()[0]!;
    const allocation = budgets.find((b) => b.group_id === first.group_id && b.platform === platform);
    const changes = budgetsOf(eventsOf(world, group));
    const daily = Number(group.daily_budget ?? (allocation ? convert(Number(allocation.daily_budget), campaign.currency, account.currency, rates) ?? allocation.daily_budget : 0));
    groupEntities.set(group.external_id, group);
    inputs.push({
      externalId: group.external_id, campaignExternalId: top?.external_id ?? campaignId, key: part > 0 ? `${pin.group_key}#${part + 1}` : pin.group_key, campaignKey: pin.campaign_key, platform, goal: campaign.goal as Goal,
      // Set when the group was made, before its ads start, so the first amount always counts from the start
      budget: changes.length ? [{ at: changes[0]!.at < launched ? changes[0]!.at : launched, dailyBudget: changes[0]!.dailyBudget }, ...changes.slice(1)] : [{ at: launched, dailyBudget: daily }],
      audienceSize: (pin.audience as Record<string, number>)[platform] ?? 1_000_000, targeting: AudienceTargeting.parse(pin.targeting), endsAt: Number.isFinite(endOf(campaign, account.timezone)) ? endOf(campaign, account.timezone) : null,
      timeline: parentTimeline(launched, eventsOf(world, top), eventsOf(world, group)), timezone: account.timezone, currency: account.currency,
      ads: own.map((e): SimAdInput => {
        const ad = ads.get(e.ad_id!)!, hidden = (ad.sim_ads as unknown as { components: unknown } | null)?.components as PinnedAppeal | undefined;
        return { externalId: e.external_id, key: hidden?.key ?? e.ad_id!, appeal: hidden?.platforms[platform]?.appeal ?? 0, isVideo: ad.format === "video", videoSeconds: (ad.traits as { lengthSeconds?: number | null } | null)?.lengthSeconds ?? null, launchedAt: submittedAt(world, e)!, timeline: adTimeline(eventsOf(world, e)) };
      }).sort((a, b) => (a.key! < b.key! ? -1 : 1)),
    });
  }
  if (inputs.length === 0) return null;
  const pin = pins[0]!, profile = pin.profile as unknown as PinnedProfile, account = world.accounts.get(running[0]!.connection_id)!;
  const sim = simulate(inputs, {
    profile: { age: profile.age, industry: profile.industry, country: profile.country, currency: profile.currency, timezone: account.timezone, aov: profile.aov, startedAt: profile.startedAt },
    benchmarks, seed: Number(pin.seed), now, fx: { ...rates, ...profile.fx },
  });
  return { campaign, sim, groups: groupEntities };
}

export interface Status { externalId: string; level: EntityLevel; phase: SimPhase; reason: string | null }
/**
 * Where each object stands. An object only answers for itself: an ad in a paused group still says whether the ad is on. Saving the answer
 * can therefore never look like somebody paused or started it.
 */
export async function statuses(world: World, platform: Platform, externalIds: string[], now: Date): Promise<Status[]> {
  const t = now.getTime(), wanted = externalIds.flatMap((id) => { const e = world.byExternalId.get(id); return e && e.platform === platform ? [e] : []; });
  const ofAd = (e: Entity): { phase: SimPhase; reason: string | null } => {
    const at = submittedAt(world, e) ? phaseAt(adTimeline(eventsOf(world, e)), now) : null;
    return { phase: at?.phase ?? "paused", reason: at?.phase === "rejected" ? (at.reason ?? null) : null };
  };
  const over = (e: Entity) => { const c = world.campaigns.get(e.campaign_id), a = world.accounts.get(e.connection_id); return !!c && !!a && (c.status === "ended" || t >= endOf(c, a.timezone)); };
  const sims = new Map<string, Promise<SimCampaign | null>>();
  const simOf = (id: string) => sims.get(id) ?? (sims.set(id, simulateCampaign(world, id, now, [platform])), sims.get(id)!);

  return Promise.all(wanted.map(async (e): Promise<Status> => {
    const level = e.level as EntityLevel, base = { externalId: e.external_id, level, reason: null };
    if (level === "ad") { const s = ofAd(e); return { ...base, ...s, phase: s.phase !== "rejected" && over(e) ? "ended" : s.phase }; }
    if (over(e)) return { ...base, phase: "ended" };
    const children = world.entities.filter((x) => x.level === "ad" && x.connection_id === e.connection_id && x.campaign_id === e.campaign_id && (level === "campaign" || x.parent_external_id === e.external_id) && submittedAt(world, x));
    if (!submittedAt(world, e) || isPausedAt(eventsOf(world, e), t)) return { ...base, phase: "paused" };
    const phase = children.length ? phaseFromChildren(children.map((x) => ofAd(x).phase)) : "submitted";
    if (level === "campaign" || phase !== "live") return { ...base, phase };
    return { ...base, phase: (await simOf(e.campaign_id))?.sim.learning(e.external_id)?.done ? "live" : "learning" };
  }));
}

/** Campaigns that own these objects, or every launched one with this goal when none are named. */
export function campaignsOf(world: World, platform: Platform, i: { externalIds?: string[]; goal: Goal }): string[] {
  const own = i.externalIds ? i.externalIds.flatMap((id) => world.byExternalId.get(id) ?? []) : world.entities.filter((e) => world.campaigns.get(e.campaign_id)?.goal === i.goal);
  return [...new Set(own.filter((e) => e.platform === platform).map((e) => e.campaign_id))];
}
