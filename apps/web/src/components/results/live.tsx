"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import type { Row } from "@marketone/core/db";
import { useRealtimeRows } from "@/lib/realtime.ts";

const PULLS: Row<"metric_pulls">[] = [], INSIGHTS: Row<"insights">[] = [], MOVES: Row<"suggested_actions">[] = [];
const SETTLE_MS = 900;

/** Loads the numbers again when a platform sent new ones, or when a suggestion or a change moved on. */
export function Live({ workspaceId }: { workspaceId: string }) {
  const router = useRouter();
  const filter = { column: "workspace_id" as const, value: workspaceId };
  const pulls = useRealtimeRows({ table: "metric_pulls", filter, initial: PULLS, order: { column: "started_at", ascending: false }, limit: 30, pollMs: 8000 });
  const insights = useRealtimeRows({ table: "insights", filter, initial: INSIGHTS, order: { column: "updated_at", ascending: false }, limit: 30, pollMs: 8000 });
  const moves = useRealtimeRows({ table: "suggested_actions", filter, initial: MOVES, order: { column: "created_at", ascending: false }, limit: 60, pollMs: 4000 });

  // shown_at is written once the totals are rebuilt; "done" comes a moment too early
  const shown = pulls.rows.map((r) => (r as { shown_at?: string | null }).shown_at ?? "").sort().at(-1) ?? "";
  const key = [shown, insights.rows.map((r) => `${r.id}${r.status}`).sort().join(), moves.rows.map((r) => `${r.id}${r.status}`).sort().join()].join("|");
  const ready = pulls.rows !== PULLS && insights.rows !== INSIGHTS && moves.rows !== MOVES;
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (!ready) return;
    if (last.current === null) { last.current = key; return; }
    if (last.current === key) return;
    const t = setTimeout(() => { last.current = key; router.refresh(); }, SETTLE_MS);
    return () => clearTimeout(t);
  }, [ready, key, router]);
  return null;
}
