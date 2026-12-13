import "server-only";
import { addDays, dateInZone, formatMoney, targetMetricFor, type AdCopy, type CampaignPlan, type ConceptDraft, type Platform, type VisualSpec } from "@marketone/core";
import type { Insert, Json, Row } from "@marketone/core/db";
import { demoExternalId } from "@marketone/connectors";
import { clearSimulationCache, type HistoryAd, type HistoryCampaign, type HistoryGroup } from "@marketone/simulator";
import { send } from "@/inngest/client.ts";
import { workspaceNow } from "@/server/clock.ts";
import { connectionsFor, goalMapping, rulesFor } from "@/server/connectors.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { applyLimits } from "@/server/generation/limits.ts";
import { enqueueMemory } from "@/server/outbox.ts";
import { convert } from "@/server/plan/fx.ts";
import { panelKeyFor, stableId } from "@/server/plan/save.ts";
import { finaliseDays, pullMetrics } from "@/server/results/pull.ts";
import { goalRows } from "@/server/results/reference.ts";
import { chunk } from "@/server/results/rpc.ts";
import { progress } from "@/server/progress.ts";
import { historyPlan, type HistoryPlan } from "./history-plan.ts";
import { pictureHistory, rememberHistory, stillThere } from "./history-pictures.ts";
import { scoreOutcomes } from "./learning.ts";
import { fxRates, ratesFor } from "./pins.ts";
import { demoSettings, saveDemoSettings } from "./settings.ts";
import { demoDb, type EntityEventRow, type PinnedAppeal } from "./tables.ts";
import { forgetWorld } from "./world.ts";

const asJson = (v: unknown) => v as NonNullable<Json>;
type Account = Awaited<ReturnType<typeof connectionsFor>>[number];

export interface HistoryWork { brandId: string; campaigns: { id: string; since: string; until: string }[]; platforms: Platform[] }

/** Sample accounts, and the ones that still lack their part of the past. A platform only counts as done once its results are in. */
async function waiting(workspaceId: string): Promise<{ all: Account[]; fresh: Account[] }> {
  const [accounts, { historyPlan: plan }] = await Promise.all([connectionsFor(workspaceId), demoSettings(workspaceId)]);
  const all = accounts.filter((a) => a.mode === "demo"), done = (plan as HistoryPlan | null)?.done ?? [];
  return { all, fresh: all.filter((a) => !done.includes(a.platform)) };
}

/**
 * Whether it is time to write the past: the website has been read and the buyers are known, or enough waiting has been done for them.
 * `accounts` changes while the person is still connecting. Null when there will be no past.
 */
export async function readyForHistory(workspaceId: string, brandId: string): Promise<{ ready: boolean; accounts: string } | null> {
  const db = serviceDb(), settings = await demoSettings(workspaceId);
  if (settings.profile.age === "new") return null;
  const [brand, personas, { fresh }] = await Promise.all([
    db.from("brands").select("status").eq("workspace_id", workspaceId).eq("id", brandId).maybeSingle().then(ok), db.from("personas").select("id").eq("brand_id", brandId).eq("active", true).limit(1).then(must), waiting(workspaceId),
  ]);
  if (!brand || fresh.length === 0) return null;
  return { ready: brand.status !== "scanning" && personas.length > 0, accounts: fresh.map((a) => a.id).sort().join() };
}

/** Nobody gets made-up results without asking, and nobody keeps getting them after taking them away. Asked minutes later too, when the workspace itself may be gone. */
export const historyWanted = async (workspaceId: string): Promise<boolean> => must(await serviceDb().from("workspaces").select("id").eq("id", workspaceId).limit(1)).length > 0 && (await demoSettings(workspaceId)).profile.past;

export const TOO_LITTLE = "There is too little about your brand to make good examples";
/**
 * Writes the past campaigns for every connected sample account that does not have them yet. Null when there is nothing to add: a new account,
 * no account, or a brand too little is known about, which the person is told. Every id comes from the plan, so running it again writes the same rows.
 */
