import "server-only";
import { ActionPayload, type InsightKind, type Platform } from "@marketone/core";
import type { Db, Row } from "@marketone/core/db";
import { must } from "@/server/db.ts";
import { routes } from "@/lib/routes.ts";
import type { Scope } from "./data.ts";
import { actionHref, movesMoney, opensPage } from "./links.ts";
import type { ActionCard, Change } from "./types.ts";
import { readUndo } from "./undo.ts";

const CARDS = 3, CHANGES = 20;
type Insight = Row<"insights"> & { suggested_actions: Pick<Row<"suggested_actions">, "id" | "payload" | "label" | "status" | "error" | "created_at">[] };

/** The next moves for what is on screen, the most money at stake first. `resting` campaigns are paused or over: they spend nothing, so nothing is at stake and nothing can be changed. */
export async function actionsView(db: Db, s: Scope, names: Map<string, string>, resting: ReadonlySet<string>): Promise<{ actions: ActionCard[]; more: ActionCard[] }> {
  let q = db.from("insights").select("*, suggested_actions(id, payload, label, status, error, created_at)").eq("workspace_id", s.workspaceId).eq("status", "open");
  if (s.ad) q = q.eq("ad_id", s.ad);
  else if (s.group) q = q.eq("group_id", s.group);
  if (s.campaigns?.length) q = q.or(`campaign_id.is.null,campaign_id.in.(${s.campaigns.join(",")})`);
  if (resting.size) q = q.or(`campaign_id.is.null,campaign_id.not.in.(${[...resting].join(",")})`);
  if (s.platforms) q = q.or(`platform.is.null,platform.in.(${s.platforms.join(",")})`);
  const rows = must(await q.order("money_at_stake", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false }).limit(60)) as unknown as Insight[];
  const inScope = rows.filter((r) => r.campaign_id === null || names.has(r.campaign_id));
  const cards = inScope.flatMap((r): ActionCard[] => {
    const action = r.suggested_actions.filter((a) => a.status === "proposed" || a.status === "applying" || a.status === "failed").sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    if (!action && r.suggested_actions.length) return [];
    const payload = action ? (ActionPayload.safeParse(action.payload).data ?? null) : null;
    return [{
      insightId: r.id, actionId: action?.id ?? null, kind: r.kind as InsightKind, severity: r.severity as ActionCard["severity"], what: r.what, why: r.why, actionLabel: action?.label ?? null, evidence: readEvidence(r.evidence), moneyAtStake: r.money_at_stake === null ? null : Number(r.money_at_stake),
      does: !payload ? "nothing" : opensPage(payload) ? "open" : "apply", href: payload ? actionHref(payload, r.campaign_id) : null, movesMoney: payload ? movesMoney(payload) : false, payload,
      status: (action?.status as ActionCard["status"] | undefined) ?? "proposed", error: action?.status === "failed" ? action.error : null,
      platform: r.platform as Platform | null, campaignId: r.campaign_id, campaignName: r.campaign_id ? (names.get(r.campaign_id) ?? null) : null, groupId: r.group_id, adId: r.ad_id, createdAt: r.created_at,
    }];
  });
  // Something broken comes before any saving
  cards.sort((a, b) => Number(b.severity === "urgent") - Number(a.severity === "urgent"));
  return { actions: cards.slice(0, CARDS), more: cards.slice(CARDS) };
}
const readEvidence = (v: unknown): { label: string; value: string }[] => (Array.isArray(v) ? v.filter((e): e is { label: string; value: string } => typeof e?.label === "string" && typeof e?.value === "string") : []);

/** What was changed lately and by whom, each with its way back. The one a notice points at is always included. */
export async function changesView(db: Db, s: Scope, names: Map<string, string>, highlight: string | null): Promise<Change[]> {
  const fields = "id, label, reason, applied_by, status, applied_at, undone_at, undo, payload, campaign_id";
  const base = () => db.from("suggested_actions").select(fields).eq("workspace_id", s.workspaceId).in("status", ["applied", "undone"]);
  const campaigns = [...names.keys()];
  const [recent, marked] = await Promise.all([
    (s.campaigns ? base().in("campaign_id", s.campaigns.length ? s.campaigns : campaigns.slice(0, 1)) : base()).order("applied_at", { ascending: false }).limit(CHANGES).then(must), highlight ? base().eq("id", highlight).then(must) : Promise.resolve([]),
  ]);
  const rows = [...marked.filter((m) => !recent.some((r) => r.id === m.id)), ...recent].map((r) => ({ r, payload: ActionPayload.safeParse(r.payload).data ?? null }));
  const adOf = (p: ActionPayload | null) => (p && "adId" in p ? p.adId : null), adIds = [...new Set(rows.flatMap((x) => adOf(x.payload) ?? []))];
  const ads = new Map(adIds.length ? must(await db.from("ads").select("id, name").eq("workspace_id", s.workspaceId).in("id", adIds)).map((a) => [a.id, a.name]) : []);
  return rows.map(({ r, payload }) => {
    return {
      actionId: r.id, label: r.label, type: payload?.type ?? null, about: ads.get(adOf(payload) ?? "") ?? null, reason: r.reason, by: r.applied_by === "autopilot" ? "autopilot" : "user", status: r.status as Change["status"], appliedAt: r.applied_at, undoneAt: r.undone_at, canUndo: r.status === "applied" && readUndo(r.undo) !== null,
      href: payload ? actionHref(payload, r.campaign_id) : r.campaign_id ? routes.campaignResults(r.campaign_id) : null, campaignId: r.campaign_id, campaignName: r.campaign_id ? (names.get(r.campaign_id) ?? null) : null, highlighted: r.id === highlight,
    };
  });
}
