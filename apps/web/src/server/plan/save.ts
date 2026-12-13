import "server-only";
import { createHash } from "node:crypto";
import { AdFormat, CampaignPlan, Platform, type AudienceTargeting, type BuyerBrief, type CampaignStatus } from "@marketone/core";
import type { Db, Json, Row } from "@marketone/core/db";
import { z } from "zod";
import { ok, serviceDb } from "@/server/db.ts";
import { UserError } from "@/server/errors.ts";
import { daysOf } from "./compute.ts";
import { nothingChosen, type Chosen, type PlanDraft, type PlanState } from "./types.ts";

const share = z.number().min(0).max(1);
/** campaigns.advanced.planning: what stands behind the plan, so it can be worked out again. */
const Planning = z.object({
  asked: z.object({ goal: z.boolean().default(false), budget: z.boolean().default(false) }).default({ goal: false, budget: false }),
  groupIds: z.array(z.string()).default([]),
  /** Platforms the budget could not cover. They come back when it can. */
  waiting: z.array(Platform).default([]),
  chosen: z.object({
    platformShares: z.partialRecord(Platform, share).default({}), groupShares: z.record(z.string(), share).default({}), targetCost: z.number().positive().nullable().default(null),
    adsPerGroup: z.number().int().nullable().default(null), formats: z.array(AdFormat).nullable().default(null),
  }).default(nothingChosen()),
});
export type Planning = z.infer<typeof Planning>;
const asObject = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
export const planningOf = (campaign: Pick<Row<"campaigns">, "advanced">): Planning => Planning.safeParse(asObject(campaign.advanced).planning ?? {}).data ?? Planning.parse({});
export const planOf = (campaign: Pick<Row<"campaigns">, "plan">): CampaignPlan | null => CampaignPlan.safeParse(campaign.plan).data ?? null;

/* ---------- Ids that come out the same on every retry ---------- */

