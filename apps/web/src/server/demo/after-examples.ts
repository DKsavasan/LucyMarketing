import "server-only";
import { dateInZone, formatMoney, formatNumber, Platform, type CampaignPlan, type CampaignStatus } from "@marketone/core";
import type { Json, Row } from "@marketone/core/db";
import { send } from "@/inngest/client.ts";
import { routes } from "@/lib/routes.ts";
import { workspaceNow } from "@/server/clock.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import type { DigestContent } from "@/server/learning/digest.ts";
import { notify } from "@/server/notify.ts";
import { computePlan, daysOf, nowhereToRun, outlook } from "@/server/plan/compute.ts";
import { namesExamples, TARGET_CHANGED, withoutExamples, type Removed } from "@/server/plan/examples.ts";
import { loadPlanInputs } from "@/server/plan/inputs.ts";
import { withoutPast } from "@/server/plan/past.ts";
import { platformsNamed } from "@/server/plan/sentence.ts";
import { connectionIds, draftOf, loadSaved, planningOf, savePlan, type SavedPlan } from "@/server/plan/save.ts";
import type { PlanInputs } from "@/server/plan/types.ts";
import { reportError } from "@/server/report.ts";

/*
 * What the example campaigns left behind in a person's own plans and weekly summaries. The rows themselves go in one transaction, see remove_examples.
 */

const EXAMPLE = { is_history: true, source: "demo" } as const;
const PUBLISHED: ReadonlySet<string> = new Set<CampaignStatus>(["publishing", "live", "paused", "ended"]);
/** Ads are being made from these numbers, or have been, so the budget stays where it is. */
const SPLIT_STAYS: ReadonlySet<string> = new Set<CampaignStatus>([...(PUBLISHED as ReadonlySet<CampaignStatus>), "generating"]);
const TRIES = 4;
/** "No still picture ads on Meta", "Video ads added on Meta and Snapchat" */
const ABOUT_FORMATS = /^(?:No )?(?:still picture|carousel|video|text) ads (?:added )?on /i;

export interface Leftovers { lessons: string[]; summaries: { id: string; content: DigestContent }[] }
/** Read before the examples go, because afterwards nobody knows any more what they said. */
export async function leftoversOf(workspaceId: string): Promise<Leftovers> {
  const db = serviceDb(), examples = must(await db.from("campaigns").select("id").eq("workspace_id", workspaceId).match(EXAMPLE).limit(200)).map((c) => c.id);
  if (!examples.length) return { lessons: [], summaries: [] };
  const [lessons, digests] = await Promise.all([
    db.from("lessons").select("text").eq("workspace_id", workspaceId).in("campaign_id", examples).limit(500).then(must), db.from("digests").select("id, content").eq("workspace_id", workspaceId).limit(500).then(must),
  ]);
  return { lessons: lessons.map((l) => l.text), summaries: digests.map((d) => ({ id: d.id, content: d.content as unknown as DigestContent })) };
}

/* ---------- Plans ---------- */

export interface Reworked { /** Plans that were not published yet. */ plans: number; /** Published campaigns that got another target. */ targets: number }
/**
 * Works out again what nobody set by hand. A plan that is not published gets new numbers and a new split. A published campaign keeps its budget: only a
 * target that came from the examples is replaced, and it says so. Running it twice changes nothing the second time.
 */
export async function plansWithout(workspaceId: string, gone: readonly string[]): Promise<Reworked> {
  const db = serviceDb(), done: Reworked = { plans: 0, targets: 0 };
  const own = must(await db.from("campaigns").select("id, brand_id, created_at, launched_at, is_history").eq("workspace_id", workspaceId).not("plan", "is", null).order("created_at").limit(1000));
  // They were added again in the meantime
  if (own.some((c) => c.is_history)) return done;
  const inputs = new Map<string, Promise<PlanInputs>>(), stay = must(await db.from("lessons").select("text").eq("workspace_id", workspaceId).limit(500)).map((l) => l.text), moved: string[] = [];
  for (const c of own) {
    const onlyExamples = !own.some((o) => o.id !== c.id && o.brand_id === c.brand_id && o.launched_at !== null && o.launched_at < c.created_at);
    try {
      const r = await rework(workspaceId, c.id, { gone, stay, onlyExamples }, (brandId, currency) => { const key = `${brandId}|${currency}`, known = inputs.get(key) ?? loadPlanInputs({ workspaceId, brandId, currency }); inputs.set(key, known); return known; });
      if (r === "plan") done.plans++;
      if (r === "target") { done.targets++; moved.push(c.id); }
    } catch (e) { reportError(e, "plan without the examples", { workspaceId, campaignId: c.id }); }
  }
  if (moved.length) {
    const { timezone } = must(await db.from("workspaces").select("timezone").eq("id", workspaceId).single()), today = dateInZone(await workspaceNow(workspaceId), timezone || "UTC");
    // Findings such as "above your target" are looked at again with the new one
    await send("metrics/updated", { workspaceId, campaignIds: moved, since: today, until: today }).catch((e: unknown) => reportError(e, "findings after a new target", { workspaceId }));
  }
  return done;
}

