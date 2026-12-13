import "server-only";
import {
  addDays, aggregate, AutopilotSettings, dateInZone, dateRange, divide, formatMoney, formatNumber, funnel, labelPlatforms, pace, parseInsightRules, PLATFORMS, previousRange, summarise, targetMetricFor, verdict,
  type AdFormat, type DateRange, type Goal, type InsightInput, type InsightSlice, type Pace, type PlainStatus, type Platform, type RangePreset, type SuccessTarget,
} from "@marketone/core";
import type { Db, Row } from "@marketone/core/db";
import { benchmarkFor, type BenchmarkMetric } from "@marketone/simulator";
import { defaultTable, levelOf, parseResults, resultsHref, zoomTo, type Crumb, type ResultsState, type ResultsTable } from "@/lib/results-params.ts";
import { routes } from "@/lib/routes.ts";
import { requireWorkspace } from "@/server/access.ts";
import { sourceFor, workspaceNow } from "@/server/clock.ts";
import { must, ok, userDb } from "@/server/db.ts";
import { adCards } from "@/server/generation/views.ts";
import { signedUrls } from "@/server/media.ts";
import { plainWord, platformWord } from "@/server/publish/words.ts";
import { queryMetrics, queryReach, type Dim, type MetricRow, type ReachRow, type Scope } from "./data.ts";
import { combined, countFrom, targetOf } from "./input.ts";
import { extrasOf, numbersOf } from "./numbers.ts";
import type { ReachRange } from "./ranges.ts";
import { benchmarkRows, breakdownRows, goalRows, industryRows, insightRuleRows, metricCatalog, platformRows, rateOn } from "./reference.ts";
import { chunk, pages, resultsRpc, type ExtraSum } from "./rpc.ts";
import { resultsDb } from "./tables.ts";
import type { AdResultView, Billed, PlatformRow, ResultsView, SiteCheck, TableRow } from "./types.ts";
import { asObject, groupBy, sum } from "./util.ts";
import { actionsView, changesView } from "./view-actions.ts";
import { freshnessView } from "./view-freshness.ts";
import { slicesView, weekdaySlices } from "./view-slices.ts";
import { columnsFor, MAX_ROWS, shownColumns, tableView } from "./view-table.ts";
import { grainFor, trendView } from "./view-trend.ts";

type Workspace = Row<"workspaces">;
const CAMPAIGN = "id, brand_id, name, goal, status, currency, total_budget, target_cost, starts_on, ends_on, launched_at, is_history, advanced, success:plan->successTarget" as const;
type Campaign = Pick<Row<"campaigns">, "id" | "brand_id" | "name" | "goal" | "status" | "currency" | "total_budget" | "target_cost" | "starts_on" | "ends_on" | "launched_at" | "is_history" | "advanced"> & { success: unknown };
type Ad = Pick<Row<"ads">, "id" | "name" | "format" | "group_id" | "campaign_id" | "judge_score" | "judge_rank">;
type Entity = { ad_id: string | null; group_id: string | null; campaign_id: string; platform: string; plain_status: string; platform_status?: unknown; review_reason: string | null };
const REACH_RANGE: Partial<Record<RangePreset, ReachRange>> = { today: "today", yesterday: "yesterday", last_7: "7d", last_14: "14d", last_30: "30d", last_90: "90d", this_month: "month" };
const KINDS: Record<ReturnType<typeof levelOf>, ResultsTable[]> = { workspace: ["campaigns", "ads", "platforms"], campaign: ["groups", "ads", "platforms"], group: ["ads", "platforms"], ad: ["platforms"] };
const DIM: Record<ResultsTable, Dim> = { campaigns: "campaign", groups: "group", ads: "ad", platforms: "platform" };
const ZERO = { spend: 0, impressions: 0, clicks: 0, link_clicks: 0, results: 0, conversion_value: 0 };

/** The results screen for the signed-in person's workspace, at whatever zoom the address asks for. */
export async function getResults(params: Parameters<typeof parseResults>[0]): Promise<ResultsView> {
  const [{ workspace }, db] = await Promise.all([requireWorkspace(), userDb()]);
  return loadResults({ workspace, db, state: parseResults(params) });
}

