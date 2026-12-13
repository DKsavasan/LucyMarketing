import "server-only";
import { ActionPayload, DAY_MS, type InsightDraft } from "@marketone/core";
import type { Row } from "@marketone/core/db";
import { must, ok, serviceDb } from "@/server/db.ts";
import { stableId } from "@/server/generation/ids.ts";
import { movesMoney } from "./links.ts";
import { pages } from "./rpc.ts";
import { asJson, groupBy } from "./util.ts";
import { wordInsights } from "./wording.ts";

/** After someone acts on a finding it stays quiet for a week of results, so the change has time to show. */
const QUIET_DAYS = 7;
/** A finding someone waved away only comes back when at least this many times more money is at stake. */
const WORSE = 2;
type InsightRow = Row<"insights">;
type Known = Pick<InsightRow, "id" | "dedupe_key" | "status" | "evidence" | "money_at_stake" | "severity" | "what" | "why" | "action_label">;
export interface StoreResult { added: number; updated: number; expired: number }

/**
 * Makes the open findings of one campaign match `drafts`: new ones are added, known ones get today's numbers, and ones that no longer hold are closed
 * together with their suggestion. Only touches findings whose key `owns` accepts. Running it twice changes nothing.
 */
export async function storeInsights(i: {
  workspaceId: string; campaignId: string; brandId: string; brandName: string; source: "demo" | "live"; now: Date; drafts: InsightDraft[]; owns(key: string): boolean;
}): Promise<StoreResult> {
  const db = serviceDb();
  const rows = (await pages<Known>((from, to) => db.from("insights").select("id, dedupe_key, status, evidence, money_at_stake, severity, what, why, action_label").eq("workspace_id", i.workspaceId).eq("campaign_id", i.campaignId).order("created_at", { ascending: false }).order("id").range(from, to)))
    .filter((r) => i.owns(r.dedupe_key));
  const byKey = groupBy(rows, (r) => r.dedupe_key), open = rows.filter((r) => r.status === "open");
  const actions = open.length || rows.some((r) => r.status === "acted") ? must(await db.from("suggested_actions").select("id, insight_id, status, applied_at, payload").eq("workspace_id", i.workspaceId).eq("campaign_id", i.campaignId).not("insight_id", "is", null).limit(1000)) : [];

  const wanted = new Map(i.drafts.map((d) => [d.dedupeKey, d]));
  const stale = open.filter((r) => !wanted.has(r.dedupe_key) && !actions.some((a) => a.insight_id === r.id && a.status === "applying"));
  if (stale.length) {
    const ids = stale.map((r) => r.id);
    ok(await db.from("suggested_actions").update({ status: "expired" }).in("insight_id", ids).eq("status", "proposed"));
    ok(await db.from("insights").update({ status: "expired" }).in("id", ids).eq("status", "open"));
  }

  let updated = 0;
  const fresh: InsightDraft[] = [];
  for (const d of wanted.values()) {
    const known = byKey.get(d.dedupeKey) ?? [], current = known.find((r) => r.status === "open");
    if (current) { if (await refresh(current, d)) updated++; continue; }
    if (!isQuiet(known, d)) fresh.push(d);
  }

  const added: { id: string; draft: InsightDraft }[] = [];
  for (const d of fresh) {
    const round = (byKey.get(d.dedupeKey) ?? []).length, id = stableId("insight", i.workspaceId, d.dedupeKey, round);
    const { error } = await db.from("insights").insert({
      id, workspace_id: i.workspaceId, brand_id: i.brandId, campaign_id: i.campaignId, group_id: d.groupId ?? null, ad_id: d.adId ?? null, platform: d.platform ?? null, kind: d.kind, severity: d.severity, what: d.what, why: d.why,
      money_at_stake: d.moneyAtStake, action_label: d.actionLabel || null, evidence: asJson(d.evidence), dedupe_key: d.dedupeKey, source: i.source, created_at: i.now.toISOString(),
    });
    // Another run got there first
    if (error && error.code !== "23505") throw new Error(`Database: ${error.message}`);
    if (d.action) ok(await db.from("suggested_actions").upsert({ id: stableId(id, "action"), workspace_id: i.workspaceId, insight_id: id, campaign_id: i.campaignId, payload: asJson(d.action), label: d.actionLabel, reason: d.why, moves_money: movesMoney(d.action), created_at: i.now.toISOString() }, { onConflict: "id", ignoreDuplicates: true }));
    if (!error) added.push({ id, draft: d });
  }

  // The finding is on screen already; nicer wording may take a few seconds more
  const worded = await wordInsights({ workspaceId: i.workspaceId, campaignId: i.campaignId, brandName: i.brandName, drafts: added.map((a) => a.draft) });
  for (const [n, a] of added.entries()) {
    const w = worded[n]!;
    if (w.what === a.draft.what && w.why === a.draft.why && w.actionLabel === a.draft.actionLabel) continue;
    const won = must(await db.from("insights").update({ what: w.what, why: w.why, action_label: w.actionLabel || null }).eq("id", a.id).eq("status", "open").eq("what", a.draft.what).select("id"));
    if (won.length) ok(await db.from("suggested_actions").update({ label: w.actionLabel, reason: w.why }).eq("insight_id", a.id).eq("status", "proposed"));
  }
  return { added: added.length, updated, expired: stale.length };

  /** New numbers replace the old sentence with the app's own, because the old wording would quote the old numbers. */
  async function refresh(row: Known, d: InsightDraft): Promise<boolean> {
    const action = actions.find((a) => a.insight_id === row.id), written = (v: unknown) => JSON.stringify(readPayload(v));
    const otherAction = !!d.action && !!action && (action.status === "proposed" || action.status === "failed") && written(action.payload) !== written(d.action);
    const same = !otherAction && JSON.stringify(row.evidence) === JSON.stringify(d.evidence) && Math.abs(Number(row.money_at_stake ?? 0) - (d.moneyAtStake ?? 0)) < 0.5;
    if (same) return false;
    ok(await db.from("insights").update({ what: d.what, why: d.why, severity: d.severity, money_at_stake: d.moneyAtStake, action_label: d.actionLabel || null, evidence: asJson(d.evidence) }).eq("id", row.id).eq("status", "open"));
    if (d.action) ok(await db.from("suggested_actions").update({ payload: asJson(d.action), label: d.actionLabel, reason: d.why, moves_money: movesMoney(d.action) }).eq("insight_id", row.id).eq("status", "proposed"));
    // A suggestion that failed is offered again only once it has become a different one
    if (d.action && otherAction) ok(await db.from("suggested_actions").update({ status: "proposed", error: null, applied_by: null, applied_user: null, payload: asJson(d.action), label: d.actionLabel, reason: d.why, moves_money: movesMoney(d.action) }).eq("insight_id", row.id).eq("status", "failed"));
    return true;
  }

  function isQuiet(known: Known[], d: InsightDraft): boolean {
    return known.some((r) => {
      if (r.status === "dismissed") return (d.moneyAtStake ?? 0) < WORSE * Math.max(1, Number(r.money_at_stake ?? 0)) || d.moneyAtStake === null;
      if (r.status !== "acted") return false;
      const done = actions.filter((a) => a.insight_id === r.id && a.applied_at), last = done.map((a) => Date.parse(a.applied_at!)).sort((a, b) => b - a)[0];
      return last === undefined || i.now.getTime() - last < QUIET_DAYS * DAY_MS;
    });
  }
}

/** Closes everything still waiting on a campaign that has finished. */
export async function closeInsights(workspaceId: string, campaignId: string, owns: (key: string) => boolean): Promise<number> {
  const db = serviceDb();
  const open = must(await db.from("insights").select("id, dedupe_key").eq("workspace_id", workspaceId).eq("campaign_id", campaignId).eq("status", "open")).filter((r) => owns(r.dedupe_key));
  if (open.length === 0) return 0;
  const ids = open.map((r) => r.id);
  ok(await db.from("suggested_actions").update({ status: "expired" }).in("insight_id", ids).eq("status", "proposed"));
  ok(await db.from("insights").update({ status: "expired" }).in("id", ids));
  return ids.length;
}

export const readPayload = (value: unknown): ActionPayload | null => ActionPayload.safeParse(value).data ?? null;
