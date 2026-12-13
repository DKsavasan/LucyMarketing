import { AdFormat, AudienceTargeting, BuyerBrief, CampaignPlan, Goal, Platform } from "@marketone/core";
import { z } from "zod";
import { computePlan, toDraft } from "./compute.ts";
import { isDate } from "./dates.ts";
import { afterEdit, noteAgain } from "./last-time.ts";
import { platformsNamed } from "./sentence.ts";
import type { PlanDraft, PlanInputs, PlanState } from "./types.ts";

const day = (what: string) => z.string().refine(isDate, `Pick a real ${what}.`);
const share = z.number().min(0).max(1);
const pageUrl = z.url({ protocol: /^https?$/, message: "Enter a full web address, starting with https://" }).max(1000);

export const GroupChange = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1, "Give the audience a name.").max(120).optional(),
  description: z.string().trim().min(1, "Say who they are in one line.").max(400).optional(),
  targeting: AudienceTargeting.partial().optional(),
  brief: BuyerBrief.partial().optional(),
  isTest: z.boolean().optional(),
});

/** Anything on the plan card. Leave a field out to keep it. */
export const PlanChange = z.object({
  name: z.string().trim().min(1, "Give the campaign a name.").max(120),
  goal: Goal,
  promoted: CampaignPlan.shape.promoted,
  landingUrl: pageUrl.nullable(),
  totalBudget: z.number("Enter the budget as a number.").positive("Set a budget above zero.").max(1_000_000_000),
  startsOn: day("start date"), endsOn: day("end date"),
  /** Null goes back to the figure worked out from past results or published averages. */
  targetCost: z.number().positive("The target has to be above zero.").max(1_000_000_000).nullable(),
  adsPerGroup: z.number().int().min(1, "Make at least one ad per audience.").max(5, "Five ads per audience is the most."),
  /** Null goes back to the formats that suit each platform. */
  formats: z.array(AdFormat).min(1, "Pick at least one kind of ad.").nullable(),
  /** The full list of platforms to run on. */
  platforms: z.array(Platform).min(1, "Keep at least one platform."),
  /** Share of the budget, 0 to 1. Platforms left out of the list share what remains. Null goes back to the suggested split. */
  platformShares: z.partialRecord(Platform, share).nullable(),
  /** By audience group id, 0 to 1. Null goes back to the suggested split. */
  groupShares: z.record(z.uuid(), share).nullable(),
  groups: z.array(GroupChange).max(4),
}).partial();
export type PlanChange = z.infer<typeof PlanChange>;

/** The moved shares stay where they were put; the rest share what is left, in the proportions they had. `steady` ones do not move. */
function rebalance<K extends string>(moved: Partial<Record<K, number>>, current: Partial<Record<K, number>>, steady: (id: K) => boolean = () => false): Partial<Record<K, number>> {
  const entries = (o: Partial<Record<K, number>>) => Object.entries(o) as [K, number][];
  const others = entries(current).filter(([id, v]) => moved[id] === undefined && v > 0);
  const still = others.filter(([id]) => steady(id)), open = others.filter(([id]) => !steady(id));
  const total = (list: [K, number][]) => list.reduce((s, [, v]) => s + v, 0);
  const room = Math.max(0, 1 - total(entries(moved)) - total(still));
  return Object.fromEntries([...entries(moved), ...still, ...open.map(([id, v]) => [id, (room * v) / total(open)] as [K, number])]) as Partial<Record<K, number>>;
}

/** The planner's reason for where the ads run stops being true once the person picks the platforms. */
const NAMES = Platform.options.map((platform) => ({ platform, name: platform[0]!.toUpperCase() + platform.slice(1) }));
const aboutPlatforms = (n: PlanDraft["notes"][number]): boolean => n.code === "assumption" && (/\bplatforms?\b/i.test(n.message) || platformsNamed(n.message, NAMES).length > 0);

