"use client";
import type { DemoView } from "@/server/demo/load.ts";
import { Clock } from "./clock.tsx";
import { Readiness } from "./readiness.tsx";
import { Scene } from "./scene.tsx";
import { useDemo, type Note } from "./use-demo.ts";

/** The presenter's page. `today` and `lastDay`, where the current run ends, are dates in the workspace's own time zone. */
export function DemoScreen({ workspaceId, view, today, lastDay, notes }: { workspaceId: string; view: DemoView; today: string; lastDay: string; notes: Note[] }) {
  const demo = useDemo(workspaceId, view, notes);
  return (
    <div className="flex flex-col gap-14 md:gap-20">
      <Clock view={view} today={today} lastDay={lastDay} demo={demo} />
      <div className="grid items-start gap-x-16 gap-y-14 xl:grid-cols-2">
        <Scene view={view} demo={demo} />
        <Readiness workspaceId={workspaceId} />
      </div>
    </div>
  );
}
