"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Platform } from "@marketone/core";
import { Button, Combobox, Field, Input, MoneyInput, PLATFORM_NAMES, PlatformMark, Select, Sheet } from "@marketone/ui";
import { setAdvanced } from "@/server/plan/actions.ts";
import type { AdvancedInput, AdvancedOption, PlatformAdvanced } from "@/server/plan/advanced.ts";
import type { CostEstimate } from "@/server/plan/estimate.ts";
import type { LoadedPlan } from "./use-plan.ts";

type Choices = LoadedPlan["advanced"];
export const changedCount = (a: Choices) => Object.values(a.chosen).reduce((n, p) => n + Object.keys(p ?? {}).filter((k) => k !== "bidAmount").length, 0) + (a.generationCapUsd !== null ? 1 : 0);

/** Controls marketers look for, kept out of everyone else's way. Empty means the platform decides. Mount it to open it. */
export function AdvancedSheet({ campaignId, advanced, currency, cost, onClose }: { campaignId: string; advanced: Choices; currency: string; cost: CostEstimate; onClose: () => void }) {
  const router = useRouter();
  const [set, setSet] = useState<AdvancedInput>(advanced.chosen), [cap, setCap] = useState(advanced.generationCapUsd), [error, setError] = useState<{ message: string; field?: string } | null>(null), [busy, setBusy] = useState(false);
  const platforms = [...new Set(advanced.options.map((o) => o.platform))];
  const edit = (p: Platform, change: PlatformAdvanced) => { setError(null); setSet({ ...set, [p]: { ...set[p], ...change } }); };
  const save = async () => {
    setBusy(true);
    const r = await setAdvanced({ campaignId, settings: set, generationCapUsd: cap }).catch(() => null);
    setBusy(false);
    if (!r) return setError({ message: "That was not saved. Check your connection and try again." });
    if (!r.ok) return setError(r.error);
    router.refresh(); onClose();
  };
  const errorOn = (key: string) => (error?.field?.endsWith(key) ? error.message : undefined);
  // Said next to its field when it is about one
  const general = error && !(error.field && /\.(bidStrategy|bidAmount|attributionWindow|frequencyCap|excludedAudiences)$|generationCapUsd$/.test(error.field)) ? error.message : null;
  return (
    <Sheet open onOpenChange={(next) => !next && onClose()} title="Advanced settings" description="The automatic choices suit most campaigns, small ones most of all." footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => void save()}>Save</Button></>}>
    <div className="flex flex-col gap-6 pb-2">
      {general && <p role="alert" className="rounded-control bg-bad-soft px-3 py-2.5 text-bad-ink">{general}</p>}
      {platforms.map((p) => <PlatformFields key={p} platform={p} options={advanced.options.filter((o) => o.platform === p)} value={set[p] ?? {}} currency={currency} onChange={(c) => edit(p, c)} errorOn={errorOn} />)}
      <div className="flex flex-col gap-4 border-t border-line pt-5">
        <Field label="Most to spend on making these ads" hint={`In US dollars. ${cost.campaignCapUsd ? `Without a number here Lucy stops at $${cost.campaignCapUsd}.` : ""}`} error={errorOn("generationCapUsd")}><MoneyInput value={cap} onChange={setCap} currency="USD" min={0.5} max={1000} placeholder={String(cost.campaignCapUsd)} /></Field>
      </div>
    </div>
    </Sheet>
  );
}

function PlatformFields({ platform, options, value, currency, onChange, errorOn }: { platform: Platform; options: AdvancedOption[]; value: PlatformAdvanced; currency: string; onChange: (change: PlatformAdvanced) => void; errorOn: (key: string) => string | undefined }) {
  const of = (field: AdvancedOption["field"]) => options.filter((o) => o.field === field);
  const pick = (field: "bidStrategy" | "attributionWindow", label: string) => {
    const list = of(field);
    if (!list.length) return null;
    const usual = list.find((o) => o.isDefault) ?? list[0]!, now = list.find((o) => o.value === value[field]) ?? usual;
    return (
      <>
        <Field label={label} hint={now.detail} error={errorOn(`${platform}.${field}`)}><Select options={list.map((o) => ({ value: o.value, label: o.label }))} value={now.value} onChange={(v) => onChange({ [field]: v === usual.value ? null : v, ...(field === "bidStrategy" ? { bidAmount: null } : {}) })} /></Field>
        {field === "bidStrategy" && now.needsAmount && <Field label="Amount" error={errorOn(`${platform}.bidAmount`)}><MoneyInput value={value.bidAmount ?? null} onChange={(n) => onChange({ bidAmount: n && n > 0 ? n : null })} currency={currency} /></Field>}
      </>
    );
  };
  const frequency = of("frequencyCap")[0], excluded = of("excludedAudiences")[0], ids = value.excludedAudiences ?? [];
  return (
    <section className="flex flex-col gap-4 [&+&]:border-t [&+&]:border-line [&+&]:pt-5">
      <h3 className="type-subheading"><PlatformMark platform={platform} withName size={20} /></h3>
      {pick("bidStrategy", "How to spend")}
      {pick("attributionWindow", "When a result counts")}
      {frequency && <Field label={frequency.label} hint={frequency.detail} error={errorOn(`${platform}.frequencyCap`)}><Input type="number" inputMode="numeric" min={frequency.min ?? 1} max={frequency.max ?? undefined} value={value.frequencyCap ?? ""} placeholder="Automatic" onChange={(e) => onChange({ frequencyCap: e.target.value ? Number(e.target.value) : null })} /></Field>}
      {excluded && <Field label={excluded.label} hint={excluded.detail} error={errorOn(`${platform}.excludedAudiences`)}><Combobox multiple options={ids.map((v) => ({ value: v, label: v }))} value={ids} onChange={(v) => onChange({ excludedAudiences: v })} onCreate={(text) => onChange({ excludedAudiences: [...new Set([...ids, ...text.split(/[\s,]+/).filter(Boolean)])] })} placeholder="Add an audience id" searchPlaceholder={`Paste an id from ${PLATFORM_NAMES[platform]}`} emptyText="Paste an id to add it" /></Field>}
    </section>
  );
}