async function rework(workspaceId: string, campaignId: string, removed: Removed, inputsFor: (brandId: string, currency: string) => Promise<PlanInputs>): Promise<"plan" | "target" | "words" | null> {
  for (let n = 0; n < TRIES; n++) {
    const { campaign, saved } = await loadSaved(workspaceId, campaignId);
    if (!saved || campaign.status === "planning") return null;
    const inputs = await inputsFor(campaign.brand_id, campaign.currency), words = withoutExamples(saved.plan, removed);
    const whole = SPLIT_STAYS.has(campaign.status) ? null : replanned(saved, inputs, words);
    if (whole) {
      if (same(whole.plan, saved.plan)) return null;
      const result = await savePlan({ workspaceId, campaignId, state: whole, connections: connectionIds(inputs.platforms), statuses: [campaign.status as CampaignStatus], seen: campaign.updated_at, asked: planningOf(campaign).asked });
      // Why it went wrong last time still stands
      if (result.ok && campaign.error) ok(await serviceDb().from("campaigns").update({ error: campaign.error }).eq("id", campaignId).eq("status", campaign.status).is("error", null));
      if (result.ok) return "plan";
      if (result.reason === "missing") return null;
      continue;
    }
    const { plan, target } = corrected(saved, inputs, words);
    if (same(plan, saved.plan)) return null;
    const kept = must(await serviceDb().from("campaigns").update({ plan: plan as unknown as NonNullable<Json>, target_cost: plan.successTarget.value }).eq("id", campaignId).eq("updated_at", campaign.updated_at).select("id"));
    if (!kept.length) continue;
    for (const p of plan.platforms) if (words.unexplained.includes(p.platform)) ok(await serviceDb().from("campaign_platforms").update({ reason: p.reason }).eq("campaign_id", campaignId).eq("platform", p.platform));
    if (!target) return PUBLISHED.has(campaign.status) ? "words" : "plan";
    await notify({ workspaceId, kind: TARGET_CHANGED, title: `${campaign.name} has a new target`, body: target, href: routes.plan(campaignId), dedupeKey: `target:${campaignId}` });
    return "target";
  }
  return null;
}
/** Property order differs between what the database hands back and what we work out. */
const sorted = (v: unknown): unknown => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sorted(x)])) : v);
const same = (a: unknown, b: unknown): boolean => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

type Words = ReturnType<typeof withoutExamples>;
/** Everything worked out again, the way the plan page does it. Null when that would leave it with nowhere to run, or without a platform its finished ads were made for. */
function replanned(saved: SavedPlan, inputs: PlanInputs, words: Words) {
  const draft = draftOf(saved), withAds = saved.campaign.status === "review";
  // Finished ads have no text for a platform that comes back now
  const freed = withAds ? [] : formatsFreed(saved.plan, words), platforms = draft.platforms.filter((p) => !withAds || !p.waiting).map((p) => ({ ...p, ...(words.unexplained.includes(p.platform) ? { reason: null } : {}), ...(freed.includes(p.platform) ? { formats: null } : {}) }));
  const state = computePlan({ ...draft, platforms, learned: words.learned, notes: words.warnings }, inputs);
  if (nowhereToRun(state) || (withAds && state.plan.platforms.length !== saved.plan.platforms.length)) return null;
  const waiting = withAds ? draft.platforms.filter((p) => p.waiting).map((p) => ({ platform: p.platform, name: p.platform, code: "budget" as const, reason: "", waiting: true })) : [];
  return { ...state, leftOut: [...state.leftOut.filter((l) => !waiting.some((w) => w.platform === l.platform)), ...waiting] };
}

/** Platforms where an example decided which kinds of ad run. Without it they take the kinds that suit them again. */
function formatsFreed(plan: CampaignPlan, words: Words): Platform[] {
  const gone = plan.learned.filter((l) => !words.learned.includes(l) && ABOUT_FORMATS.test(l.change));
  return platformsNamed(gone.map((l) => l.change).join(" "), Platform.options.map((platform) => ({ platform, name: platform[0]!.toUpperCase() + platform.slice(1) })));
}

