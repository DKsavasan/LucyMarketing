"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { ArchiveIcon } from "@phosphor-icons/react/dist/ssr/Archive";
import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/ssr/ArrowCounterClockwise";
import { BookmarkSimpleIcon } from "@phosphor-icons/react/dist/ssr/BookmarkSimple";
import { ChatTextIcon } from "@phosphor-icons/react/dist/ssr/ChatText";
import { CopyIcon } from "@phosphor-icons/react/dist/ssr/Copy";
import { TrashIcon } from "@phosphor-icons/react/dist/ssr/Trash";
import type { CampaignStatus } from "@marketone/core";
import { Button, Checkbox, Dialog, Menu, toast, type MenuEntry } from "@marketone/ui";
import { routes } from "@/lib/routes.ts";
import { duplicateCampaign, removeCampaign, restoreCampaign, saveAsTemplate } from "@/server/plan/actions.ts";
import { useRunControls } from "@/components/publish/run-controls.tsx";
import { RewordDialog } from "./reword.tsx";

export interface CampaignRef { id: string; name: string; status: CampaignStatus; isTemplate: boolean; archived?: boolean; hasPlan: boolean; request?: string | null; replan?: boolean; launched: boolean }
const FAILED = "That did not go through. Check your connection and try again.";
const KEEP = [{ key: "audiences", label: "The people", hint: "Who the ads are for" }, { key: "platforms", label: "The platforms" }, { key: "budget", label: "The budget" }, { key: "advanced", label: "Advanced settings" }] as const;
type KeepKey = (typeof KEEP)[number]["key"];

/** Everything else you can do with a campaign: copy it, keep it as a template, say it again, or put it away. */
export function CampaignMenu({ campaign: c, trigger, onGone }: { campaign: CampaignRef; trigger: ReactNode; /** Where to go after it is removed. Stays here when left out. */ onGone?: string }) {
  const router = useRouter();
  // Results sends people here to run the same campaign with a goal that is easier to reach
  const easier = useSearchParams().get("copy") === "goal" && c.hasPlan && !c.isTemplate;
  const [asking, ask] = useState<"copy" | "remove" | "reword" | null>(easier ? "copy" : null);
  const [keep, setKeep] = useState<Record<KeepKey, boolean>>({ audiences: true, platforms: true, budget: true, advanced: true });
  const [busy, start] = useTransition();
  const ended = c.status === "ended", running = c.status === "live" || c.status === "paused", busyNow = c.status === "generating" || c.status === "publishing", word = c.isTemplate ? "template" : "campaign";

  const copy = () => start(async () => {
    const r = await duplicateCampaign({ campaignId: c.id, keep }).catch(() => null);
    if (!r?.ok) { toast.bad(r ? r.error.message : FAILED); return; }
    ask(null); router.push(routes.plan(r.data.campaignId));
  });
  const template = () => start(async () => {
    const r = await saveAsTemplate({ campaignId: c.id }).catch(() => null);
    if (!r?.ok) { toast.bad(r ? r.error.message : FAILED); return; }
    toast.good("Saved as a template", { action: { label: "See templates", onClick: () => router.push(`${routes.campaigns}?view=templates`) } }); router.refresh();
  });
  const remove = () => start(async () => {
    const r = await removeCampaign({ campaignId: c.id }).catch(() => null);
    if (!r?.ok) { toast.bad(r ? r.error.message : FAILED); return; }
    ask(null);
    if (r.data.removed === "archived") toast.show(`Archived ${c.name}`, { action: { label: "Undo", onClick: () => restore(true) } }); else toast.show(`Deleted ${c.name}`);
    if (onGone) router.push(onGone); else router.refresh();
  });
  const restore = (undo = false) => start(async () => {
    const r = await restoreCampaign({ campaignId: c.id }).catch(() => null);
    if (!r?.ok) { toast.bad(r ? r.error.message : FAILED); return; }
    if (!undo) toast.good(`${c.name} is back in your list`);
    router.refresh();
  });

  const run = useRunControls(c.isTemplate ? { ...c, status: "" } : c);
  const items: MenuEntry[] = [
    ...(run.items.length ? [...run.items, { type: "separator" as const }] : []),
    ...(c.replan && c.request ? [{ label: "Say it another way", icon: <ChatTextIcon />, onSelect: () => ask("reword") }] : []),
    ...(c.hasPlan && !c.isTemplate ? [{ label: "Duplicate", icon: <CopyIcon />, onSelect: () => ask("copy") }, { label: "Save as template", icon: <BookmarkSimpleIcon />, onSelect: template }] : []),
    ...(c.archived ? [{ label: "Put it back", icon: <ArrowCounterClockwiseIcon />, onSelect: () => restore() }] : []),
    ...(c.archived ? [] : [{ type: "separator" as const }, ended || (c.launched && !running)
      ? { label: "Archive", icon: <ArchiveIcon />, hint: "Its results still count", onSelect: remove }
      : { label: `Delete ${word}`, icon: <TrashIcon />, danger: !(running || busyNow), disabled: running || busyNow, hint: running ? "End it first" : busyNow ? "Wait until this step is done" : undefined, onSelect: () => ask("remove") }]),
  ];
  return (
    <>
      {run.dialogs}
      <Menu trigger={trigger} items={items[0] && "type" in items[0] && items[0].type === "separator" ? items.slice(1) : items} />
      <Dialog open={asking === "copy"} onOpenChange={(o) => !o && ask(null)} size="sm" title={easier ? "Copy it with an easier goal" : "Duplicate this campaign"} description={easier ? "In the copy, press the goal in the first sentence and choose another one, such as visits. This campaign carries on until you stop it." : "Choose what to bring along. Anything you leave out is planned again."}
        footer={<><Button onClick={() => ask(null)}>Cancel</Button><Button variant="primary" loading={busy} onClick={copy}>{easier ? "Make the copy" : "Duplicate"}</Button></>}>
        <div className="flex flex-col gap-3.5 py-1">{KEEP.map((k) => <Checkbox key={k.key} checked={keep[k.key]} onChange={(on) => setKeep({ ...keep, [k.key]: on })} label={k.label} />)}</div>
      </Dialog>
      <Dialog open={asking === "remove"} onOpenChange={(o) => !o && ask(null)} size="sm" title={`Delete this ${word}?`} description={c.isTemplate ? "Campaigns you made from it stay." : "The plan and any ads made for it are deleted. This cannot be undone."}
        footer={<><Button onClick={() => ask(null)}>Keep it</Button><Button variant="danger" loading={busy} onClick={remove}>Delete {word}</Button></>} />
      {c.request && <RewordDialog campaignId={c.id} request={c.request} replaces open={asking === "reword"} onOpenChange={(o) => ask(o ? "reword" : null)} />}
    </>
  );
}
