"use client";
import { Button } from "@marketone/ui";
import type { RowChange } from "@/server/admin/edit.ts";
import { restoreAdminRow } from "@/server/admin/actions.ts";
import { at, label } from "./words.ts";
import { useSave } from "./use-admin.ts";

export const ADMIN_LABELS: Record<string, string> = { platform_rules: "Platform limits", model_registry: "Models", frameworks: "Copy frameworks", playbooks: "Playbooks", banned_phrases: "Banned phrases", benchmarks: "Benchmarks", insight_rules: "Insight rules", metric_map: "Metric names", learning_rules: "Learning rules", spending_limits: "Spending limits", service_prices: "Service prices" };

/** Earlier versions of one row or of a whole table. Each can be put back. */
export function History({ changes, nameOf, onRestored }: { changes: RowChange[]; nameOf?: (c: RowChange) => string; onRestored?: () => void }) {
  const { busy, save } = useSave();
  if (!changes.length) return <p className="text-ink-2">No edits yet.</p>;
  return (
    <ul className="border-b border-line">
      {changes.map((c) => (
        <li key={c.id} className="flex items-center justify-between gap-5 border-t border-line py-2.5">
          <div className="min-w-0"><p className="truncate">{nameOf ? `${nameOf(c)}: ` : ""}{c.fields.length ? c.fields.map((f) => label(f).toLowerCase()).join(", ") : c.kind}</p><p className="type-note truncate text-ink-2">{at(c.at)} by {c.by}</p></div>
          {c.canRestore && <Button size="sm" disabled={busy} onClick={() => void save(() => restoreAdminRow({ changeId: c.id }), { done: "Put back as it was" }).then((r) => r.ok && onRestored?.())}>Go back to before this</Button>}
        </li>
      ))}
    </ul>
  );
}
