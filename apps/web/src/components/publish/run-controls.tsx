"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { PauseIcon } from "@phosphor-icons/react/dist/ssr/Pause";
import { PlayIcon } from "@phosphor-icons/react/dist/ssr/Play";
import { StopIcon } from "@phosphor-icons/react/dist/ssr/Stop";
import { WalletIcon } from "@phosphor-icons/react/dist/ssr/Wallet";
import { Button, Dialog, Field, money, MoneyInput, toast, useDates, type MenuEntry } from "@marketone/ui";
import { changeTotal, finishCampaign, pauseAd, pauseCampaign } from "@/server/publish/actions.ts";
import type { RunningCampaign } from "@/server/publish/running.ts";
import { OFFLINE as FAILED } from "./words.ts";

type Answer = { ok: true; data: unknown } | { ok: false; error: { message: string } } | null;

/** Pause, start again, end, and spend more or less: for a campaign that runs, the same everywhere it is listed. */
export function useRunControls(c: { id: string; name: string; status: string }, budget?: RunningCampaign | null) {
  const router = useRouter(), [busy, start] = useTransition(), [asking, ask] = useState<"end" | "budget" | null>(null);
  const runs = c.status === "live" || c.status === "paused";
  const did = (r: Answer): boolean => { if (!r?.ok) { toast.bad(r ? r.error.message : FAILED); return false; } router.refresh(); return true; };

  const pause = (paused: boolean, quiet = false) => start(async () => {
    if (!did(await pauseCampaign({ campaignId: c.id, paused }).catch(() => null)) || quiet) return;
    toast.good(paused ? "All its ads are paused" : "Its ads are running again", { description: paused ? "Nothing more is spent until you start them again." : undefined, action: { label: "Undo", onClick: () => pause(!paused, true) } });
  });
  const end = () => start(async () => { if (did(await finishCampaign({ campaignId: c.id }).catch(() => null))) { ask(null); toast.good(`${c.name} has ended`, { description: "Its results stay here." }); } });

  const items: MenuEntry[] = !runs ? [] : [
    ...(budget ? [{ label: "Change the budget", icon: <WalletIcon />, onSelect: () => ask("budget") }] : []),
    c.status === "live" ? { label: "Pause all its ads", icon: <PauseIcon />, disabled: busy, onSelect: () => pause(true) } : { label: "Start its ads again", icon: <PlayIcon />, disabled: busy, onSelect: () => pause(false) },
    { label: "End this campaign", icon: <StopIcon />, onSelect: () => ask("end") },
  ];
  const dialogs: ReactNode = runs && (
    <>
      <Dialog open={asking === "end"} onOpenChange={(o) => !o && ask(null)} size="sm" title="End this campaign?" description="Its ads stop now and cannot be started again. The results stay. If you only want a break, pause it instead."
        footer={<><Button onClick={() => ask(null)}>Keep it</Button><Button variant="danger" loading={busy} onClick={end}>End the campaign</Button></>} />
      {budget && <BudgetDialog key={`${budget.total}:${asking === "budget"}`} budget={budget} open={asking === "budget"} onClose={() => ask(null)} onDone={() => router.refresh()} />}
    </>
  );
  return { items, dialogs, busy, resume: () => pause(false), editBudget: () => ask("budget") };
}

/** One number, because that is how people think about it: what may this cost me in all. The rest is worked out next to it. */
function BudgetDialog({ budget: b, open, onClose, onDone }: { budget: RunningCampaign; open: boolean; onClose: () => void; onDone: () => void }) {
  const [total, setTotal] = useState<number | null>(b.total), [busy, start] = useTransition(), [error, setError] = useState<string | null>(null);
  const dates = useDates(), tooLow = total !== null && total <= b.spent, perDay = total === null || tooLow ? null : (total - b.spent) / b.daysLeft, same = total === b.total && perDay !== null && Math.abs(perDay - b.perDay) < 0.02 * b.perDay;
  const save = () => start(async () => {
    const r = await changeTotal({ campaignId: b.id, total: total ?? 0 }).catch(() => null);
    if (!r?.ok) { setError(r ? r.error.message : FAILED); return; }
    onClose(); onDone();
    toast.good(`The budget is now ${money(r.data.total, b.currency)}`, { description: `About ${money(r.data.perDay, b.currency)} a day until ${dates.day(b.endsOn)}.` });
  });
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} size="sm" title="Change the budget" description={`${money(b.spent, b.currency)} of ${money(b.total, b.currency)} is spent. The campaign runs until ${dates.day(b.endsOn)}.`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={total === null || tooLow || same} onClick={save}>Change the budget</Button></>}>
      <Field label="In all" error={error ?? (tooLow ? `${money(b.spent, b.currency)} is spent already. Enter more than that, or end the campaign.` : undefined)} hint={perDay === null ? undefined : same ? `About ${money(perDay, b.currency)} a day, as it is now.` : `About ${money(perDay, b.currency)} a day from now on, instead of ${money(b.perDay, b.currency)}.`}>
        <MoneyInput value={total} onChange={(v) => { setTotal(v); setError(null); }} currency={b.currency} min={0} />
      </Field>
    </Dialog>
  );
}

/** One ad on or off, while the rest of the campaign goes on. */
export function useAdSwitch(adId: string | null, statuses: readonly { status: string }[]) {
  const router = useRouter(), [busy, start] = useTransition();
  const on = statuses.some((s) => s.status === "live" || s.status === "learning" || s.status === "in_review"), off = !on && statuses.some((s) => s.status === "paused");
  const turn = (paused: boolean, quiet = false) => start(async () => {
    if (!adId) return;
    const r = await pauseAd({ adId, platforms: null, paused }).catch(() => null);
    if (!r?.ok) { toast.bad(r ? r.error.message : FAILED); return; }
    router.refresh();
    if (!quiet) toast.good(paused ? "This ad is paused" : "This ad is running again", { description: paused ? "The rest of the campaign goes on." : undefined, action: { label: "Undo", onClick: () => turn(!paused, true) } });
  });
  const items: MenuEntry[] = !adId || (!on && !off) ? [] : [on ? { label: "Pause this ad", icon: <PauseIcon />, disabled: busy, onSelect: () => turn(true) } : { label: "Start this ad again", icon: <PlayIcon />, disabled: busy, onSelect: () => turn(false) }];
  return { items };
}
