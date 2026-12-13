import "server-only";
import { addDays, currencyDigits, dateInZone, divide, sliceParts, type ActionPayload, type Platform } from "@marketone/core";
import { send } from "@/inngest/client.ts";
import { sourceFor, workspaceNow } from "@/server/clock.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { UserError } from "@/server/errors.ts";
import { stableId } from "@/server/generation/ids.ts";
import { decide } from "@/server/publish/decide.ts";
import { loadLaunch } from "@/server/publish/launch.ts";
import { makersFor } from "@/server/publish/makers.ts";
import { adIdsOf } from "@/server/publish/preflight.ts";
import { allocationsOf, type ActionPlan, type Ctx } from "./action-plan.ts";
import { queryMetrics, type Scope } from "./data.ts";
import { accountMinimum } from "./minimums.ts";
import { resultsRpc } from "./rpc.ts";
import { narrowTargeting } from "./split.ts";
import type { UndoStep } from "./undo.ts";
import { asJson, groupBy, sum } from "./util.ts";

/** How many of the best ads a new audience starts with. Same ceiling as asking for new versions of one ad. */
const STARTING_ADS = 3;
/** Days of results used to choose the audience and the ads worth keeping. */
const LOOK_BACK = 30;
const OFF = ["paused", "rejected", "ended", "error"];
type SplitPayload = Extract<ActionPayload, { type: "split_audience" }>;

async function recent(ctx: Ctx): Promise<{ scope: Scope; since: string; until: string }> {
  const [now, mode] = await Promise.all([workspaceNow(ctx.workspaceId), sourceFor(ctx.workspaceId)]);
  const until = dateInZone(now, "UTC");
  return { scope: { workspaceId: ctx.workspaceId, source: mode, platforms: null, campaigns: [ctx.campaignId], group: null, ad: null, goal: null, format: null }, since: addDays(until, -LOOK_BACK), until };
}
/** Cheapest per result first; with no results yet, the one that has spent the most has learned the most. */
const byCost = <T extends { spend: number; results: number }>(a: T, b: T) => (divide(a.spend, a.results) ?? Infinity) - (divide(b.spend, b.results) ?? Infinity) || b.spend - a.spend;

async function liveAds(ctx: Ctx, groupIds: string[]): Promise<{ adId: string; groupId: string; platforms: Platform[] }[]> {
  const rows = must(await serviceDb().from("platform_entities").select("ad_id, group_id, platform, plain_status").eq("workspace_id", ctx.workspaceId).eq("campaign_id", ctx.campaignId).eq("level", "ad").in("group_id", groupIds));
  return [...groupBy(rows.filter((r) => r.ad_id && r.group_id && !OFF.includes(r.plain_status)), (r) => r.ad_id!)].map(([adId, own]) => ({ adId, groupId: own[0]!.group_id!, platforms: [...new Set(own.map((r) => r.platform as Platform))] }));
}

/** The audience with the cheapest results stays and takes over the others' budget, platform by platform. The others are switched off. */
export async function planMerge(ctx: Ctx, groupIds: string[]): Promise<ActionPlan> {
  const groups = must(await serviceDb().from("audience_groups").select("id, name").eq("workspace_id", ctx.workspaceId).eq("campaign_id", ctx.campaignId).eq("status", "active").in("id", groupIds));
  if (groups.length < 2) throw new UserError("These audiences are no longer both running, so there is nothing to merge.");
  const { scope, since, until } = await recent(ctx);
  const [allocations, totals, ads] = await Promise.all([allocationsOf(ctx.campaignId), queryMetrics(serviceDb(), scope, { since, until }, ["group"]), liveAds(ctx, groups.map((g) => g.id))]);
  const own = (id: string) => allocations.filter((a) => a.groupId === id && a.daily > 0);
  const needed = new Set(groups.flatMap((g) => own(g.id).map((a) => a.platform)));
  const ranked = groups.map((g) => { const t = totals.find((r) => r.groupId === g.id)?.values; return { ...g, spend: t?.spend ?? 0, results: t?.results ?? 0 }; }).sort(byCost);
  const keep = ranked.find((g) => own(g.id).length === needed.size);
  if (!keep) throw new UserError("These audiences run on different platforms, so one cannot take over the other's budget.");
  const gone = groups.filter((g) => g.id !== keep.id), scale = 10 ** currencyDigits(ctx.campaignCurrency);
  const forward: UndoStep[] = [], steps: UndoStep[] = [];
  for (const g of gone) {
    for (const ad of ads.filter((a) => a.groupId === g.id)) {
      forward.push({ do: "pause", adId: ad.adId, platforms: ad.platforms, paused: true });
      steps.push({ do: "pause", adId: ad.adId, platforms: ad.platforms, paused: false });
    }
    const before = own(g.id).map((a) => ({ platform: a.platform, daily: a.daily }));
    forward.push({ do: "group_status", groupId: g.id, status: "merged", allocations: before.map((b) => ({ ...b, daily: 0 })) });
    steps.push({ do: "group_status", groupId: g.id, status: "active", allocations: before });
  }
  for (const a of own(keep.id)) {
    const extra = sum(gone.flatMap((g) => own(g.id)).filter((x) => x.platform === a.platform).map((x) => x.daily));
    if (extra === 0) continue;
    const budget = (dailyBudget: number): UndoStep => ({ do: "budget", campaignId: ctx.campaignId, platform: a.platform, groupId: a.groupId, dailyBudget });
    forward.push(budget(Math.round((a.daily + extra) * scale) / scale));
    steps.push(budget(a.daily));
  }
  return { forward, steps, note: `${keep.name} keeps running with the whole budget.` };
}