export function applyChange(draft: PlanDraft, c: PlanChange, inputs: PlanInputs): PlanDraft {
  const chosen = { ...draft.chosen };
  if (c.targetCost !== undefined) chosen.targetCost = c.targetCost;
  if (c.adsPerGroup !== undefined) chosen.adsPerGroup = c.adsPerGroup;
  if (c.formats !== undefined) chosen.formats = c.formats;
  if (c.platformShares !== undefined) chosen.platformShares = c.platformShares ? rebalance(c.platformShares, { ...chosen.platformShares, ...draft.current?.platforms }) : {};
  if (c.groupShares !== undefined) {
    const tests = new Set(draft.groups.filter((g) => g.isTest).map((g) => g.id));
    chosen.groupShares = c.groupShares ? (rebalance<string>(c.groupShares, { ...chosen.groupShares, ...draft.current?.groups }, (id) => tests.has(id)) as Record<string, number>) : {};
  }
  const newGoal = c.goal !== undefined && c.goal !== draft.goal;
  // A target and the reasons for each platform belong to the goal they were set for
  if (newGoal && c.targetCost === undefined) chosen.targetCost = null;

  let platforms = draft.platforms;
  if (c.platforms) {
    const asked = new Set(c.platforms);
    // Asking for one that was waiting for a bigger budget puts it in whatever it takes. The others keep waiting
    platforms = [...[...asked].map((platform) => ({ platform, reason: null, formats: null, ...draft.platforms.find((p) => p.platform === platform), keep: true, waiting: false })), ...draft.platforms.filter((p) => p.waiting && !asked.has(p.platform))];
    chosen.platformShares = Object.fromEntries(Object.entries(chosen.platformShares).filter(([p]) => platforms.some((x) => x.platform === p)));
  }
  if (newGoal) platforms = platforms.map((p) => ({ ...p, reason: null, formats: null }));

  const groups = !c.groups ? draft.groups : draft.groups.map((g) => {
    const edit = c.groups?.find((x) => x.id === g.id);
    return edit ? { ...g, name: edit.name ?? g.name, description: edit.description ?? g.description, isTest: edit.isTest ?? g.isTest, targeting: { ...g.targeting, ...edit.targeting }, brief: { ...g.brief, ...edit.brief } } : g;
  });
  if (groups.length && groups.every((g) => g.isTest)) groups[0] = { ...groups[0]!, isTest: false };

  const touchedMoneyOrDates = c.totalBudget !== undefined || c.startsOn !== undefined || c.endsOn !== undefined, ownChoice = !!c.platforms || !!c.platformShares || newGoal;
  const next: PlanDraft = {
    ...draft, name: c.name ?? draft.name, goal: c.goal ?? draft.goal, promoted: c.promoted ?? draft.promoted, landingUrl: c.landingUrl === undefined ? draft.landingUrl : c.landingUrl,
    totalBudget: c.totalBudget ?? draft.totalBudget, startsOn: c.startsOn ?? draft.startsOn, endsOn: c.endsOn ?? draft.endsOn, platforms, groups, chosen,
    learned: ownChoice ? afterEdit(draft.learned, "choice") : touchedMoneyOrDates ? afterEdit(draft.learned, "amount") : draft.learned,
    notes: draft.notes.filter((n) => !(c.totalBudget !== undefined && n.code === "other_currency") && !(touchedMoneyOrDates && (n.code === "suggested_budget" || n.code === "dates_changed")) && !(c.platforms && aboutPlatforms(n)) && !(ownChoice && n.code === "too_early")),
  };
  return touchedMoneyOrDates ? noteAgain(next, inputs) : next;
}

/**
 * The plan as it would be after a change, with nothing saved. Runs in the browser: pass the `state` and `inputs` from the plan screen.
 * Always preview from the saved state, not from an earlier preview, so dragging back and forth ends where it started.
 */
export function previewPlan(state: PlanState, change: PlanChange, inputs: PlanInputs): PlanState {
  return computePlan(applyChange(toDraft(state), change, inputs), inputs);
}
