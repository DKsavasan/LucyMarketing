"use client";
import { useState } from "react";
import { CheckIcon } from "@phosphor-icons/react/dist/ssr/Check";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/ssr/PencilSimple";
import { Button, cn, Dialog, Field, IconButton, Input, Popover, Select, toast, toDay, useDates } from "@marketone/ui";
import { updateConnection } from "@/server/brand/connection-actions.ts";
import type { AccountView, ConnectionCard } from "@/server/brand/connections.ts";
import { useSave } from "../brand/hooks.ts";
import { count } from "../brand/words.ts";

type Found = AccountView["found"][number];
const WORKING: Record<string, string> = { active: "Reporting visits", silent: "No visits reported yet", missing: "Not found on your page", unknown: "Not checked yet" };

/** Everything the sign-in brought back, as one list. Anything that can be picked again has a pencil. */
export function Details({ card, canManage, permissions, className }: { card: ConnectionCard; canManage: boolean; permissions?: string[]; className?: string }) {
  const a = card.account!;
  const [open, setOpen] = useState<Found | null>(null);
  const items: { label: string; value: React.ReactNode; hint?: string | null; edit?: Found }[] = [
    { label: "Ad account", value: a.accountName, hint: a.accountId },
    { label: "Currency and time zone", value: a.currency, hint: a.timezone.replaceAll("_", " ") },
    ...a.found.map((f) => {
      const id = f.key === "profileId" || f.key === "pageId" ? a.profile?.id : f.key === "pixelId" ? a.pixel?.id : null;
      return { label: f.label, value: f.value ?? "Not set", hint: f.key === "pixelId" ? (a.pixel ? (WORKING[a.pixel.status ?? "unknown"] ?? null) : null) : id && id !== f.value ? id : null, edit: f };
    }),
    { label: "Connected until", value: a.expiresAt ? <ConnectedUntil account={a} /> : "You disconnect it", hint: a.daysLeft !== null && a.daysLeft < 60 ? count(a.daysLeft, "day") + " left" : null },
    ...(permissions?.length ? [{ label: "Allowed to", value: <Popover aria-label="What you allowed" trigger={<button type="button" className="rounded-chip underline decoration-line-strong underline-offset-4 hover:decoration-current">See {count(permissions.length, "permission")}</button>}><ul className="flex max-w-[280px] flex-col gap-2 text-sm font-[430]">{permissions.map((p) => <li key={p} className="flex gap-2"><CheckIcon aria-hidden weight="bold" className="mt-[3px] size-3.5 shrink-0 text-good-ink" />{p}</li>)}</ul></Popover> }] : []),
  ];
  return (
    <>
      <dl className={cn("grid grid-cols-2 gap-x-5 gap-y-4 sm:gap-x-8", className)}>
        {items.map((i) => (
          <div key={i.label} className="group/item min-w-0">
            <dt className="type-note text-ink-2">{i.label}</dt>
            <dd className="flex min-w-0 items-center gap-1 font-[560]"><span className={cn("min-w-0 break-words", typeof i.value === "string" && /^[\w-]{14,}$/.test(i.value) && "type-dense text-sm")}>{i.value}</span>{canManage && i.edit && <IconButton label={`Change the ${i.label.toLowerCase()}`} size="sm" className="-my-1 size-7 shrink-0 text-[14px] text-ink-3" onClick={() => setOpen(i.edit!)}><PencilSimpleIcon /></IconButton>}</dd>
            {i.hint && <dd className="type-dense break-all text-ink-3">{i.hint}</dd>}
          </div>
        ))}
      </dl>
      <ChangeDialog card={card} field={open} onClose={() => setOpen(null)} />
    </>
  );
}

