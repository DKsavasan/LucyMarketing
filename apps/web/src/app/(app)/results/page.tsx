import type { Metadata } from "next";
import { AutopilotSettings } from "@marketone/core";
import { parseResults } from "@/lib/results-params.ts";
import { EmptyResults, NoNumbers } from "@/components/results/empty.tsx";
import { ResultsFrame } from "@/components/results/frame.tsx";
import { ResultsBody } from "@/components/results/screen.tsx";
import { logoOf } from "@/components/results/logo.ts";
import { requireWorkspace } from "@/server/access.ts";
import { getResults } from "@/server/results/load.ts";

export const metadata: Metadata = { title: "Results" };

export default async function ResultsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [params, { workspace, role, brand }] = await Promise.all([searchParams, requireWorkspace()]);
  const asked = parseResults(params);
  // The ads themselves are what people recognise, so they come first at every level that has them. The board stays whole while the table below is searched or lists platforms
  const [view, board] = await Promise.all([
    getResults({ ...params, table: asked.table ?? "ads" }),
    !asked.ad && (asked.table === "platforms" || asked.q) ? getResults({ ...params, table: asked.table === "platforms" ? "ads" : (asked.table ?? "ads"), sort: undefined, q: undefined }) : null,
  ]);
  if (view.empty === "not_found" || view.empty === "no_campaigns") return <EmptyResults kind={view.empty} />;
  return (
    <ResultsFrame view={view} workspaceId={workspace.id}>
      {view.empty === "no_numbers"
        ? <NoNumbers view={view} />
        : <ResultsBody view={view} board={board?.table ?? null} autopilot={AutopilotSettings.parse(workspace.autopilot)} role={role} brandName={brand?.name ?? ""} logo={view.ad ? await logoOf(brand) : null} />}
    </ResultsFrame>
  );
}