const splitIds = (ctx: Ctx) => ({ group: stableId(ctx.actionId, "group"), run: stableId(ctx.actionId, "run"), ad: (adId: string) => stableId(ctx.actionId, "ad", adId) });

/** The new audience starts with the share of the budget it already uses inside the old one, so nothing extra is spent. */
export async function planSplit(ctx: Ctx, payload: SplitPayload): Promise<ActionPlan> {
  const db = serviceDb(), ids = splitIds(ctx);
  const home = ok(await db.from("audience_groups").select("id, name, targeting, status").eq("workspace_id", ctx.workspaceId).eq("campaign_id", ctx.campaignId).eq("id", payload.groupId).maybeSingle());
  if (!home || home.status !== "active") throw new UserError("That audience is no longer running, so it cannot be split.");
  if (!narrowTargeting(home.targeting, payload.slice)) throw new UserError(`Ads cannot be aimed at "${payload.name}" on its own.`);
  const { scope, since, until } = await recent(ctx);
  const [allocations, slices, ads] = await Promise.all([
    allocationsOf(ctx.campaignId),
    resultsRpc(db, "breakdowns_query", { p_workspace: ctx.workspaceId, p_source: scope.source, p_since: since, p_until: until, p_campaigns: [ctx.campaignId], p_group: home.id }),
    startingAds(ctx, home.id),
  ]);
  if (ads.length === 0) throw new UserError("None of the ads in that audience are running, so there is nothing to start the new one with.");
  const isSlice = (r: { breakdown: string; value: string }) => { const parts = sliceParts(r.breakdown, r.value), keys = Object.keys(payload.slice); return keys.length === Object.keys(parts).length && keys.every((k) => parts[k] === payload.slice[k]); };
  const today = until, scale = 10 ** currencyDigits(ctx.campaignCurrency), cents = (v: number) => Math.round(v * scale) / scale;
  const forward: UndoStep[] = [], steps: UndoStep[] = [];
  const given: { platform: Platform; daily: number }[] = [];
  for (const a of allocations.filter((x) => x.groupId === home.id && x.daily > 0)) {
    const own = slices.filter((r) => r.platform === a.platform), matching = own.filter(isSlice);
    if (matching.length === 0) continue;
    const all = sum(own.filter((r) => r.breakdown === matching[0]!.breakdown).map((r) => Number(r.spend)));
    const least = await accountMinimum(ctx.workspaceId, a.platform, ctx.campaignCurrency, today);
    // Both halves have to stay above what the platform accepts
    if (a.daily < 2 * least) continue;
    const share = all > 0 ? sum(matching.map((r) => Number(r.spend))) / all : 0;
    const daily = cents(Math.min(a.daily / 2, Math.max(least, a.daily * share)));
    if (daily <= 0) continue;
    given.push({ platform: a.platform, daily });
    const budget = (dailyBudget: number): UndoStep => ({ do: "budget", campaignId: ctx.campaignId, platform: a.platform, groupId: home.id, dailyBudget });
    forward.push(budget(cents(a.daily - daily)));
    steps.push(budget(a.daily));
  }
  if (given.length === 0) throw new UserError(`The budget of "${home.name}" is too small to share between two audiences.`);
  const platforms = given.map((g) => g.platform);
  for (const ad of ads) steps.push({ do: "pause", adId: ids.ad(ad.id), platforms, paused: true });
  steps.push({ do: "group_status", groupId: ids.group, status: "paused", allocations: platforms.map((platform) => ({ platform, daily: 0 })) });
  forward.push({ do: "group_status", groupId: ids.group, status: "active", allocations: given });
  return { forward, steps, note: `"${payload.name}" gets its own budget, taken from "${home.name}".` };
}

async function startingAds(ctx: Ctx, groupId: string) {
  const live = await liveAds(ctx, [groupId]);
  if (live.length === 0) return [];
  const { scope, since, until } = await recent(ctx);
  const [rows, totals] = await Promise.all([serviceDb().from("ads").select("*").eq("workspace_id", ctx.workspaceId).in("id", live.map((l) => l.adId)).then(must), queryMetrics(serviceDb(), { ...scope, group: groupId }, { since, until }, ["ad"])]);
  return rows.map((row) => { const t = totals.find((r) => r.adId === row.id)?.values; return { ...row, spend: t?.spend ?? 0, results: t?.results ?? 0 }; }).sort(byCost).slice(0, STARTING_ADS);
}

