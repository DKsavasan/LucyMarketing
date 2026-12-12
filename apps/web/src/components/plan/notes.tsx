"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import type { PlanWarning } from "@marketone/core";
import { cn, money, ToneShape, type Tone } from "@marketone/ui";
import { routes } from "@/lib/routes.ts";
import { enoughFor } from "./enough.ts";
import type { PlanEditor } from "./use-plan.ts";

type Place = "top" | "sentence" | "people" | "money";
/** Where each note belongs, so it is read next to the thing it is about. Anything new lands at the top, where it cannot be missed. */
const PLACE: Record<string, Place> = {
  suggested_budget: "sentence", assumption: "sentence", dates_changed: "sentence", above_monthly: "sentence", no_landing_page: "sentence", special_category: "sentence",
  group_dropped: "people", test_group_dropped: "people", test_group_partial: "people",
  below_minimum: "money", platform_dropped: "money", minimum_takes_share: "money", slow_learning: "money", not_connected: "money", needs_pixel: "money", needs_app: "money", minimum_unchecked: "money", format_fit: "money", no_connections: "money", category_country: "money", category_approval: "money",
};
const CALM = new Set(["suggested_budget", "assumption", "dates_changed", "test_group_partial", "minimum_takes_share", "slow_learning", "special_category", "no_connections"]);
/** A bigger budget solves these. */
const NEEDS_MORE = new Set(["below_minimum", "platform_dropped", "group_dropped", "test_group_dropped"]);
const CONNECT = new Set(["not_connected", "needs_pixel", "needs_app", "no_connections"]);

export const notesFor = (warnings: readonly PlanWarning[], place: Place) => warnings.filter((w) => (PLACE[w.code] ?? "top") === place);

/** Plain notes beside what they are about. One fix per note at most, and only the first few until someone asks for the rest. */
export function Notes({ editor, place, limit = 2, className }: { editor: PlanEditor; place: Place; limit?: number; className?: string }) {
  const [all, setAll] = useState(false);
  const { view, inputs } = editor, { plan } = view, found = notesFor(plan.warnings, place);
  // What needs a decision first
  const notes = [...found.filter((n) => !CALM.has(n.code)), ...found.filter((n) => CALM.has(n.code))];
  const asked = [...view.byPlatform.map((b) => b.platform), ...view.leftOut.filter((l) => l.waiting).map((l) => l.platform)], short = notes.some((n) => NEEDS_MORE.has(n.code));
  const raise = useMemo(() => (short ? enoughFor(view, inputs, asked) : null), [short, view, inputs]);
  if (!notes.length) return null;
  const shown = all ? notes : notes.slice(0, limit);
  // One button is enough, however many notes the same budget would settle
  const raiseAt = raise ? shown.findIndex((n) => NEEDS_MORE.has(n.code)) : -1;
  return (
    <ul className={cn("flex max-w-reading flex-col gap-2", className)}>
      {shown.map((n, i) => (
        <Note key={`${n.code}:${n.message}`} tone={CALM.has(n.code) ? "neutral" : "warn"}>
          {n.message}
          {i === raiseAt && raise && <> <button type="button" onClick={() => void editor.commit({ platforms: asked, totalBudget: raise })} className={link}>Raise it to {money(raise, plan.currency)} to run everything</button></>}
          {CONNECT.has(n.code) && <> <Link href={routes.connections} className={link}>Open Connections</Link></>}
        </Note>
      ))}
      {notes.length > limit && <li className="pl-[22px]"><button type="button" aria-expanded={all} onClick={() => setAll(!all)} className={cn(link, "type-note")}>{all ? "Show fewer" : `${notes.length - limit} more`}</button></li>}
    </ul>
  );
}
const link = "rounded-[4px] font-[580] text-accent-ink underline decoration-accent-line underline-offset-[3px] hover:decoration-accent-ink";

export function Note({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return <li className={cn("type-note flex gap-2.5", tone === "warn" ? "text-ink" : "text-ink-2")}><ToneShape tone={tone} className="mt-[3px]" /><span className="min-w-0">{children}</span></li>;
}

/** Things that change what the whole plan means: shown above everything else. */
export function TopNotes({ editor }: { editor: PlanEditor }) {
  const notes = notesFor(editor.view.plan.warnings, "top");
  if (!notes.length) return null;
  return (
    <ul className="mb-6 flex flex-col gap-2 rounded-panel bg-warn-soft px-4 py-3">
      {notes.map((n) => <li key={n.message} className="flex gap-2.5 text-warn-ink"><ToneShape tone="warn" className="mt-[5px]" /><span className="max-w-reading">{n.message}</span></li>)}
    </ul>
  );
}