/** The same budget in the same places, without the words and without the target that came from examples. */
function corrected(saved: SavedPlan, inputs: PlanInputs, words: Words): { plan: CampaignPlan; /** What to tell the person. Null when their target stays. */ target: string | null } {
  const { campaign, plan } = saved, published = PUBLISHED.has(campaign.status), days = daysOf(plan), money = (n: number) => formatMoney(n, plan.currency);
  const platforms = plan.platforms.map((p) => (words.unexplained.includes(p.platform) ? { ...p, reason: inputs.platforms.find((x) => x.platform === p.platform)?.goals[plan.goal]?.reason ?? "" } : p));
  const next: CampaignPlan = { ...plan, platforms, learned: words.learned, warnings: words.warnings }, { targetCost } = planningOf(campaign).chosen;
  // The forecast names what it rests on, and the target was worked out from the same costs
  if (!namesExamples(plan.expect.note)) return { plan: next, target: null };
  const { expect, successTarget, typical, price } = outlook(published ? withoutPast(inputs) : inputs, {
    goal: plan.goal, totalBudget: plan.totalBudget, productId: plan.promoted.productId ?? null, targetCost,
    spend: plan.platforms.map((p) => ({ platform: p.platform, name: inputs.platforms.find((x) => x.platform === p.platform)?.name ?? p.platform, amount: p.dailyBudget * days })),
  });
  const before = plan.successTarget.value, now = successTarget.value;
  if (targetCost !== null || before === now) return { plan: { ...next, expect }, target: null };
  const why = typical === null ? "worked out from your budget" : price !== null && now === price ? "what one sells for, because a sale should not cost more than it brings in" : "from published averages for businesses like yours";
  const target = `The old target of ${money(before)} came from the example campaigns you removed. It is now ${money(now)}, ${why}.`;
  return { plan: { ...next, expect, successTarget, ...(published ? { warnings: [...next.warnings, { code: TARGET_CHANGED, message: target }] } : {}) }, target: published ? target : null };
}

/* ---------- Weekly summaries ---------- */

const numbersIn = (text: string): string[] => text.match(/\d+(?:[.,]\d+)*/g) ?? [];
/** The words of a summary once the lessons from examples are out of it. What rests on one of those is said again from the numbers, or left out. */
export function summaryWithout(before: DigestContent, after: DigestContent, gone: readonly string[]): DigestContent {
  const kept = new Set(after.learned.map((l) => l.lesson)), theirs = (before.learned ?? []).filter((l) => !kept.has(l.lesson)), ours = new Set(numbersIn(JSON.stringify([after.learned, after.numbers, after.period])));
  const removed: Removed = { gone: [...gone, ...theirs.map((l) => l.lesson)], stay: after.learned.map((l) => l.lesson), onlyExamples: false }, figures = new Set(theirs.flatMap((l) => numbersIn(`${l.lesson} ${l.evidence}`)).filter((x) => x.length > 1 && !ours.has(x)));
  const rests = (text: string | null | undefined): boolean => !!text && (namesExamples(text) || /\(example\)/i.test(text) || numbersIn(text).some((x) => figures.has(x)) || withoutExamples({ learned: [{ lesson: text, evidence: "", change: "" }], platforms: [], warnings: [] }, removed).learned.length === 0);
  const main = after.numbers?.campaigns?.[0], said = main ? `${main.name}: ${formatMoney(main.spend, after.numbers.currency)} spent, ${formatNumber(main.results)} ${main.resultWord}.` : "No ads ran this week.";
  const next = after.nextCampaign;
  return {
    ...after, verdict: rests(after.verdict) ? said : after.verdict, subject: rests(after.subject) ? said.replace(/\.$/, "").slice(0, 80) : after.subject, watch: rests(after.watch) ? null : after.watch,
    ...(next ? { nextCampaign: { sentence: namesExamples(next.sentence) ? "Advertise what we sell best this month" : next.sentence, why: rests(next.why) ? "The reason for this idea came from the example campaigns you removed." : next.why } } : {}),
  };
}

/** The lessons and numbers of the examples are out of these already. This takes care of the sentences around them. */
export async function summariesWithout(workspaceId: string, { lessons, summaries }: Leftovers): Promise<number> {
  const db = serviceDb(), now = must(await db.from("digests").select("id, content").eq("workspace_id", workspaceId).limit(500));
  let changed = 0;
  for (const d of now) {
    const before = summaries.find((s) => s.id === d.id)?.content, after = d.content as unknown as DigestContent;
    if (!before || same(before, after)) continue;
    const content = summaryWithout(before, after, lessons);
    changed++;
    if (same(content, after)) continue;
    ok(await db.from("digests").update({ content: content as unknown as NonNullable<Json> }).eq("id", d.id));
    // The notice about it opens with the same words
    if (content.verdict !== after.verdict) ok(await db.from("notifications").update({ body: content.verdict }).eq("workspace_id", workspaceId).eq("dedupe_key", `digest:${d.id}`));
  }
  return changed;
}