/** Creates the audience, its budget rows and copies of the best ads, then publishes only those. Every id comes from the action, so a retry finds its own rows. */
export async function startSplit(ctx: Ctx, payload: SplitPayload, given: { platform: Platform; daily: number }[]): Promise<void> {
  const db = serviceDb(), ids = splitIds(ctx);
  const done = ok(await db.from("publish_runs").select("id, ad_ids").eq("id", ids.run).maybeSingle());
  if (!done) {
    const home = must(await db.from("audience_groups").select("*").eq("workspace_id", ctx.workspaceId).eq("id", payload.groupId).single());
    const targeting = narrowTargeting(home.targeting, payload.slice);
    if (!targeting) throw new UserError(`Ads cannot be aimed at "${payload.name}" on its own.`);
    const ads = await startingAds(ctx, home.id);
    const { created_at: _g, ...group } = home;
    ok(await db.from("audience_groups").upsert({ ...group, brief: group.brief!, id: ids.group, name: payload.name.slice(0, 120), description: `${payload.name}, split from ${home.name}`, targeting, is_test: false, position: home.position + 1, status: "active" }, { onConflict: "id" }));
    ok(await db.from("budget_allocations").upsert(given.map((g) => ({ campaign_id: ctx.campaignId, group_id: ids.group, platform: g.platform, workspace_id: ctx.workspaceId, daily_budget: g.daily })), { onConflict: "group_id,platform" }));
    const now = (await workspaceNow(ctx.workspaceId)).toISOString();
    for (const { spend: _s, results: _r, created_at: _c, updated_at: _u, ...ad } of ads) {
      ok(await db.from("ads").upsert({ ...ad, id: ids.ad(ad.id), group_id: ids.group, based_on_ad_id: ad.id, concept_id: null, status: "approved", approved_at: now, judge_score: null, judge_rank: null, tested: null, locks: [] }, { onConflict: "id" }));
      const files = must(await db.from("assets").select("*").eq("ad_id", ad.id).eq("status", "ready"));
      const copies = files.map(({ created_at: _a, updated_at: _b, params, ...f }) => ({ ...f, params: params!, id: stableId(ctx.actionId, "asset", f.id), ad_id: ids.ad(ad.id), request_id: null, cache_key: null, cost_usd: 0 }));
      if (copies.length) ok(await db.from("assets").upsert(copies, { onConflict: "id" }));
    }
    const left = await openRunFor(ctx, ids.run, given.map((g) => g.platform), ads.map((a) => ids.ad(a.id)));
    if (left) {
      // Nothing was sent anywhere, so the copies go again and no empty audience stays behind
      ok(await db.from("ads").delete().eq("workspace_id", ctx.workspaceId).eq("group_id", ids.group));
      ok(await db.from("audience_groups").delete().eq("workspace_id", ctx.workspaceId).eq("id", ids.group));
      throw new UserError(left);
    }
  }
  await send("campaign/publish.requested", { workspaceId: ctx.workspaceId, campaignId: ctx.campaignId, runId: ids.run }, { id: `publish-${ids.run}` });
}

/** Checks the copies against each platform's rules and writes one launch for all of them, so the audience is created once. Returns why not, when nothing can run. */
async function openRunFor(ctx: Ctx, runId: string, platforms: Platform[], adIds: string[]): Promise<string | null> {
  const all = await loadLaunch(ctx.workspaceId, ctx.campaignId, { adIds }), data = { ...all, setups: all.setups.filter((x) => platforms.includes(x.platform)) }, makers = await makersFor(ctx.workspaceId, data);
  const first = await decide(data, { answers: {}, made: [], kind: "added" }, makers), stuck = new Set(first.state.questions.map((q) => q.platform));
  // Nobody is there to answer a question, so that platform is left out of the new audience
  const decision = stuck.size ? await decide({ ...data, setups: data.setups.filter((x) => !stuck.has(x.platform)) }, { answers: {}, made: first.state.made, kind: "added" }, makers) : first;
  if (decision.state.platforms.length === 0) return first.state.questions[0] ? `Nothing was changed, because a platform needs an answer first: ${first.state.questions[0].text}` : "None of the ads can run in the new audience.";
  ok(await serviceDb().from("publish_runs").upsert({
    id: runId, workspace_id: ctx.workspaceId, campaign_id: ctx.campaignId, status: "publishing", platforms: decision.state.platforms.map((p) => p.platform), ad_ids: adIdsOf(decision), preflight: asJson(JSON.parse(JSON.stringify(decision.state))),
  }, { onConflict: "id", ignoreDuplicates: true }));
  return null;
}
