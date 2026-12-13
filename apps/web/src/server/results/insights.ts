import "server-only";
import { detectInsights, INSIGHT_KINDS, labelAds, type InsightDraft } from "@marketone/core";
import { must, ok, serviceDb } from "@/server/db.ts";
import { campaignInput, type CampaignInput } from "./input.ts";
import { closeInsights, storeInsights, type StoreResult } from "./store.ts";
import { resultsDb } from "./tables.ts";

/** Keys written here look like "weak_ad:<campaign>:<ad>". Budget moves and market news have owners of their own. */
const KINDS = new Set<string>(INSIGHT_KINDS.filter((k) => k !== "market_change"));
export const budgetKey = (campaignId: string) => `budget:${campaignId}`;
const ownedBy = (campaignId: string) => (key: string) => { const [kind, id] = key.split(":"); return KINDS.has(kind ?? "") && id === campaignId; };

/** Advice about the speed of spending is about one budget. Once that is changed, it no longer holds. */
export const closePacing = (workspaceId: string, campaignId: string): Promise<number> => closeInsights(workspaceId, campaignId, (key) => key.startsWith(`pacing:${campaignId}`));

/** Looks at one campaign's latest numbers and updates its findings, its suggestions and the word next to each ad. */
export async function refreshInsights(i: { workspaceId: string; campaignId: string }): Promise<StoreResult> {
  const c = await campaignInput(i.workspaceId, i.campaignId), none: StoreResult = { added: 0, updated: 0, expired: 0 };
  if (!c) return none;
  await saveLabels(i, c);
  if (c.isHistory) return none;
  if (c.status === "ended") return { ...none, expired: (await closeInsights(i.workspaceId, i.campaignId, (key) => ownedBy(i.campaignId)(key) || key.startsWith(budgetKey(i.campaignId)))) };
  // Nobody sees advice about a paused campaign. What was open waits, and is checked again with the first numbers after the pause
  if (c.status === "paused") return none;
  const found = detectInsights(c.input, c.rules);
  return storeInsights({ ...i, brandId: c.brandId, brandName: c.brandName, source: c.source, now: c.input.now, drafts: await withoutRepeats(i.campaignId, found), owns: ownedBy(i.campaignId) });
}

/** The budget job weighs the same platforms in more detail, so its suggestion wins over the simpler one. */
async function withoutRepeats(campaignId: string, drafts: InsightDraft[]): Promise<InsightDraft[]> {
  if (!drafts.some((d) => d.kind === "better_platform")) return drafts;
  const weighed = must(await serviceDb().from("insights").select("id").eq("campaign_id", campaignId).eq("status", "open").like("dedupe_key", `${budgetKey(campaignId)}:%`).limit(1));
  return weighed.length ? drafts.filter((d) => d.kind !== "better_platform") : drafts;
}

async function saveLabels(i: { workspaceId: string; campaignId: string }, c: CampaignInput): Promise<void> {
  const db = resultsDb(serviceDb()), updated_at = new Date().toISOString(), base = { workspace_id: i.workspaceId, campaign_id: i.campaignId, updated_at };
  const rows = [...labelAds(c.input, c.rules)].flatMap(([ad_id, l]) => (l ? [{ ...base, ad_id, ...l }] : []));
  if (rows.length) ok(await db.from("result_labels").upsert(rows, { onConflict: "ad_id" }));
  ok(await db.from("result_labels").delete().eq("campaign_id", i.campaignId).lt("updated_at", updated_at));
}
