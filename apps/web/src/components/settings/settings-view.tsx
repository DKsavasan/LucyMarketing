"use client";
import { useEffect, useState } from "react";
import { cn } from "@marketone/ui";
import type { SettingsScreen } from "@/server/settings/loaders.ts";
import { AudienceSource } from "./audience-source.tsx";
import { Autopilot } from "./autopilot.tsx";
import { People } from "./people.tsx";
import { Spending } from "./spending.tsx";
import { WordsToAvoid } from "./words-to-avoid.tsx";
import { DangerZone, Messages, Workspace } from "./workspace.tsx";

const PARTS = [["autopilot", "Autopilot"], ["spending", "Spending"], ["words", "Words to avoid"], ["people", "People"], ["audience", "Test audience"], ["messages", "Messages"], ["workspace", "Workspace"], ["delete", "Delete"]] as const;

export function SettingsView({ view }: { view: SettingsScreen }) {
  const { can } = view, parts = PARTS.filter(([id]) => id !== "delete" || can.delete), here = useHere(parts.map(([id]) => id));
  return (
    <div>
      <h1 className="type-title">Settings</h1>
      {!can.manage && <p className="mt-2 text-ink-2">An owner or admin of {view.workspace.name} can change most of these.</p>}
      <div className="mt-8 grid gap-x-16 lg:mt-12 lg:grid-cols-[152px_minmax(0,720px)]">
        <nav aria-label="Parts of settings" className="max-lg:hidden">
          <ul className="sticky top-10 flex flex-col gap-0.5">
            {parts.map(([id, label]) => <li key={id}><a href={`#${id}`} aria-current={here === id ? "true" : undefined} className={cn("block rounded-chip py-1.5 transition-colors duration-140 hover:text-ink", here === id ? "font-[620] text-ink" : "text-ink-2")}>{label}</a></li>)}
          </ul>
        </nav>
        <div className="flex min-w-0 flex-col gap-12 pb-16">
          <Autopilot settings={view.autopilot} currency={view.workspace.currency} canEdit={can.manage} />
          <div className="flex flex-col gap-12 border-t border-line pt-7">
            <Spending caps={view.caps} canEdit={can.manage} />
            <WordsToAvoid banned={view.banned} canEdit={can.edit} />
            <People view={view} />
            <AudienceSource judge={view.judge} canManage={can.manage} canEdit={can.edit} />
            <Messages preferences={view.preferences} emailReady={view.emailReady} canEdit={can.manage} />
            <Workspace view={view} />
            {can.delete && <DangerZone name={view.workspace.name} />}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Which part is being read, for the list on the left. */
function useHere(ids: string[]): string {
  const [here, setHere] = useState(ids[0]!), key = ids.join();
  useEffect(() => {
    const find = () => {
      const end = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      setHere(end ? ids.at(-1)! : (ids.filter((id) => (document.getElementById(id)?.getBoundingClientRect().top ?? Infinity) < 180).at(-1) ?? ids[0]!));
    };
    find();
    addEventListener("scroll", find, { passive: true });
    return () => removeEventListener("scroll", find);
  }, [key]);
  return here;
}