/** One loader for every view. The caller has checked access; `db` should be the person's own client, so row security applies as well. */
export async function loadResults(i: { workspace: Workspace; db: Db; state: ResultsState; allRows?: boolean; thumbnails?: boolean }): Promise<ResultsView> {
  const { workspace, db } = i, workspaceId = workspace.id, currency = workspace.currency;
  const [now, source, platforms, goals, catalogue, ruleRows, campaigns, openGroups, openAd] = await Promise.all([
    workspaceNow(workspaceId), sourceFor(workspaceId), platformRows(), goalRows(), metricCatalog(), insightRuleRows(),
    pages<Campaign>((from, to) => db.from("campaigns").select(CAMPAIGN).eq("workspace_id", workspaceId).not("launched_at", "is", null).order("launched_at", { ascending: false }).order("id").range(from, to) as unknown as PromiseLike<{ data: Campaign[] | null; error: { message: string } | null }>),
    i.state.campaign ? db.from("audience_groups").select("id, name, status, targeting").eq("workspace_id", workspaceId).eq("campaign_id", i.state.campaign).order("position").then(must) : Promise.resolve([]),
    i.state.ad ? db.from("ads").select("*").eq("workspace_id", workspaceId).eq("id", i.state.ad).maybeSingle().then(ok) : Promise.resolve(null),
  ]);

  // Every id in the address is checked against this workspace; one that does not fit drops back to the level above
  const campaign = campaigns.find((c) => c.id === (i.state.campaign ?? openAd?.campaign_id)) ?? null;
  const missing = (!!i.state.campaign && !campaign) || (!!i.state.ad && (!openAd || openAd.campaign_id !== campaign?.id));
  const ad = campaign && openAd?.campaign_id === campaign.id ? openAd : null, group = campaign ? (openGroups.find((g) => g.id === (ad?.group_id ?? i.state.group)) ?? null) : null;
  const state: ResultsState = { ...i.state, campaign: campaign?.id ?? null, group: group?.id ?? null, ad: ad?.id ?? null };
  const level = levelOf(state), kinds = KINDS[level], kind = state.table && kinds.includes(state.table) ? state.table : defaultTable(level);
  const timeZone = workspace.timezone, today = dateInZone(now, timeZone);
  const range = dateRange(state.range, { now, timeZone, custom: state.from && state.to ? { since: state.from, until: state.to } : null });
  const previous = state.compare ? previousRange(range) : null;

  // Results mean something else for every goal, so one view holds one goal: the one asked for, the campaign's, or the one with the most money behind it
  // Made-up examples stand in for results until a campaign of their own is out. From then on they only show when somebody opens one
  const own = campaigns.filter((c) => !c.is_history), counted = own.length ? own : campaigns, leftOut = counted.length < campaigns.length, countedIds = leftOut ? counted.map((c) => c.id) : null;
  const base: Scope = { workspaceId, source, platforms: state.platform ? [state.platform] : null, campaigns: countedIds, group: null, ad: null, goal: null, format: state.format };
  const everywhere = campaign ? [] : await queryMetrics(db, base, range, ["campaign"]);
  const spent = new Map(everywhere.map((r) => [r.campaignId, r.values.spend ?? 0]));
  const byGoal = [...groupBy(counted, (c) => c.goal)].map(([key, list]) => ({ key: key as Goal, spend: sum(list.map((c) => spent.get(c.id))), list })).sort((a, b) => b.spend - a.spend || b.list.length - a.list.length);
  const goalKey = (campaign?.goal as Goal | undefined) ?? byGoal.find((g) => g.key === state.goal)?.key ?? byGoal[0]?.key ?? state.goal ?? "sales";
  const goal = goals.find((g) => g.key === goalKey) ?? goals[0];
  if (!goal) throw new Error("The goals table is empty");
  const inView = campaign ? [campaign] : counted.filter((c) => c.goal === goal.key), names = new Map((campaign ? campaigns : counted).map((c) => [c.id, c.name])), ended = inView.length > 0 && inView.every((c) => c.status === "ended");
  const restingIds = new Set((campaign ? [campaign] : counted).filter((c) => c.status === "paused" || c.status === "ended").map((c) => c.id)), paused = !ended && inView.length > 0 && inView.every((c) => restingIds.has(c.id));
  const scope: Scope = { ...base, campaigns: inView.map((c) => c.id), group: state.group, ad: state.ad };

  const week = addDays(today, -6), wide = { since: range.since < week ? range.since : week, until: range.until > today ? range.until : today };
  const platform = state.platform, dim = DIM[kind], grain = grainFor(state, range), reachKey = REACH_RANGE[range.preset] ?? (campaign?.launched_at && range.since <= campaign.launched_at.slice(0, 10) && range.until >= today ? "lifetime" : null);
  const accounts = { p_workspace: workspaceId, p_source: source, p_since: range.since, p_until: range.until, p_campaigns: scope.campaigns, p_group: state.group, p_ad: state.ad };
  const needAds = kind === "ads" || level !== "workspace";
  const single = level !== "workspace";
  // With nothing picked, a problem in any campaign belongs on the page, even when the numbers shown are for another goal
  const narrowed = single || state.goal ? scope : { ...scope, campaigns: countedIds };
  const [days, before, rows, rowsBefore, lifetime, reach, pulls, slices, hours, hoursBefore, extraTotals, extraRows, ads, entities, labels, actions, changes, accounted, billed, planned] = await Promise.all([
    queryMetrics(db, scope, wide, ["platform", "date"]),
    previous ? queryMetrics(db, scope, previous, ["platform", "date"]) : Promise.resolve([]),
    kind === "platforms" ? Promise.resolve([]) : kind === "campaigns" && !campaign ? Promise.resolve(everywhere.filter((r) => scope.campaigns!.includes(r.campaignId!))) : queryMetrics(db, scope, range, [dim]),
    previous && kind !== "platforms" ? queryMetrics(db, scope, previous, [dim]) : Promise.resolve([]),
    level === "campaign" && !platform && !state.format ? queryMetrics(db, scope, { since: "2000-01-01", until: today }, []) : Promise.resolve([]),
    reachKey ? queryReach(db, scope, [reachKey]) : Promise.resolve([]),
    resultsRpc(db, "latest_pulls", { p_workspace: workspaceId, p_source: source }),
    state.format ? Promise.resolve([]) : resultsRpc(db, "breakdowns_query", { ...accounts, p_platforms: scope.platforms }),
    grain === "hour" && !state.format ? resultsRpc(db, "hourly_query", { ...accounts, p_platforms: scope.platforms }) : Promise.resolve([]),
    grain === "hour" && previous && !state.format ? resultsRpc(db, "hourly_query", { ...accounts, p_since: previous.since, p_until: previous.until, p_platforms: scope.platforms }) : Promise.resolve([]),
    platform ? resultsRpc(db, "extras_query", { ...accounts, p_platform: platform, p_dims: [] }) : Promise.resolve([]),
    platform && kind !== "platforms" ? resultsRpc(db, "extras_query", { ...accounts, p_platform: platform, p_dims: [dim] }) : Promise.resolve([]),
    needAds ? adsIn(db, scope) : Promise.resolve([]),
    needAds ? entitiesIn(db, scope, !!platform || level === "ad") : Promise.resolve([]),
    needAds && scope.campaigns!.length ? resultsDb(db).from("result_labels").select("ad_id, label, why").in("campaign_id", scope.campaigns!).limit(1000).then(must) : Promise.resolve([]),
    actionsView(db, narrowed, names, restingIds), changesView(db, narrowed, names, state.change),
    db.from("ad_connections").select("platform, currency").eq("workspace_id", workspaceId).then(must),
    resultsRpc(db, "billed_spend_query", { ...accounts, p_platforms: scope.platforms, p_dims: kind === "platforms" ? ["platform"] : ["platform", dim] }).catch(() => []),
    campaign || leftOut ? db.from("campaign_platforms").select("platform").in("campaign_id", inView.map((c) => c.id)).neq("status", "excluded").limit(1000).then(must) : Promise.resolve(null),
  ]);
  // A campaign only has the platforms it runs on, however many accounts are connected. An account that only holds examples has nothing to say here either
  const accountsUsed = planned?.length ? accounted.filter((a) => a.platform === platform || planned.some((p) => p.platform === a.platform)) : accounted;
  const site = await siteRows(db, scope, range, ads);

  const inRange = days.filter((d) => d.date! >= range.since && d.date! <= range.until), foreign = accountsUsed.some((a) => a.currency !== currency);
  const billedFor = (pick: (r: (typeof billed)[number]) => boolean): Billed | null => {
    const own = foreign ? billed.filter(pick) : [], first = own[0];
    return first && first.currency !== currency && own.every((r) => r.currency === first.currency) ? { currency: first.currency, spend: sum(own.map((r) => Number(r.spend))) } : null;
  };
  // People can only be counted for one object on one platform; a second object means the count is unknown, never a sum
  const reachOf = (pick: (r: ReachRow) => boolean) => { const own = reach.filter(pick); return own.length === 1 ? own[0]! : null; };
  const scopeLevel = level === "workspace" ? "campaign" : level, scopeReach = (p: Platform | null) => (p && !state.format ? reachOf((r) => r.level === scopeLevel && r.platform === p) : null);
  const used = PLATFORMS.filter((p) => (!platform || p === platform) && (inRange.some((d) => d.platform === p) || accountsUsed.some((a) => a.platform === p)));
  const onlyPlatform = platform ?? (used.filter((p) => inRange.some((d) => d.platform === p)).length === 1 ? used.find((p) => inRange.some((d) => d.platform === p))! : null);

  const reachNow = scopeReach(onlyPlatform), totals = numbersOf(inRange.map((d) => d.values), { goal: goal.key as Goal, reach: reachNow });
  const previousTotals = previous ? numbersOf(before.map((d) => d.values), { goal: goal.key as Goal }) : null;
  const rules = parseInsightRules(ruleRows), words = { singular: goal.result_singular, plural: goal.result_plural };
  const target = await targetFor(inView, inRange, rows, kind, currency, today, goal.key as Goal);
  const minSpendMultiple = rules.params.winner_found?.minSpendMultipleOfTarget ?? rules.params.weak_ad?.minSpendMultipleOfTarget;

  const platformRowsView = platformsBlock();
  // Every platform has to spend enough to be judged. While none has, their sum says nothing yet either
  const unproven = platformRowsView.length > 0 && platformRowsView.every((p) => p.label.label === "Learning") ? platformRowsView.length : 1, judgeMultiple = (minSpendMultiple ?? 2) * unproven;
  const ownRate = campaign ? ((await rateOn(campaign.currency, currency, today)) ?? 1) : 1;
  const going = campaign && lifetime.length && campaign.total_budget && campaign.ends_on && campaign.launched_at
    ? pace({ startsOn: later(dateInZone(new Date(campaign.launched_at), timeZone), campaign.starts_on), endsOn: campaign.ends_on, totalBudget: Number(campaign.total_budget) * ownRate, spent: lifetime[0]?.values.spend ?? 0, now, timeZone, tolerance: rules.params.pacing?.paceTolerance ?? 0.15, minDays: rules.params.pacing?.paceMinDays, from: countFrom({ launched_at: campaign.launched_at, advanced: campaign.advanced }, ownRate) })
    // A pause is nobody being late
    : null, pacing: Pace | null = going && ended ? { ...going, state: "ended" } : going && paused ? { ...going, state: "on_track" } : going;
  const summary = summarise(inRange.map((d) => d.values), reachNow);
  const columns = columnsFor(catalogue, goal, platform);
  const shown = { ...totals, ...extrasOf(catalogue, extraTotals) };
  const table = tableView({ state, kind, kinds, rows: await tableRows(), total: shown, columns: shownColumns(catalogue, columns, state.cols, (key) => shown[key]), limit: i.allRows ? Infinity : MAX_ROWS });
  const spend = sum(inRange.map((d) => d.values.spend));

  return {
    state, level, source, now: now.toISOString(), timeZone, currency, range, previousRange: previous, crumbs: crumbs(), title: ad?.name ?? group?.name ?? campaign?.name ?? "All campaigns",
    empty: missing ? "not_found" : campaigns.length === 0 ? "no_campaigns" : spend === 0 && inRange.length === 0 ? "no_numbers" : null,
    startsOn: inView.length && inView.every((c) => c.starts_on && c.starts_on > today) ? inView.map((c) => c.starts_on!).sort()[0]! : null,
    goal: { key: goal.key as Goal, label: goal.label, ...words, costLabel: goal.cost_label },
    target: target ? { metric: target.metric, value: target.value } : null, judgeAfter: target && target.metric !== "roas" ? target.value * judgeMultiple : null,
    examples: inView.length > 0 && inView.every((c) => c.is_history), ended, paused, verdict: verdictView(), totals, previousTotals, billed: billedFor(() => true),
    actions: actions.actions, moreActions: actions.more, pictures: i.thumbnails === false ? {} : Object.fromEntries(await thumbnails(db, [...new Set([...actions.actions, ...actions.more].flatMap((a) => (a.adId ? [a.adId] : [])))])), changes, autopilot: (({ enabled, maxDailyMovePerPlatform }) => ({ enabled, maxDailyMovePerPlatform }))(AutopilotSettings.parse(workspace.autopilot)),
    platforms: platformRowsView, table,
    trend: trendView({ state, range, previous, goal: goal.key as Goal, now, timeZone, days: inRange, previousDays: before, hours, previousHours: hoursBefore }),
    funnel: inRange.length ? funnel({ totals: aggregate(inRange.map((d) => d.values)), reach: reachNow, words, // When the goal is a visit, the last step already says it
      siteVisits: site.length && goal.key !== "traffic" ? sum(site.map((s) => Number(s.visits))) : null, normal: await usual() }) : null,
    slices: slicesView({
      slices: [...slices.map((r): InsightSlice => ({ breakdown: r.breakdown, value: r.value, values: { spend: Number(r.spend), impressions: Number(r.impressions), link_clicks: Number(r.link_clicks), results: Number(r.results), conversion_value: Number(r.conversion_value) } })), ...weekdaySlices(inRange, range.days)],
      rule: rules.params.surprise_audience, goal: goal.key as Goal, currency, singular: goal.result_singular, all: !!platform || level === "ad",
      breakdowns: (await breakdownRows()).filter((b) => used.includes(b.platform as Platform)).map((b) => ({ key: b.key, label: b.label, platform: b.platform as Platform, delayHours: b.delay_hours })),
    }),
    extras: platform ? columns.filter((c) => c.platform === platform).map((column) => ({ column, value: shown[column.key] ?? null })).filter((e) => e.value !== null) : null,
    freshness: freshnessView({ platforms: used.map((p) => { const row = platforms.find((x) => x.key === p)!; return { key: p, name: row.name, attribution: row.default_attribution }; }), pulls, open: new Set(inRange.filter((d) => !d.isFinal).map((d) => d.platform!)), realNow: new Date() }),
    siteCheck: siteCheck(), ad: ad ? await adView() : null,
    filters: {
      goals: byGoal.map((g) => ({ key: g.key, label: goals.find((x) => x.key === g.key)?.label ?? g.key })), campaigns: campaigns.map((c) => ({ id: c.id, name: c.name, status: c.status, isExample: c.is_history })), groups: openGroups.map((g) => ({ id: g.id, name: g.name })),
      formats: [...new Set(ads.map((a) => a.format as AdFormat))].sort(), platforms: PLATFORMS.filter((p) => accountsUsed.some((a) => a.platform === p) || inRange.some((d) => d.platform === p)).map((key) => ({ key, name: nameOf(key) })),
    },
    catalogue: columns,
  };

  function nameOf(p: Platform) { return platforms.find((x) => x.key === p)?.name ?? p; }

  function crumbs(): Crumb[] {
    const at = (to: Parameters<typeof zoomTo>[1]) => resultsHref(zoomTo(state, to), {}, routes.results);
    return [
      { level: "workspace", id: null, name: "All campaigns", href: at({}) }, ...(campaign ? [{ level: "campaign" as const, id: campaign.id, name: campaign.name, href: at({ campaign: campaign.id }) }] : []),
      ...(campaign && group ? [{ level: "group" as const, id: group.id, name: group.name, href: at({ campaign: campaign.id, group: group.id }) }] : []),
      ...(campaign && group && ad ? [{ level: "ad" as const, id: ad.id, name: ad.name, href: at({ campaign: campaign.id, group: group.id, ad: ad.id }) }] : []),
    ];
  }

  /** The sentence is about the chosen days; the budget next to it is the whole campaign's, because that is what was approved. */
  function verdictView() {
    const said = goal!.key === "awareness" && !reachNow ? acrossPlatforms() : verdict(summary, target, pacing, { currency, words, minSpendMultiple: judgeMultiple, closing: closing() });
    return pacing ? { ...said, spend: { spent: pacing.spent, budget: pacing.budget, text: `${formatMoney(pacing.spent, currency)} of ${formatMoney(pacing.budget, currency)} spent` } } : said;
  }
  /** The advice below the sentence knows whether anything can be changed, so the sentence never asks for a change the advice does not have. */
  function closing(): { good?: string; close?: string; off?: string } {
    if (ended) { const over = inView.length > 1 ? "These campaigns have ended." : "The campaign has ended."; return { good: over, close: over, off: over }; }
    if (paused) { const still = inView.length === 1 ? "The campaign is paused." : inView.every((c) => c.status === "paused") ? "These campaigns are paused." : "None of these campaigns is running."; return { good: still, close: still, off: still }; }
    return [...actions.actions, ...actions.more].some((a) => a.does !== "nothing") ? {} : { off: "No change is safe to make yet." };
  }
  /** Awareness on several platforms: the same person may have seen the ads on two of them, so only the cost of reaching people is compared, platform by platform. */
  function acrossPlatforms(): ResultsView["verdict"] {
    const shownTimes = sum(inRange.map((d) => d.values.impressions)), known = platformRowsView.filter((p) => typeof p.numbers.cost_per_result === "number" && (p.numbers.spend ?? 0) > 0), money = (v: number) => formatMoney(v, currency);
    const average = divide(sum(known.map((p) => p.numbers.spend! * p.numbers.cost_per_result!)), sum(known.map((p) => p.numbers.spend)));
    const aim = target?.metric === "cpm_reach" ? target.value : null, early = spend <= 0 || (aim !== null && spend < aim * judgeMultiple) || average === null;
    const state = early ? "early" : aim === null ? "close" : average! <= aim ? "good" : average! <= aim * 1.2 ? "close" : "off";
    const sentence = spend <= 0 ? "Nothing spent yet. Numbers show up here once your ads start running." : early ? `Your ads were shown ${formatNumber(shownTimes)} times for ${money(spend)} so far. Too early to tell.`
      : `Your ads were shown ${formatNumber(shownTimes)} times. Reaching 1,000 people costs ${money(average!)} on average across platforms${aim === null ? "." : `, ${average! <= aim ? "under" : "over"} your ${money(aim)} target.`}`;
    return { state, sentence, number: { value: average, text: average === null ? "No data yet" : money(average), label: "Cost per 1,000 people" }, spend: { spent: spend, budget: null, text: `${money(spend)} spent` } };
  }

  function platformsBlock(): PlatformRow[] {
    const shownPlatforms = used.filter((p) => inRange.some((d) => d.platform === p) || days.some((d) => d.platform === p) || entities.some((e) => e.platform === p));
    const totalsOf = (p: Platform) => aggregate(inRange.filter((d) => d.platform === p).map((d) => d.values));
    const judged = labelPlatforms({
      now, timeZone, campaign: { id: "", name: "", goal: goal!.key as Goal, currency, words, targetCost: target && target.metric !== "roas" ? target.value : null, totalBudget: null, startsOn: range.since, endsOn: range.until },
      platforms: shownPlatforms.map((p) => ({ platform: p, name: nameOf(p), status: "live", totals: totalsOf(p), dailyBudget: 0, minDailyBudget: 0 })), groups: [], ads: [], links: { campaign: "", connections: "" },
    } satisfies InsightInput, rules);
    return shownPlatforms.map((p) => {
      const own = days.filter((d) => d.platform === p), earlier = before.filter((d) => d.platform === p), statuses = entities.filter((e) => e.platform === p && inScope(e)).map((e) => e.plain_status as PlainStatus);
      return {
        platform: p, name: nameOf(p), color: platforms.find((x) => x.key === p)?.color ?? "", href: resultsHref(state, { platform: state.platform === p ? null : p, table: null, cols: null }, routes.results),
        numbers: numbersOf(inRange.filter((d) => d.platform === p).map((d) => d.values), { goal: goal!.key as Goal, reach: scopeReach(p) }), previous: previous ? numbersOf(earlier.map((d) => d.values), { goal: goal!.key as Goal }) : null,
        billed: billedFor((r) => r.platform === p), label: judged.get(p) ?? { label: "Learning", why: "Too early to tell." }, status: statuses.length ? combined(statuses) : null,
        trend: Array.from({ length: 7 }, (_, n) => addDays(today, n - 6)).map((date) => { const v = own.find((d) => d.date === date)?.values; const results = (goal!.key === "awareness" ? v?.impressions : v?.results) ?? 0; return { date, results, spend: v?.spend ?? 0, costPerResult: divide(v?.spend ?? 0, goal!.key === "awareness" ? results / 1000 : results) }; }),
        siteResults: site.find((s) => s.platform === p) ? Number(site.find((s) => s.platform === p)!.results) : null,
      };
    });
  }
  function inScope(e: Entity) { return (!state.group || e.group_id === state.group) && (!state.ad || e.ad_id === state.ad); }

  async function tableRows(): Promise<TableRow[]> {
    const of = (r: MetricRow) => (dim === "campaign" ? r.campaignId : dim === "group" ? r.groupId : r.adId)!;
    const now7 = new Map(rows.map((r) => [of(r), r])), was = new Map(rowsBefore.map((r) => [of(r), r])), extraBy = groupBy(extraRows, (e: ExtraSum) => (dim === "campaign" ? e.campaign_id : dim === "group" ? e.group_id : e.ad_id));
    const numbers = (id: string, reachRow: ReachRow | null): Pick<TableRow, "numbers" | "previous" | "billed" | "isFinal"> => ({
      numbers: { ...numbersOf(now7.get(id)?.values ?? ZERO, { goal: goal!.key as Goal, reach: reachRow }), ...extrasOf(catalogue, extraBy.get(id) ?? []) }, previous: previous ? numbersOf(was.get(id)?.values ?? ZERO, { goal: goal!.key as Goal }) : null,
      billed: billedFor((r) => (dim === "campaign" ? r.campaign_id : dim === "group" ? r.group_id : r.ad_id) === id), isFinal: now7.get(id)?.isFinal ?? true,
    });
    const blank = { thumbnail: null, format: null, context: null, label: null, platformWord: null, reason: null, platforms: [] as Platform[], judgeScore: null };
    const here = (to: Parameters<typeof zoomTo>[1]) => resultsHref(zoomTo(state, to), {}, routes.results);
    const reachFor = (l: ReachRow["level"], id: string) => (onlyPlatform && !state.format ? reachOf((r) => r.level === l && r.platform === onlyPlatform && (l === "campaign" ? r.campaignId : l === "group" ? r.groupId : r.adId) === id) : null);

    if (kind === "platforms") return platformRowsView.map((p) => ({ ...blank, id: p.platform, name: p.name, href: p.href, label: p.label, status: p.status, statusWord: p.status ? plainWord(p.status) : "", platforms: [p.platform], numbers: p.numbers, previous: p.previous, billed: p.billed, isFinal: !inRange.some((d) => d.platform === p.platform && !d.isFinal) }));
    if (kind === "campaigns") return inView.filter((c) => now7.has(c.id) || c.status === "live" || c.status === "paused").map((c) => ({ ...blank, id: c.id, name: c.name, href: here({ campaign: c.id }), status: c.status, statusWord: plainWord(c.status), ...numbers(c.id, reachFor("campaign", c.id)) }));
    if (kind === "groups") {
      return openGroups.filter((g) => now7.has(g.id) || g.status === "active").map((g) => {
        const own = entities.filter((e) => e.group_id === g.id), status = g.status === "merged" ? "merged" : own.length ? combined(own.map((e) => e.plain_status as PlainStatus)) : "created";
        return { ...blank, id: g.id, name: g.name, href: here({ campaign: campaign!.id, group: g.id }), status, statusWord: status === "merged" ? "Merged into another audience" : plainWord(status), platforms: platformsOf(own), ...numbers(g.id, reachFor("group", g.id)) };
      });
    }
    const groupNames = new Map(openGroups.map((g) => [g.id, g.name])), labelOf = new Map(labels.map((l) => [l.ad_id, l])), byAd = groupBy(entities, (e) => e.ad_id);
    const listed = ads.filter((a) => (!state.group || a.group_id === state.group) && (!state.format || a.format === state.format) && (now7.has(a.id) || byAd.has(a.id)));
    const pictures = i.thumbnails === false ? new Map<string, string>() : await thumbnails(db, listed.map((a) => a.id));
    return listed.map((a) => {
      const own = byAd.get(a.id) ?? [], status = combined(own.map((e) => e.plain_status as PlainStatus)), label = labelOf.get(a.id), one = platform ? own[0] : null;
      return {
        ...blank, id: a.id, name: a.name, href: here({ campaign: a.campaign_id, group: a.group_id, ad: a.id }), thumbnail: pictures.get(a.id) ?? null, format: a.format as AdFormat, context: campaign ? (groupNames.get(a.group_id) ?? null) : (names.get(a.campaign_id) ?? null),
        label: label ? { label: label.label, why: label.why } : null, status, statusWord: plainWord(status), platformWord: one ? platformWord(one.platform_status, one.plain_status, platforms.find((p) => p.key === platform)?.statuses) : null, reason: own.find((e) => e.review_reason)?.review_reason ?? null,
        platforms: platformsOf(own), judgeScore: a.judge_score === null ? null : Number(a.judge_score), ...numbers(a.id, reachFor("ad", a.id)),
      };
    });
  }
  function platformsOf(list: Entity[]) { return PLATFORMS.filter((p) => list.some((e) => e.platform === p)); }

  async function usual() {
    const weights = used.map((p) => ({ p, v: aggregate(inRange.filter((d) => d.platform === p).map((d) => d.values)) }));
    const [published, industries, brand] = await Promise.all([benchmarkRows(), industryRows(), inView[0] ? db.from("brands").select("card").eq("id", inView[0].brand_id).maybeSingle().then(ok) : Promise.resolve(null)]);
    const industry = industries.find((x) => x.key === asObject(brand?.card).industry)?.benchmark_key ?? null;
    const mean = (metric: BenchmarkMetric, weight: "impressions" | "link_clicks") => {
      const known = weights.map(({ p, v }) => ({ w: v[weight] ?? 0, rate: benchmarkFor(published, { platform: p, goal: goal!.key as Goal, industry, metric })?.mid ?? null })).filter((k) => k.rate !== null && k.w > 0);
      return divide(sum(known.map((k) => k.w * k.rate!)), sum(known.map((k) => k.w)));
    };
    return { ctr: mean("ctr", "impressions"), conversionRate: goal!.key === "awareness" || goal!.key === "traffic" ? null : mean("conversion_rate", "link_clicks") };
  }

  function siteCheck(): SiteCheck | null {
    if (site.length === 0 || goal!.key === "awareness" || goal!.key === "app_installs") return null;
    const claimed = (p: Platform) => sum(inRange.filter((d) => d.platform === p).map((d) => d.values.results));
    const list = used.filter((p) => site.some((s) => s.platform === p)).map((p) => { const s = site.find((x) => x.platform === p)!; return { platform: p, name: nameOf(p), visits: Number(s.visits), results: Number(s.results), platformResults: claimed(p) }; });
    if (list.length === 0) return null;
    const results = sum(list.map((r) => r.results)), platformResults = sum(list.map((r) => r.platformResults)), visits = sum(list.map((r) => r.visits));
    const things = (n: number) => `${formatNumber(n, { digits: 0 })} ${Math.round(n) === 1 ? words.singular : words.plural}`;
    const reporter = list.length > 1 ? "The platforms report" : `${list[0]!.name} reports`;
    const why = Math.abs(platformResults - results) < 0.5 ? `That matches what ${list.length > 1 ? "the platforms report" : `${list[0]!.name} reports`}.` : `${reporter} ${things(platformResults)}. ${platformResults > results ? list.length > 1 ? "Each one counts its own way, and two can claim the same person." : "It can also count people who saw an ad and came back later on their own." : list.length > 1 ? "Some people were not counted by any platform." : "It did not count everyone."}`;
    return { visits, results, platformResults, rows: list, sentence: `${results < 0.5 ? `No ${words.plural}` : things(results)} came straight from a press on your ads. ${why}` };
  }

  async function adView(): Promise<AdResultView> {
    const own = entities.filter((e) => e.ad_id === ad!.id), siblings = ads.filter((a) => a.group_id === ad!.group_id);
    const [cards, peers] = await Promise.all([adCards(db, [ad!], { liveAdIds: new Set(own.some((e) => e.plain_status === "live" || e.plain_status === "learning") ? [ad!.id] : []) }), queryMetrics(db, { ...scope, ad: null }, range, ["ad"])]);
    const ranked = peers.map((p) => ({ id: p.adId, cost: divide(p.values.spend, p.values.results) })).filter((p): p is { id: string; cost: number } => p.cost !== null && siblings.some((s) => s.id === p.id)).sort((a, b) => a.cost - b.cost);
    const at = ranked.findIndex((r) => r.id === ad!.id), label = labels.find((l) => l.ad_id === ad!.id);
    return {
      card: cards[0]!, recipeHref: routes.ad(ad!.campaign_id, ad!.id), groupName: group?.name ?? "", label: label ? { label: label.label, why: label.why } : null,
      statuses: PLATFORMS.flatMap((p) => { const e = own.find((x) => x.platform === p); return e ? [{ platform: p, name: nameOf(p), status: e.plain_status as PlainStatus, statusWord: plainWord(e.plain_status), platformWord: platformWord(e.platform_status, e.plain_status, platforms.find((x) => x.key === p)?.statuses), reason: e.review_reason }] : []; }),
      judge: ad!.judge_score === null ? null : { score: Number(ad!.judge_score), rank: ad!.judge_rank }, real: { costPerResult: (totals.cost_per_result as number | null) ?? null, rank: at < 0 ? null : at + 1, /* Dropped ideas and ads that were turned down never had buyers */ of: siblings.filter((s) => peers.some((p) => p.adId === s.id)).length },
    };
  }
}