const hash = (...parts: string[]) => createHash("sha256").update(parts.join("\u0000")).digest("hex");
export function stableId(...parts: string[]): string {
  const h = hash(...parts);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h.slice(16, 18), 16) & 0x3f) | 0x80).toString(16)}${h.slice(18, 20)}-${h.slice(20, 32)}`;
}
export const groupIdFor = (campaignId: string, g: { personaId?: string | null; name: string }): string => stableId("group", campaignId, g.personaId ?? g.name.trim().toLowerCase());
/** The same people in the same situation always get the same panel, so scores can be compared from one campaign to the next. */
export function panelKeyFor(targeting: AudienceTargeting, brief: Pick<BuyerBrief, "situation">): string {
  const list = (v: readonly string[]) => [...v].map((x) => x.trim().toLowerCase()).sort().join(",");
  return hash("panel", list(targeting.countries), list(targeting.cities), String(targeting.ageMin), String(targeting.ageMax), list(targeting.genders), list(targeting.interests), brief.situation.trim().toLowerCase()).slice(0, 24);
}

/* ---------- Reading a saved plan ---------- */

export interface SavedPlan { campaign: Row<"campaigns">; plan: CampaignPlan; groupIds: string[]; split: PlanState["split"] }
export async function loadSaved(workspaceId: string, campaignId: string, db: Db = serviceDb()): Promise<{ campaign: Row<"campaigns">; saved: SavedPlan | null }> {
  const campaign = ok(await db.from("campaigns").select("*").eq("id", campaignId).eq("workspace_id", workspaceId).maybeSingle());
  if (!campaign) throw new UserError("That campaign could not be found. It may have been removed.");
  const plan = planOf(campaign);
  if (!plan) return { campaign, saved: null };
  const [groups, allocations] = await Promise.all([
    db.from("audience_groups").select("id, name, persona_id, position, status").eq("campaign_id", campaignId).neq("status", "merged").order("position").order("id").then(ok),
    db.from("budget_allocations").select("group_id, platform, daily_budget").eq("campaign_id", campaignId).then(ok),
  ]);
  const rows = groups ?? [], known = planningOf(campaign).groupIds;
  // The order is kept with the plan. A plan written another way, such as an example campaign, is matched by name
  const groupIds = plan.groups.map((g, i) => {
    const at = known[i];
    return (at && rows.some((r) => r.id === at) ? at : undefined) ?? rows.find((r) => r.name === g.name && (r.persona_id ?? null) === (g.personaId ?? null))?.id ?? rows[i]?.id ?? groupIdFor(campaignId, g);
  });
  const days = daysOf(plan);
  return { campaign, saved: { campaign, plan, groupIds, split: (allocations ?? []).map((a) => ({ groupId: a.group_id, platform: a.platform as Platform, dailyBudget: Number(a.daily_budget), total: Number(a.daily_budget) * days })) } };
}

/** The decisions behind a saved plan. */
export function draftOf({ campaign, plan, groupIds }: SavedPlan): PlanDraft {
  const { chosen, waiting } = planningOf(campaign), daily = plan.platforms.reduce((s, p) => s + p.dailyBudget, 0);
  return {
    name: campaign.name, goal: plan.goal, promoted: plan.promoted, landingUrl: plan.landingUrl ?? null, groups: plan.groups.map(({ budgetShare: _share, ...g }, i) => ({ ...g, id: groupIds[i] as string })),
    platforms: [...plan.platforms.map((p) => ({ platform: p.platform, reason: p.reason, formats: p.formats, keep: true })), ...waiting.filter((w) => !plan.platforms.some((p) => p.platform === w)).map((platform) => ({ platform, reason: null, formats: null, keep: true, waiting: true }))],
    totalBudget: plan.totalBudget, startsOn: plan.startsOn, endsOn: plan.endsOn, learned: plan.learned, chosen,
    current: { platforms: Object.fromEntries(plan.platforms.map((p) => [p.platform, daily ? p.dailyBudget / daily : 0])), groups: Object.fromEntries(plan.groups.map((g, i) => [groupIds[i] as string, g.budgetShare])) },
    notes: plan.warnings,
  };
}

/**
 * The plan exactly as it was saved, for campaigns that can no longer be edited here. Every amount in it is the plan's own: the running budgets may have
 * been changed since, and would not add up to the plan's total.
 */
export function stateOf({ campaign, plan, groupIds, split }: SavedPlan): PlanState {
  const days = daysOf(plan), dailyTotal = plan.platforms.reduce((s, p) => s + p.dailyBudget, 0) || split.reduce((s, a) => s + a.dailyBudget, 0);
  const daily = (p: CampaignPlan["platforms"][number]) => p.dailyBudget || split.filter((a) => a.platform === p.platform).reduce((s, a) => s + a.dailyBudget, 0);
  const shares = plan.groups.reduce((s, g) => s + g.budgetShare, 0), planned = shares > 0 && plan.platforms.some((p) => p.dailyBudget > 0);
  const own = planned ? plan.platforms.flatMap((p) => plan.groups.flatMap((g, i) => (g.budgetShare > 0 ? [{ groupId: groupIds[i] as string, platform: p.platform, dailyBudget: (daily(p) * g.budgetShare) / shares, total: (daily(p) * g.budgetShare * days) / shares }] : []))) : split;
  return {
    plan, groupIds, split: own, leftOut: [], chosen: planningOf(campaign).chosen, days, dailyTotal, totalForEverything: plan.totalBudget,
    byPlatform: plan.platforms.map((p) => ({ platform: p.platform, dailyBudget: daily(p), total: daily(p) * days, share: dailyTotal ? daily(p) / dailyTotal : 0 })),
  };
}

/* ---------- Saving ---------- */

type Outcome = { ok: true; updated_at: string } | { ok: false; reason: "missing" | "status" | "stale"; status?: string };
interface SaveArgs { p_workspace: string; p_campaign: string; p_statuses: string[]; p_seen: string | null; p_values: Json; p_groups: Json; p_platforms: Json; p_allocations: Json }
/** From this area's migration, typed here until the generated types include it. */
type SaveRpc = (name: "save_campaign_plan", args: SaveArgs) => PromiseLike<{ data: Outcome | null; error: { message: string; details?: string | null } | null }>;

export interface SaveInput {
  workspaceId: string; campaignId: string; state: PlanState; connections: Partial<Record<Platform, string>>;
  /** Only saves while the campaign is in one of these. */
  statuses: CampaignStatus[]; status?: CampaignStatus;
  /** updated_at of the row this was worked out from. Null saves over whatever is there. */
  seen: string | null;
  /** Kept for later: whether the user tapped a goal and typed a budget. */
  asked?: Planning["asked"];
}
/** Writes the plan, its audiences, platforms and daily budgets together, or none of it. */
export async function savePlan(i: SaveInput, db: Db = serviceDb()): Promise<Outcome> {
  const { plan, groupIds, split, chosen, leftOut } = i.state;
  const planning = { groupIds, chosen: tidy(chosen, groupIds), waiting: leftOut.filter((l) => l.waiting).map((l) => l.platform), asked: i.asked ?? { goal: false, budget: false } };
  const call = db.rpc.bind(db) as unknown as SaveRpc;
  const result = ok(await call("save_campaign_plan", {
    p_workspace: i.workspaceId, p_campaign: i.campaignId, p_statuses: i.statuses, p_seen: i.seen,
    p_values: {
      name: plan.name, goal: plan.goal, plan, currency: plan.currency, total_budget: plan.totalBudget, starts_on: plan.startsOn, ends_on: plan.endsOn, target_cost: plan.successTarget.value,
      landing_url: plan.landingUrl ?? null, product_id: plan.promoted.productId ?? null, error: null, advanced: { planning }, ...(i.status ? { status: i.status } : {}),
    } as unknown as Json,
    p_groups: plan.groups.map((g, position) => ({
      id: groupIds[position], persona_id: g.personaId ?? null, name: g.name, description: g.description, brief: g.brief, targeting: g.targeting, is_test: g.isTest, budget_share: g.budgetShare,
      panel_key: panelKeyFor(g.targeting, g.brief), position, status: split.some((a) => a.groupId === groupIds[position]) ? "active" : "paused",
    })) as unknown as Json,
    p_platforms: plan.platforms.map((p) => ({ platform: p.platform, connection_id: i.connections[p.platform] ?? null, objective: p.objective, reason: p.reason, formats: p.formats })),
    p_allocations: split.map((a) => ({ group_id: a.groupId, platform: a.platform, daily_budget: a.dailyBudget })),
  }));
  if (!result) throw new Error("save_campaign_plan returned nothing");
  return result;
}

/** Forgets shares of audiences that are no longer in the plan. */
const tidy = (chosen: Chosen, groupIds: string[]): Chosen => ({ ...chosen, groupShares: Object.fromEntries(Object.entries(chosen.groupShares).filter(([id]) => groupIds.includes(id))) });

export const connectionIds = (platforms: readonly { platform: Platform; connection: { id: string } | null }[]): Partial<Record<Platform, string>> =>
  Object.fromEntries(platforms.flatMap((p) => (p.connection ? [[p.platform, p.connection.id]] : [])));