export async function writeHistory(i: { workspaceId: string; brandId: string }): Promise<HistoryWork | null> {
  // This runs again minutes later, and the workspace may have been deleted by then
  const workspace = ok(await serviceDb().from("workspaces").select("*").eq("id", i.workspaceId).maybeSingle());
  if (!workspace || (await demoSettings(i.workspaceId)).profile.age === "new") return null;
  const [{ all, fresh }, now] = await Promise.all([waiting(i.workspaceId), workspaceNow(i.workspaceId)]);
  if (fresh.length === 0) return null;
  const plan = await historyPlan(workspace, i.brandId, all.map((a) => a.platform), now);
  if (!plan) { await historyNote(i.workspaceId, "failed", TOO_LITTLE); return null; }
  const today = dateInZone(now, workspace.timezone), written = await Promise.all(plan.campaigns.map((c) => writeCampaign(workspace, i.brandId, plan, c, all, fresh)));
  forgetWorld(i.workspaceId);
  return {
    brandId: i.brandId, platforms: fresh.map((a) => a.platform),
    // Sales are counted for a week after the click
    campaigns: plan.campaigns.flatMap((c, n) => { const id = written[n], last = addDays(c.endsOn, 8); return id ? [{ id, since: c.startsOn, until: last < today ? last : today }] : []; }),
  };
}

