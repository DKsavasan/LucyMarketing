"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import type { Row } from "@marketone/core/db";
import { useRealtimeRows } from "@/lib/realtime.ts";
import { browserDb } from "@/lib/supabase-browser.ts";

const PULLS: Row<"metric_pulls">[] = [], INSIGHTS: Row<"insights">[] = [], MOVES: Row<"suggested_actions">[] = [], CAMPAIGNS: Row<"campaigns">[] = [];
const SETTLE_MS = 900;

/** One suggestion or change, and where it stood when the page was drawn. */
export interface Drawn { id: string; status: string }
/** A change can finish between drawing the page and the first look at the live rows. Nothing moves after that, so the two have to be compared. */
export const isBehind = (drawn: Drawn[], rows: Drawn[]): boolean => { const now = new Map(rows.map((r) => [r.id, r.status])); return drawn.some((d) => now.has(d.id) && now.get(d.id) !== d.status); };

/** What the page says about a campaign: whether it runs and, for the one that is open, what it may spend in all in its own money. */
export interface DrawnCampaign { id: string; status: string; total?: number }
type CampaignNow = Pick<Row<"campaigns">, "id" | "status" | "total_budget">;
/** A new budget reaches the platforms first and is written down last, so a page opened in between was drawn with the old one. */
export const campaignMoved = (drawn: DrawnCampaign[], rows: CampaignNow[]): boolean => {
  const now = new Map(rows.map((r) => [r.id, r]));
  return drawn.some((d) => { const r = now.get(d.id); return !!r && (r.status !== d.status || (d.total !== undefined && Math.abs(Number(r.total_budget) - d.total) >= 0.005)); });
};
/** Whole campaigns carry their plan along, and only this much is compared. */
const readCampaigns = async (workspaceId: string): Promise<Row<"campaigns">[]> => {
  const { data, error } = await browserDb().from("campaigns").select("id, status, total_budget, updated_at").eq("workspace_id", workspaceId).not("launched_at", "is", null).order("updated_at", { ascending: false }).limit(50);
  if (error) throw error;
  return data as Row<"campaigns">[];
};

/** Loads the numbers again when a platform sent new ones, when a suggestion or a change moved on, or when a campaign got another budget, was paused or ended. */
export function Live({ workspaceId, drawn, campaigns }: { workspaceId: string; drawn: Drawn[]; campaigns: DrawnCampaign[] }) {
  const router = useRouter();
  const filter = { column: "workspace_id" as const, value: workspaceId };
  const pulls = useRealtimeRows({ table: "metric_pulls", filter, initial: PULLS, order: { column: "started_at", ascending: false }, limit: 30, pollMs: 8000 });
  const insights = useRealtimeRows({ table: "insights", filter, initial: INSIGHTS, order: { column: "updated_at", ascending: false }, limit: 30, pollMs: 8000 });
  const moves = useRealtimeRows({ table: "suggested_actions", filter, initial: MOVES, order: { column: "created_at", ascending: false }, limit: 60, pollMs: 4000 });
  const running = useRealtimeRows({ table: "campaigns", filter, initial: CAMPAIGNS, order: { column: "updated_at", ascending: false }, limit: 50, pollMs: 4000, refetch: () => readCampaigns(workspaceId) });

  // shown_at is written once the totals are rebuilt; "done" comes a moment too early
  const shown = pulls.rows.map((r) => (r as { shown_at?: string | null }).shown_at ?? "").sort().at(-1) ?? "";
  const key = [shown, insights.rows.map((r) => `${r.id}${r.status}`).sort().join(), moves.rows.map((r) => `${r.id}${r.status}`).sort().join(), running.rows.filter((r) => campaigns.some((c) => c.id === r.id)).map((r) => `${r.id}${r.status}${Number(r.total_budget)}`).sort().join()].join("|");
  const ready = pulls.rows !== PULLS && insights.rows !== INSIGHTS && moves.rows !== MOVES && running.rows !== CAMPAIGNS;
  const last = useRef<string | null>(null), tried = useRef<string | null>(null);
  const behind = ready && (isBehind(drawn, moves.rows) || campaignMoved(campaigns, running.rows)) ? `${key}|${[...drawn, ...campaigns].map((d) => `${d.id}${d.status}${"total" in d ? d.total : ""}`).join()}` : null;
  useEffect(() => {
    if (!ready) return;
    last.current ??= key;
    // The same difference is only asked about once, so a slow live row cannot keep the page loading
    if (last.current === key && (behind === null || tried.current === behind)) return;
    const t = setTimeout(() => { last.current = key; tried.current = behind; router.refresh(); }, SETTLE_MS);
    return () => clearTimeout(t);
  }, [ready, key, behind, router]);
  return null;
}