const later = (a: string, b: string | null) => (b && b > a ? b : a);

/** One target for everything in view: the campaign's own, or the average of several weighed by what each spent. */
async function targetFor(campaigns: Campaign[], days: MetricRow[], rows: MetricRow[], kind: ResultsTable, currency: string, today: string, goal: Goal): Promise<SuccessTarget | null> {
  if (days.length === 0 && campaigns.length !== 1) return null;
  const known: { target: SuccessTarget; weight: number }[] = [];
  for (const c of campaigns) {
    const target = targetOf(c, (await rateOn(c.currency, currency, today)) ?? 1);
    if (target) known.push({ target, weight: campaigns.length === 1 ? 1 : kind === "campaigns" ? (rows.find((r) => r.campaignId === c.id)?.values.spend ?? 0) : 1 });
  }
  const metric = known.sort((a, b) => b.weight - a.weight)[0]?.target.metric ?? targetMetricFor(goal), same = known.filter((k) => k.target.metric === metric && k.weight > 0);
  const value = divide(sum(same.map((k) => k.target.value * k.weight)), sum(same.map((k) => k.weight)));
  return value ? { metric, value, label: "" } : null;
}

async function adsIn(db: Db, s: Scope): Promise<Ad[]> {
  const out: Ad[] = [];
  for (const ids of chunk(s.campaigns ?? [], 100)) out.push(...(await pages<Ad>((from, to) => db.from("ads").select("id, name, format, group_id, campaign_id, judge_score, judge_rank").in("campaign_id", ids).order("id").range(from, to))));
  return out;
}
async function entitiesIn(db: Db, s: Scope, words: boolean): Promise<Entity[]> {
  const out: Entity[] = [];
  for (const ids of chunk(s.campaigns ?? [], 100)) out.push(...(await pages<Entity>((from, to) => {
    let q = db.from("platform_entities").select(words ? "ad_id, group_id, campaign_id, platform, plain_status, review_reason, platform_status" : "ad_id, group_id, campaign_id, platform, plain_status, review_reason").eq("level", "ad").in("campaign_id", ids);
    if (s.platforms) q = q.in("platform", s.platforms);
    return q.order("id").range(from, to) as unknown as PromiseLike<{ data: Entity[] | null; error: { message: string } | null }>;
  })));
  return out;
}
/** Visits and results counted by the app's own link tags. */
async function siteRows(db: Db, s: Scope, range: DateRange, ads: Ad[]) {
  const own = s.ad ? [s.ad] : s.group ? ads.filter((a) => a.group_id === s.group).map((a) => a.id) : s.format ? ads.filter((a) => a.format === s.format).map((a) => a.id) : null;
  return resultsRpc(db, "site_results_query", { p_workspace: s.workspaceId, p_source: s.source, p_since: range.since, p_until: range.until, p_platforms: s.platforms, p_campaigns: s.campaigns, p_ads: own });
}
/** The smallest finished picture of each ad: the poster of a film, the first card of a carousel. */
async function thumbnails(db: Db, adIds: string[]): Promise<Map<string, string>> {
  const kinds = ["poster", "image", "carousel_frame"], out = new Map<string, { path: string; rank: number }>();
  for (const ids of chunk(adIds, 100)) for (const a of must(await db.from("assets").select("ad_id, kind, aspect, storage_path").in("ad_id", ids).in("kind", kinds).eq("status", "ready").eq("position", 0).limit(1000))) {
    const rank = kinds.indexOf(a.kind) * 2 + (a.aspect === "1:1" ? 0 : 1), seen = a.ad_id ? out.get(a.ad_id) : null;
    if (a.ad_id && a.storage_path && (!seen || rank < seen.rank)) out.set(a.ad_id, { path: a.storage_path, rank });
  }
  const urls = await signedUrls([...out.values()].map((o) => o.path));
  return new Map([...out].flatMap(([id, o]) => (urls[o.path] ? [[id, urls[o.path]!] as const] : [])));
}