async function writeCampaign(workspace: Row<"workspaces">, brandId: string, plan: HistoryPlan, c: HistoryCampaign, all: Account[], fresh: Account[]): Promise<string | null> {
  const db = serviceDb(), workspace_id = workspace.id, id = (key: string) => stableId("history", plan.id, key), campaign_id = id(c.key);
  const accounts = all.filter((a) => c.platforms.includes(a.platform)), added = fresh.filter((a) => c.platforms.includes(a.platform));
  if (added.length === 0) return null;
  const platforms = accounts.map((a) => a.platform);
  const [rules, mappings, rates] = await Promise.all([
    Promise.all(platforms.map(async (p) => [p, await rulesFor(p)] as const)).then(Object.fromEntries), Promise.all(platforms.map(async (p) => [p, await goalMapping(c.goal, p)] as const)).then((x) => new Map(x)), fxRates(),
  ]);
  const created = new Date(Date.parse(c.launchedAt) - 86_400_000).toISOString(), budgetOf = (g: HistoryGroup, p: Platform) => g.budgets[p]?.at(-1)?.dailyBudget ?? 0;
  const total = c.groups.reduce((sum, g) => sum + platforms.reduce((s, p) => s + spent(g.budgets[p] ?? [], c.endedAt), 0), 0);
  const formats = [...new Set(c.groups.flatMap((g) => g.ads.map((a) => a.format)))], product = c.productId ? must(await db.from("products").select("name").eq("id", c.productId).maybeSingle()).name : null;
  const target = plan.targets[c.goal] ?? null, words = (await goalRows()).find((g) => g.key === c.goal)!, money = target === null ? "" : formatMoney(target, c.currency);
  const targetLabel = target === null ? "" : c.goal === "awareness" ? `1,000 ${words.result_plural} for under ${money}` : `${words.result_plural} under ${money} each`;
  const planCard: CampaignPlan = {
    name: c.name, goal: c.goal, promoted: { kind: product ? "product" : "brand", title: product ?? c.name, productId: c.productId, detail: null }, landingUrl: c.landingUrl,
    groups: c.groups.map((g) => ({ personaId: g.personaId, name: g.name, description: g.description, brief: g.brief, targeting: g.targeting, isTest: g.isTest, budgetShare: g.budgetShare })),
    platforms: platforms.map((p) => ({ platform: p, reason: "Part of this past campaign", dailyBudget: cents(c.groups.reduce((s, g) => s + budgetOf(g, p), 0)), objective: mappings.get(p)!.objective, formats })),
    totalBudget: Math.max(1, Math.round(total)), currency: c.currency, startsOn: c.startsOn, endsOn: c.endsOn, adsPerGroup: Math.max(...c.groups.map((g) => g.ads.length)), formats, size: "standard",
    successTarget: { metric: targetMetricFor(c.goal), value: target ?? cents(Math.max(0.01, total / 10)), label: targetLabel }, expect: { resultsLow: 0, resultsHigh: 0, costPerResultLow: 0, costPerResultHigh: 0, basis: "your_history", note: "" }, warnings: [], learned: [],
  };
  ok(await db.from("campaigns").upsert({
    id: campaign_id, workspace_id, brand_id: brandId, name: c.name, goal: c.goal, status: "ended", plan: asJson(planCard), currency: c.currency, total_budget: planCard.totalBudget, target_cost: target, starts_on: c.startsOn, ends_on: c.endsOn, landing_url: c.landingUrl, product_id: c.productId,
    is_history: true, source: "demo", launched_at: c.launchedAt, ended_at: c.endedAt, created_at: created,
  }, { onConflict: "id" }));

  const text = (a: HistoryAd): AdCopy => applyLimits({ ...a.copy, platforms: Object.fromEntries(platforms.flatMap((p) => (a.copy.platforms[p] ? [[p, a.copy.platforms[p]]] : []))) }, rules, c.goal).copy;
  const each = c.groups.flatMap((g, position) => g.ads.map((a, n) => ({ g, a, n, position, concept: g.concepts.find((x) => x.key === a.conceptKey)! })));
  ok(await db.from("audience_groups").upsert(c.groups.map((g, position) => ({
    id: id(g.key), workspace_id, campaign_id, persona_id: g.personaId, name: g.name, description: g.description, brief: asJson(g.brief), targeting: asJson(g.targeting), is_test: g.isTest, budget_share: g.budgetShare, panel_key: panelKeyFor(g.targeting, g.brief), position, created_at: created,
  })), { onConflict: "id" }));
  await Promise.all([
    db.from("campaign_platforms").upsert(accounts.map((a) => ({ campaign_id, platform: a.platform, workspace_id, connection_id: a.id, objective: mappings.get(a.platform)!.objective, reason: "Part of this past campaign", formats, status: "ended" })), { onConflict: "campaign_id,platform" }).then(ok),
    db.from("budget_allocations").upsert(c.groups.flatMap((g) => platforms.map((platform) => ({ campaign_id, group_id: id(g.key), platform, workspace_id, daily_budget: budgetOf(g, platform) }))), { onConflict: "group_id,platform" }).then(ok),
    db.from("concepts").upsert(each.map(({ g, n, concept: x, a }) => ({
      id: id(x.key), workspace_id, campaign_id, group_id: id(g.key), framework_key: x.frameworkKey, explores: a.explores, status: "selected", score: x.score, rank: x.rank, position: n, created_at: created,
      draft: asJson({ angle: x.angle, frameworkKey: x.frameworkKey ?? "", hook: x.hook, offer: x.offer, button: x.button, visualIdea: x.visualIdea, format: x.format, factIds: x.factIds, buyerPhrase: x.buyerPhrase, answersObjection: null, explores: a.explores, slots: {} } satisfies ConceptDraft),
    })), { onConflict: "id" }).then(ok),
    demoDb(db).from("sim_groups").upsert(c.groups.map((g) => ({
      group_id: id(g.key), workspace_id, campaign_id, campaign_key: c.key, group_key: g.key, seed: plan.seed, profile: asJson({ ...plan.profile, fx: { ...plan.profile.fx, ...ratesFor(rates, all.map((a) => a.currency)) } }), targeting: asJson(g.targeting), audience: asJson(g.audienceSize),
    })), { onConflict: "group_id", ignoreDuplicates: true }).then(ok),
  ]);
  ok(await db.from("ads").upsert(each.map(({ g, a, concept, position, n }) => ({
    id: id(a.key), workspace_id, brand_id: brandId, campaign_id, group_id: id(g.key), concept_id: id(concept.key), name: a.name, format: a.format, status: "approved", copy: asJson(text(a)), visual_spec: asJson(look(a, concept.visualIdea, product ?? c.name, position * 4 + n)), traits: asJson(a.traits),
    why: asJson([`Opens with ${OPENINGS[a.traits.hookType]}.`]), fact_ids: a.factIds, judge_score: a.judgeScore, judge_rank: a.judgeRank, explores: a.explores, ai_generated: false, approved_at: c.launchedAt, created_at: created,
  })), { onConflict: "id" }));
  ok(await db.from("sim_ads").upsert(each.map(({ a }) => {
    const known = Object.values(a.appeal);
    return { ad_id: id(a.key), workspace_id, appeal: known.reduce((s, x) => s + x.appeal, 0) / Math.max(1, known.length), components: asJson({ key: a.key, platforms: a.appeal } satisfies PinnedAppeal) };
  }), { onConflict: "ad_id", ignoreDuplicates: true }));

  await writeEntities({ workspace_id, campaign_id, plan, campaign: c, id, accounts: added, objective: (p) => mappings.get(p)!.objective, rates });
  return campaign_id;
}

