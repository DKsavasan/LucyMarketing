"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Checkbox, Dialog, Field, MoneyInput, Switch, toast } from "@marketone/ui";
import type { AutopilotSettings } from "@marketone/core";
import { saveAutopilot } from "@/server/results/actions.ts";
import { roundMoney } from "./words.ts";

/** Off unless somebody turns it on, and never past the limit they set. */
export function Autopilot({ settings, currency, canChange }: { settings: AutopilotSettings; currency: string; canChange: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [form, setForm] = useState(settings);
  const [error, setError] = useState<string | null>(null);
  const status = settings.enabled ? `Autopilot is on, up to ${roundMoney(settings.maxDailyMovePerPlatform, currency)} a day per platform` : "Autopilot is off";
  if (!canChange) return <span className="type-note text-ink-2">{status}</span>;

  const save = async () => {
    if (form.enabled && !form.canMoveBudget && !form.canPauseAds) { setError("Pick at least one thing Autopilot may do."); return; }
    setBusy(true);
    const r = await saveAutopilot(form);
    setBusy(false);
    if (!r.ok) { setError(r.error.message); return; }
    setOpen(false);
    toast.good(form.enabled ? "Autopilot is on" : "Autopilot is off");
    router.refresh();
  };
  return (
    <Dialog
      open={open} onOpenChange={(o) => { setOpen(o); if (o) { setForm(settings); setError(null); } }} size="sm"
      title="Autopilot" description="Lucy makes the safest changes by itself. Every one is listed here, and you can undo it."
      trigger={<Button variant="ghost" size="sm" className="text-ink-2">{status}</Button>}
      footer={<Button variant="primary" loading={busy} loadingLabel="Saving" onClick={() => void save()}>{form.enabled ? (settings.enabled ? "Save the limits" : "Turn on Autopilot") : "Save"}</Button>}
    >
      <div className="flex flex-col gap-5 pb-2">
        <Switch checked={form.enabled} onChange={(enabled) => setForm({ ...form, enabled })} label="Let Lucy make changes" side="end" />
        <div className={form.enabled ? "flex flex-col gap-5" : "hidden"}>
          <Field label="Never move more than this" hint="Counted per platform, per day. Changes you undo count too.">
            <MoneyInput value={form.maxDailyMovePerPlatform} onChange={(v) => setForm({ ...form, maxDailyMovePerPlatform: v ?? 0 })} currency={currency} per="a day" min={1} />
          </Field>
          <fieldset className="flex flex-col gap-3">
            <legend className="type-label mb-2.5">It may</legend>
            <Checkbox checked={form.canMoveBudget} onChange={(v) => setForm({ ...form, canMoveBudget: v })} label="Move budget to what works better" />
            <Checkbox checked={form.canPauseAds} onChange={(v) => setForm({ ...form, canPauseAds: v })} label="Pause ads that cost too much" />
          </fieldset>
          <p className="type-note text-ink-2">It never raises your total budget, never makes new ads and never publishes anything.</p>
        </div>
        {error && <p role="alert" className="text-bad-ink">{error}</p>}
      </div>
    </Dialog>
  );
}
