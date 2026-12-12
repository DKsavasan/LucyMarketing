"use client";
import { useEffect, useState } from "react";
import { cn, Switch } from "@marketone/ui";
import { saveAutopilot } from "@/server/settings/actions.ts";
import type { SettingsScreen } from "@/server/settings/loaders.ts";
import { InlineMoney } from "./inline-money.tsx";
import { useSave } from "./use-save.ts";

type Settings = SettingsScreen["autopilot"];
/** The limits as the sentence a person would say. Every part that can change is changed in place. */
export function Autopilot({ settings, currency, canEdit }: { settings: Settings; currency: string; canEdit: boolean }) {
  const { save } = useSave(), [now, setNow] = useState(settings);
  useEffect(() => setNow(settings), [settings]);
  const set = async (change: Partial<Settings>, done: string) => {
    const before = now, next = { ...now, ...change };
    setNow(next);
    if (!(await save(() => saveAutopilot(next), { done })).ok) setNow(before);
  };
  const may = (key: "canMoveBudget" | "canPauseAds", words: string) => {
    const only = now.enabled && now[key] && !now[key === "canMoveBudget" ? "canPauseAds" : "canMoveBudget"];
    return (
      <button
        type="button" aria-pressed={now[key]} disabled={!canEdit || only} title={only ? "Autopilot needs at least one thing it may do" : now[key] ? "Click to stop allowing this" : "Click to allow this"}
        onClick={() => void set({ [key]: !now[key] }, now[key] ? `Lucy may not ${words} by itself` : `Lucy may ${words} by itself`)}
        className={cn("inline rounded-[5px] text-left underline decoration-accent-line decoration-[0.07em] underline-offset-[0.16em] transition-colors duration-140 enabled:hover:bg-accent-soft enabled:hover:decoration-accent-ink disabled:cursor-default", !now[key] && "text-ink-3 line-through decoration-ink-3")}
      >{words}</button>
    );
  };
  return (
    <section id="autopilot" aria-label="Autopilot" className="scroll-mt-20 lg:scroll-mt-10">
      <div className="mb-5"><Switch checked={now.enabled} disabled={!canEdit} onChange={(enabled) => void set({ enabled }, enabled ? "Autopilot is on" : "Autopilot is off")} label={now.enabled ? "Autopilot is on" : "Autopilot is off"} className="font-[600]" /></div>
      <p className={cn("type-title max-w-[30ch] leading-[1.22] transition-colors duration-220", !now.enabled && "text-ink-2")}>
        Lucy may {may("canMoveBudget", "move budget")} and {may("canPauseAds", "pause weak ads")} without asking, but never moves more than{" "}
        <InlineMoney value={now.maxDailyMovePerPlatform} currency={currency} disabled={!canEdit} label="The most Autopilot may move in a day, per platform" onSave={(n) => void set({ maxDailyMovePerPlatform: n }, "Limit saved")} /> a day per platform.
      </p>
      <p className="mt-4 max-w-[60ch] text-ink-2">{now.enabled ? "Every change shows up in Results, where you can undo it." : "While it is off, Lucy only suggests changes and you decide."} Your total budget never goes up, and nothing new is published.</p>
    </section>
  );
}