const OPENINGS: Record<HistoryAd["traits"]["hookType"], string> = { question: "a question buyers ask", offer: "the offer itself", story: "a moment buyers know", testimonial: "a customer's own words", number: "a number from your website", how_to: "the result buyers want", contrast: "a problem buyers have", statement: "a fact from your website" };
const LAYOUTS: { template: VisualSpec["overlay"]["template"]; textZone: VisualSpec["overlay"]["textZone"] }[] = [{ template: "bottom_panel", textZone: "bottom" }, { template: "quiet_corner", textZone: "left" }, { template: "top_headline", textZone: "top" }, { template: "side_split", textZone: "left" }];
/** Enough of a look for the renderer to set the words on the brand's own photo. Colours come from the brand itself. */
function look(a: HistoryAd, scene: string, subject: string, n: number): VisualSpec {
  const layout = a.traits.hookType === "testimonial" ? { template: "quote_card" as const, textZone: "center" as const } : LAYOUTS[n % LAYOUTS.length]!;
  return { subject, scene, composition: "", focalPoint: subject, lighting: "", camera: "", mood: [], palette: [], overlay: { ...layout, textColor: "#FFFFFF", panelColor: null, headlineScale: a.copy.overlay.headline.length > 34 ? "m" : "l" }, negatives: [], finish: "" };
}
const cents = (v: number) => Math.round(v * 100) / 100;
const spent = (list: { at: string; dailyBudget: number }[], end: string) => list.reduce((sum, b, n) => sum + (b.dailyBudget * (Date.parse(list[n + 1]?.at ?? end) - Date.parse(b.at))) / 86_400_000, 0);

/** The objects on each platform and everything that happened to them while the campaign ran. */
async function writeEntities(i: { workspace_id: string; campaign_id: string; plan: HistoryPlan; campaign: HistoryCampaign; id: (key: string) => string; accounts: Account[]; objective: (p: Platform) => string; rates: Record<string, number> }): Promise<void> {
  const db = serviceDb(), { campaign: c, workspace_id, campaign_id } = i, rows: Insert<"platform_entities">[] = [], events = new Map<string, Omit<EntityEventRow, "id" | "created_at">[]>();
  for (const account of i.accounts) {
    const { platform } = account, ext = (level: "campaign" | "group" | "ad", key: string) => demoExternalId(platform, level, `${i.plan.id}|${key}`), inAccount = (v: number) => cents(convert(v, c.currency, account.currency, i.rates) ?? v);
    const add = (level: "campaign" | "group" | "ad", key: string, extra: Partial<Insert<"platform_entities">>, happened: { kind: string; at: string; daily_budget?: number }[]) => {
      const entity = stableId("history", i.plan.id, platform, level, key);
      rows.push({ id: entity, workspace_id, campaign_id, platform, connection_id: account.id, level, external_id: ext(level, key), plain_status: "ended", platform_status: {}, objective: i.objective(platform), is_demo: true, created_at: c.launchedAt, last_synced_at: c.endedAt, ...extra });
      events.set(entity, happened.map((h) => ({ workspace_id, entity_id: entity, reason: null, daily_budget: null, ...h })));
    };
    add("campaign", c.key, {}, [{ kind: "submitted", at: c.launchedAt }]);
    for (const g of c.groups) {
      const budgets = (g.budgets[platform] ?? []).map((b) => ({ kind: "budget", at: b.at, daily_budget: inAccount(b.dailyBudget) }));
      add("group", g.key, { parent_external_id: ext("campaign", c.key), group_id: i.id(g.key), daily_budget: budgets.at(-1)?.daily_budget ?? 0 }, [{ kind: "submitted", at: c.launchedAt }, ...budgets]);
      for (const a of g.ads) add("ad", a.key, { parent_external_id: ext("group", g.key), group_id: i.id(g.key), ad_id: i.id(a.key) }, [{ kind: "submitted", at: a.launchedAt }, { kind: "live", at: a.launchedAt }, ...(a.pausedAt ? [{ kind: "paused", at: a.pausedAt }] : [])]);
    }
  }
  ok(await db.from("platform_entities").upsert(rows, { onConflict: "id", ignoreDuplicates: true }));
  const ids = [...events.keys()], had = new Set((await Promise.all(chunk(ids, 100).map((part) => demoDb(db).from("demo_entity_events").select("entity_id").in("entity_id", part).eq("kind", "submitted").then(must)))).flat().map((e) => e.entity_id));
  const missing = ids.filter((e) => !had.has(e)).flatMap((e) => events.get(e)!);
  if (missing.length) ok(await demoDb(db).from("demo_entity_events").insert(missing));
  await enqueueMemory(rows.filter((r) => r.level === "ad").map((r) => {
    const group = c.groups.find((g) => i.id(g.key) === r.group_id)!, budget = group.budgets[r.platform as Platform]?.at(-1)?.dailyBudget ?? null;
    return { workspaceId: workspace_id, kind: "platform_ads", idempotencyKey: `platform_ad:${r.platform}:${r.external_id}`, payload: { adId: r.ad_id, campaignId: campaign_id, platform: r.platform, externalId: r.external_id, objective: r.objective, bidStrategy: null, dailyBudget: budget } };
  }));
}

