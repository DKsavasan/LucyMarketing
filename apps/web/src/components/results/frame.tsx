"use client";
import { useState, type ReactNode } from "react";
import type { ResultsView } from "@/server/results/types.ts";
import { Ask } from "./ask.tsx";
import { Controls } from "./controls.tsx";
import { Live } from "./live.tsx";
import { Fresh, PendingLine, ResultsNav } from "./nav.tsx";

/** Everything that stays in place while the numbers inside it change. */
export function ResultsFrame({ view, workspaceId, children }: { view: ResultsView; workspaceId: string; children: ReactNode }) {
  const [asking, setAsking] = useState(false);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: view.timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(view.now));
  return (
    <ResultsNav>
      <PendingLine />
      <Live workspaceId={workspaceId} />
      <Controls view={view} today={today} onAsk={() => setAsking(true)} />
      <Fresh className="mt-8 md:mt-11"><div key={[view.state.campaign, view.state.group, view.state.ad].join()}>{children}</div></Fresh>
      <Ask view={view} open={asking} onOpenChange={setAsking} />
    </ResultsNav>
  );
}
