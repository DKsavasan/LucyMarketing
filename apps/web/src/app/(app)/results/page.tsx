import type { Metadata } from "next";
import { AutopilotSettings } from "@marketone/core";
import { parseResults } from "@/lib/results-params.ts";
import { ok, userDb } from "@/server/db.ts";
import { EmptyResults, NoNumbers } from "@/components/results/empty.tsx";
import { ResultsFrame } from "@/components/results/frame.tsx";
import { ResultsBody } from "@/components/results/screen.tsx";
import { logoOf } from "@/components/results/logo.ts";
import { requireWorkspace } from "@/server/access.ts";
import { aheadOffer } from "@/server/demo/ahead.ts";
import { sampleOffer } from "@/server/demo/sample.ts";
import { runningCampaign } from "@/server/publish/running.ts";
import { getResults } from "@/server/results/load.ts";

export const metadata: Metadata = { title: "Results" };

export default async function ResultsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [params, access] = await Promise.all([searchParams, requireWorkspace()]), { workspace, role, brand } = access;
  const asked = parseResults(params);
  // The ads themselves are what people recognise, so they come first at every level that has them. The board stays whole while the table below is searched or lists platforms
  const [view, board] = await Promise.all([
    getResults({ ...params, table: asked.table ?? "ads" }),
    !asked.ad && (asked.table === "platforms" || asked.q) ? getResults({ ...params, table: asked.table === "platforms" ? "ads" : (asked.table ?? "ads"), sort: undefined, q: undefined }) : null,
  ]);
  if (view.empty === "not_found") {
    // Not sent yet is something else than gone
    const waiting = asked.campaign && !asked.ad ? ok(await (await userDb()).from("campaigns").select("id").eq("id", asked.campaign).eq("workspace_id", workspace.id).is("launched_at", null).maybeSingle()) : null;
    return waiting ? <EmptyResults kind="not_run" campaignId={waiting.id} /> : <EmptyResults kind="not_found" />;
  }
  const [running, sample, ahead] = await Promise.all([
    view.state.campaign ? runningCampaign(workspace.id, view.state.campaign) : null, view.empty ? sampleOffer(access) : null, aheadOffer(access, view.state.campaign),
  ]);
  // The campaigns are there a moment before their numbers
  if (view.empty === "no_campaigns" || (view.empty === "no_numbers" && sample?.state === "adding")) return <EmptyResults kind="no_campaigns" sample={sample} />;
  return (
    <ResultsFrame view={view} workspaceId={workspace.id} running={running} canEdit={role !== "viewer"}>
      {view.empty === "no_numbers"
        ? <NoNumbers view={view} ahead={ahead} />
        : <ResultsBody view={view} ahead={ahead} board={board?.table ?? null} autopilot={AutopilotSettings.parse(workspace.autopilot)} role={role} brandName={brand?.name ?? ""} logo={view.ad ? await logoOf(brand) : null} />}
    </ResultsFrame>
  );
}