export interface HistoryPull { workspaceId: string; campaignId: string; since: string; until: string }
/** Results day by day through the same path as every other pull, then the scores the normal learning path gives them. */
export async function pullHistory(i: HistoryPull): Promise<void> {
  if (!(await stillThere(i))) return;
  await pullMetrics({ ...i, kind: "daily" });
  await scoreOutcomes({ workspaceId: i.workspaceId, campaignId: i.campaignId, now: await workspaceNow(i.workspaceId) });
}
/** Results by age, place and device. Platforms only take so many report calls a minute, so these come last and nobody waits for them. */
export async function pullHistoryDetails(i: HistoryPull): Promise<void> {
  if (await stillThere(i)) await pullMetrics({ ...i, kind: "breakdown" });
}

export async function finishHistory(workspaceId: string, work: HistoryWork): Promise<void> {
  await finaliseDays(workspaceId);
  const { historyPlan: plan } = await demoSettings(workspaceId);
  if (!plan) return; // Reset meanwhile
  const done = [...new Set([...(plan as HistoryPlan).done, ...work.platforms])];
  await saveDemoSettings(workspaceId, { history_seeded: true, history_plan: asJson({ ...(plan as HistoryPlan), done }) });
  const which = [...work.platforms].sort().join("-");
  for (const c of work.campaigns) await send("campaign/ended", { workspaceId, campaignId: c.id }, { id: `campaign-ended-${c.id}-${which}` });
}

export const historyNote = (workspaceId: string, status: "running" | "done" | "failed", label: string) => progress({ workspaceId, subject: { type: "demo", id: workspaceId }, step: "history", label, status });
/** What the job last said. A start that has been quiet for ten minutes no longer counts as running. */
export async function historyProgress(workspaceId: string): Promise<{ state: "adding" | "failed" | null; label: string | null }> {
  const note = must(await serviceDb().from("progress_events").select("label, status, created_at").eq("workspace_id", workspaceId).eq("subject_type", "demo").eq("step", "history").order("id", { ascending: false }).limit(1))[0];
  const state = note?.status === "failed" ? "failed" : note?.status === "running" && Date.now() - Date.parse(note.created_at) < 10 * 60_000 ? "adding" : null;
  return { state, label: state ? (note?.label ?? null) : null };
}

/** All of it in one call, for scripts and tests. The background job runs the same parts as separate steps and adds the details afterwards. */
export async function seedHistory(i: { workspaceId: string; brandId: string }): Promise<HistoryWork | null> {
  const work = await writeHistory(i);
  if (!work) return null;
  const pulls = work.campaigns.map((c): HistoryPull => ({ workspaceId: i.workspaceId, campaignId: c.id, since: c.since, until: c.until }));
  await Promise.all([...pulls.map(pullHistory), ...pulls.map(rememberHistory), ...pulls.map(pictureHistory)]);
  await finishHistory(i.workspaceId, work);
  clearSimulationCache();
  return work;
}
