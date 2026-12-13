"use client";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState, useTransition } from "react";
import { toast } from "@marketone/ui";
import { toggleLesson } from "@/server/learning/actions.ts";
import type { LearningScreen, LessonCard } from "@/server/learning/loaders.ts";

const mean = (l: LessonCard, side: "with" | "without") => { const own = l.proof.filter((p) => p.side === side); return own.length ? own.reduce((s, p) => s + p.index, 0) / own.length : 1; };
/** What their own ads taught before the examples, seen often before seen once, then the biggest difference. Nothing here changes when a switch does, so nothing jumps. */
const weight = (l: LessonCard) => (l.campaign?.isExample ? -10 : 0) + (l.confidence === "clear" ? 4 : 0) + (l.better ? 1 : 0) + (l.mayChange || l.stopped ? 0 : 0.5) + Math.min(1, Math.abs(Math.log(Math.max(0.05, mean(l, "with")) / Math.max(0.05, mean(l, "without")))));

/** Lessons in a steady order, with every switch shown at once and put back when it could not be saved. */
export function useLessons(view: LearningScreen) {
  const router = useRouter(), [, start] = useTransition();
  const [changed, setChanged] = useState<Record<string, boolean>>({});
  const all = useMemo(() => [...view.lessons, ...view.switchedOff].sort((a, b) => weight(b) - weight(a) || a.id.localeCompare(b.id)), [view.lessons, view.switchedOff]);
  const isOn = useCallback((l: LessonCard) => changed[l.id] ?? l.enabled, [changed]);
  const set = async (l: LessonCard, enabled: boolean) => {
    setChanged((c) => ({ ...c, [l.id]: enabled }));
    let failed: string | null = null;
    try { const r = await toggleLesson({ lessonId: l.id, enabled }); if (!r.ok) failed = r.error.message; } catch { failed = "That did not go through. Check your connection and try again."; }
    if (failed) { setChanged((c) => ({ ...c, [l.id]: !enabled })); toast.bad(failed, { id: "lesson" }); return; }
    toast.show(enabled ? "Lucy will use this again" : "Lucy will not use this any more", { id: "lesson", action: { label: "Undo", onClick: () => void set(l, !enabled) } });
    start(() => router.refresh());
  };
  return { all, isOn, set };
}