function ChangeDialog({ card, field, onClose }: { card: ConnectionCard; field: Found | null; onClose: () => void }) {
  const [value, setValue] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { save } = useSave();
  if (!field) return null;
  const account = card.account!;
  const current = field.key === "pixelId" ? (account.pixel?.id ?? "") : field.key === "profileId" || field.key === "pageId" ? (account.profile?.id ?? "") : (field.choices[0]?.id ?? "");
  const next = value ?? current;
  const close = () => { setValue(null); setError(null); onClose(); };
  const submit = async () => {
    setBusy(true);
    try { await save(updateConnection({ connectionId: account.id, [field.key]: next })); toast.good(`${field.label} saved`); close(); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };
  const helped = card.platform === "snapchat" && field.key === "profileId";
  return (
    <Dialog open onOpenChange={(o) => { if (!o) close(); }} title={`${card.name} ${field.label.toLowerCase()}`} description={helped ? undefined : "Your next campaigns use this one. Ads that are running stay as they are."}
      footer={<><Button onClick={close}>Cancel</Button><Button variant="primary" loading={busy} disabled={!next.trim() || next === current} onClick={() => void submit()}>Save</Button></>}>
      <div className="flex flex-col gap-5 py-1">
        {helped && <WhereToFind />}
        {field.choices.length > 1
          ? <Field label={field.label} error={error ?? undefined}><Select options={field.choices.map((c) => ({ value: c.id, label: c.name, description: c.name === c.id ? undefined : c.id }))} value={next} onChange={setValue} /></Field>
          : <Field label={helped ? "Public profile ID" : `${field.label} ID`} hint={helped ? "It has letters, numbers and four dashes." : `Copy it from ${card.name} and paste it here.`} error={error ?? undefined}><Input data-autofocus value={next} spellCheck={false} onChange={(e) => { setValue(e.target.value); setError(null); }} /></Field>}
      </div>
    </Dialog>
  );
}

/** Where Snapchat shows the ID, drawn so it can be followed without leaving this screen. */
export function WhereToFind() {
  const bar = "block h-2 rounded-full bg-[#dfe2e5]";
  return (
    <figure>
      <div aria-hidden className="overflow-hidden rounded-media bg-white text-[#16191c] shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--ink)_16%,transparent)]">
        <div className="flex h-8 items-center gap-2 bg-[#fffc00] px-3 text-xs font-[660]"><span className="size-3.5 rounded-[4px] bg-[#16191c]" />Snapchat Business Manager</div>
        <div className="grid grid-cols-[104px_1fr] gap-4 p-4">
          <div className="flex flex-col gap-2.5 text-xs text-[#53585e]"><span className={`${bar} w-14`} /><span className={`${bar} w-20`} /><span className="-mx-1.5 rounded-[5px] bg-[#eef0f2] px-1.5 py-1 font-[640] text-[#16191c]">Public profiles</span><span className={`${bar} w-16`} /></div>
          <div className="flex flex-col gap-2.5 text-xs">
            <span className="flex items-center gap-2"><span className="size-7 rounded-full bg-[#dfe2e5]" /><span className="text-sm font-[660]">Your business</span><span className="ml-auto rounded-full bg-[#eef0f2] px-2.5 py-1 font-[600]">Settings</span></span>
            <span className={`${bar} w-40`} /><span className={`${bar} w-28`} />
            <span className="mt-1 flex items-center justify-between gap-2 rounded-[6px] px-2.5 py-2 shadow-[inset_0_0_0_2.5px_#0fadff]"><span><span className="block text-[11px] text-[#53585e]">Profile ID</span><span className="font-[640]">a1b2c3d4-…-9f0e</span></span><span className="font-[640] text-[#0b7fbd]">Copy</span></span>
          </div>
        </div>
      </div>
      <figcaption className="type-note mt-2.5 text-ink-2">In Snapchat, open Public profiles, choose your business, then Settings. Copy the ID in the blue box.</figcaption>
    </figure>
  );
}

export function ConnectedUntil({ account: a }: { account: AccountView }) { const dates = useDates(); return a.expiresAt ? dates.day(toDay(new Date(a.expiresAt))) : null; }
