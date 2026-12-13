"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { DotsThreeIcon } from "@phosphor-icons/react/dist/ssr/DotsThree";
import { ImagesIcon } from "@phosphor-icons/react/dist/ssr/Images";
import { ListChecksIcon } from "@phosphor-icons/react/dist/ssr/ListChecks";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/ssr/PencilSimple";
import { Button, IconButton, Menu, StatusShape } from "@marketone/ui";
import { useAdSwitch, useRunControls } from "@/components/publish/run-controls.tsx";
import { routes } from "@/lib/routes.ts";
import type { RunningCampaign } from "@/server/publish/running.ts";
import type { ResultsView } from "@/server/results/types.ts";
import { Ask } from "./ask.tsx";
import { Controls } from "./controls.tsx";
import { Live } from "./live.tsx";
import { Fresh, PendingLine, ResultsNav } from "./nav.tsx";

interface FrameProps { view: ResultsView; workspaceId: string; /** The campaign on screen, while it can still spend money. */ running: RunningCampaign | null; canEdit: boolean; children: ReactNode }

/** Everything that stays in place while the numbers inside it change. */
export function ResultsFrame({ view, workspaceId, running, canEdit, children }: FrameProps) {
  const [asking, setAsking] = useState(false);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: view.timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(view.now));
  const drawn = [...[...view.actions, ...view.moreActions].flatMap((a) => (a.actionId ? [{ id: a.actionId, status: a.status }] : [])), ...view.changes.map((c) => ({ id: c.actionId, status: c.status }))];
  const campaigns = view.filters.campaigns.filter((c) => !c.isExample).map((c) => ({ id: c.id, status: c.status, ...(running?.id === c.id ? { total: running.total } : {}) }));
  return (
    <ResultsNav>
      <PendingLine />
      <Live workspaceId={workspaceId} drawn={drawn} campaigns={campaigns} />
      <Controls view={view} today={today} onAsk={() => setAsking(true)} menu={view.state.campaign && <CampaignActions key={view.state.campaign} campaignId={view.state.campaign} running={canEdit ? running : null} ad={view.ad} />} />
      {running?.status === "paused" && <Paused running={running} canEdit={canEdit} />}
      <Fresh className="mt-8 md:mt-11"><div key={[view.state.campaign, view.state.group, view.state.ad].join()}>{children}</div></Fresh>
      <Ask view={view} open={asking} onOpenChange={setAsking} />
    </ResultsNav>
  );
}

/** What a person can do to the campaign they are looking at: the money, pause, end, and the way to its ads and plan. */
function CampaignActions({ campaignId, running, ad }: { campaignId: string; running: RunningCampaign | null; ad: ResultsView["ad"] }) {
  const router = useRouter(), params = useSearchParams(), wanted = params.get("edit") === "budget";
  const { items, dialogs, editBudget } = useRunControls(running ?? { id: campaignId, name: "", status: "" }, running), one = useAdSwitch(running?.status === "live" && ad ? ad.card.id : null, ad?.statuses ?? []);
  // A suggestion about the budget leads here. The address is cleaned, so going back does not open it again
  useEffect(() => {
    if (!wanted) return;
    if (running) editBudget();
    const rest = new URLSearchParams(params); rest.delete("edit");
    window.history.replaceState(null, "", `${window.location.pathname}?${rest}`);
  });
  const all = { label: "See all its ads", icon: <ImagesIcon />, onSelect: () => router.push(routes.campaignAds(campaignId)) };
  const go = ad ? [{ label: "Change this ad", icon: <PencilSimpleIcon />, onSelect: () => router.push(routes.ad(campaignId, ad.card.id)) }, all] : [all, { label: "See the plan", icon: <ListChecksIcon />, onSelect: () => router.push(routes.plan(campaignId)) }];
  return (
    <>
      <Menu trigger={<IconButton label="More for this campaign"><DotsThreeIcon weight="bold" /></IconButton>} items={[...one.items, ...items, ...(one.items.length + items.length ? [{ type: "separator" as const }] : []), ...go]} />
      {dialogs}
    </>
  );
}

function Paused({ running, canEdit }: { running: RunningCampaign; canEdit: boolean }) {
  const { resume, busy } = useRunControls(running);
  return (
    <div role="status" className="mt-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-panel bg-sunken px-5 py-4">
      <p className="flex min-w-0 flex-1 basis-60 gap-2.5"><StatusShape status="paused" className="mt-[5px] shrink-0" /><span>This campaign is paused. Nothing is being spent.</span></p>
      {canEdit && <Button size="sm" loading={busy} onClick={resume}>Start its ads again</Button>}
    </div>
  );
}
