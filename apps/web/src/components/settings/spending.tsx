"use client";
import { useState } from "react";
import { Button, Dialog, Field, money, MoneyInput, ProgressLine } from "@marketone/ui";
import { saveCaps } from "@/server/settings/actions.ts";
import type { SettingsScreen } from "@/server/settings/loaders.ts";
import { Group } from "./group.tsx";
import { useSave } from "./use-save.ts";

export function Spending({ caps, canEdit }: { caps: SettingsScreen["caps"]; canEdit: boolean }) {
  const { busy, save } = useSave(), [open, setOpen] = useState(false), [form, setForm] = useState({ monthlyUsd: caps.monthlyUsd as number | null, campaignUsd: caps.campaignUsd }), [error, setError] = useState<{ message: string; field?: string } | null>(null);
  const used = caps.monthlyUsd > 0 ? Math.min(1, caps.spentThisMonthUsd / caps.monthlyUsd) : 1, full = used >= 1;
  const submit = async () => {
    if (form.monthlyUsd === null) { setError({ message: "Enter an amount.", field: "monthlyUsd" }); return; }
    const r = await save(() => saveCaps({ monthlyUsd: form.monthlyUsd!, campaignUsd: form.campaignUsd }), { done: "Limits saved", quiet: true });
    if (r.ok) setOpen(false); else setError(r);
  };
  return (
    <Group id="spending" title="What making ads may cost" note="Pictures, video and writing are paid for in US dollars. Your ad budgets are separate."
      aside={canEdit && (
        <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) { setForm({ monthlyUsd: caps.monthlyUsd, campaignUsd: caps.campaignUsd }); setError(null); } }} size="sm" title="Change the limits" description="Lucy stops making new ads when a limit is reached." trigger={<Button>Change</Button>}
          footer={<><Button onClick={() => setOpen(false)}>Cancel</Button><Button variant="primary" loading={busy} loadingLabel="Saving" onClick={() => void submit()}>Save the limits</Button></>}>
          <div className="flex flex-col gap-5 pb-2">
            <Field label="In a month" error={error && error.field !== "campaignUsd" ? error.message : undefined}><MoneyInput value={form.monthlyUsd} onChange={(v) => { setForm({ ...form, monthlyUsd: v }); setError(null); }} currency="USD" min={0} max={100000} /></Field>
            <Field label="For one campaign" optional hint={`Left empty, it is ${money(caps.campaignDefaultUsd)}.`} error={error?.field === "campaignUsd" ? error.message : undefined}><MoneyInput value={form.campaignUsd} onChange={(v) => { setForm({ ...form, campaignUsd: v }); setError(null); }} currency="USD" min={0} max={100000} placeholder={String(caps.campaignDefaultUsd)} /></Field>
          </div>
        </Dialog>
      )}>
      <p className="mb-2.5 flex flex-wrap items-baseline justify-between gap-x-4"><span><b className="type-subheading">{money(caps.spentThisMonthUsd)}</b> <span className="text-ink-2">of {money(caps.monthlyUsd)} used this month</span></span><span className="type-note text-ink-2">Up to {money(caps.campaignUsd ?? caps.campaignDefaultUsd)} for one campaign</span></p>
      <ProgressLine value={used} tone={full ? "bad" : used > 0.8 ? "warn" : undefined} label="Used this month" note={full ? "No new ads until next month, or until you raise the limit." : undefined} />
    </Group>
  );
}
