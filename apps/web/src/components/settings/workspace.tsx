"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Button, Combobox, Dialog, Field, Input, Switch, toast } from "@marketone/ui";
import { routes } from "@/lib/routes.ts";
import { deleteWorkspace, savePreferences, saveWorkspace, switchWorkspace } from "@/server/settings/actions.ts";
import type { SettingsScreen } from "@/server/settings/loaders.ts";
import { Group } from "./group.tsx";
import { useSave } from "./use-save.ts";

export function Messages({ preferences, emailReady, canEdit }: { preferences: SettingsScreen["preferences"]; emailReady: boolean; canEdit: boolean }) {
  const { save } = useSave(), [now, setNow] = useState(preferences);
  useEffect(() => setNow(preferences), [preferences]);
  const set = async (change: Partial<typeof now>) => { const before = now; setNow({ ...now, ...change }); if (!(await save(() => savePreferences(change), { done: "Saved" })).ok) setNow(before); };
  const line = (key: keyof typeof now, label: string, hint: string, off = false) => <div className="border-t border-line py-3.5"><Switch side="end" checked={now[key] && !off} disabled={!canEdit || off} onChange={(v) => void set({ [key]: v })} label={label} hint={hint} /></div>;
  return (
    <Group id="messages" title="Messages" note={emailReady ? undefined : "Email is not set up for this app yet, so messages appear under the bell."}>
      <div className="border-b border-line">
        {line("weeklyDigest", "Weekly summary", "What Lucy learned, with the next campaign drafted.")}
        {line("digestEmail", "Send the summary by email", "To everyone in this workspace.", !emailReady)}
        {line("alertEmail", "Email when something needs you", "A rejected ad, or an account to connect again. Owners and admins only.", !emailReady)}
      </div>
    </Group>
  );
}

export function Workspace({ view }: { view: SettingsScreen }) {
  const { workspace: w, choices, can, workspaces } = view, { busy, save } = useSave(), router = useRouter();
  const [form, setForm] = useState({ name: w.name, currency: w.currency, timezone: w.timezone }), [error, setError] = useState<{ message: string; field?: string } | null>(null);
  useEffect(() => setForm({ name: w.name, currency: w.currency, timezone: w.timezone }), [w.name, w.currency, w.timezone]);
  const changed = form.name.trim() !== w.name || form.currency !== w.currency || form.timezone !== w.timezone;
  const currencies = useMemo(() => choices.currencies.map((c) => ({ value: c.code, label: `${c.name} (${c.code})`, keywords: [c.code] })), [choices.currencies]);
  const zones = useMemo(() => choices.timeZones.map((z) => ({ value: z, label: z.replace(/_/g, " ").replace(/\//g, ", ") })), [choices.timeZones]);
  const submit = async () => { const r = await save(() => saveWorkspace(form), { done: "Saved", quiet: true }); setError(r.ok ? null : r); };
  const at = (field: string) => (error && (error.field ?? "name") === field ? error.message : undefined);
  const open = async (id: string) => { if ((await save(() => switchWorkspace({ workspaceId: id }))).ok) { router.push(routes.results); router.refresh(); } };
  return (
    <Group id="workspace" title="Workspace">
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }} className="grid gap-x-5 gap-y-5 sm:grid-cols-2">
        <Field label="Name" error={at("name")} className="sm:col-span-2"><Input value={form.name} disabled={!can.manage} maxLength={120} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="Currency" error={at("currency")} hint={w.currencyLocked ? "Fixed, because your results are already counted in it." : undefined}><Combobox options={currencies} value={form.currency} disabled={!can.manage || w.currencyLocked} onChange={(v) => v && setForm({ ...form, currency: v })} searchPlaceholder="Find a currency" /></Field>
        <Field label="Time zone" error={at("timezone")} hint="Days in your results start and end here."><Combobox options={zones} value={form.timezone} disabled={!can.manage} onChange={(v) => v && setForm({ ...form, timezone: v })} searchPlaceholder="Find a city" /></Field>
        {can.manage && changed && <div className="flex gap-2 sm:col-span-2"><Button type="submit" variant="primary" loading={busy} loadingLabel="Saving">Save changes</Button><Button variant="ghost" onClick={() => { setForm({ name: w.name, currency: w.currency, timezone: w.timezone }); setError(null); }}>Put it back</Button></div>}
      </form>
      {workspaces.length > 1 && (
        <div className="mt-7">
          <h3 className="type-label">Your other workspaces</h3>
          <ul className="mt-2 border-b border-line">{workspaces.filter((x) => !x.current).map((x) => <li key={x.id} className="flex items-center justify-between gap-4 border-t border-line py-2.5"><span className="truncate">{x.name}</span><Button size="sm" onClick={() => void open(x.id)}>Open</Button></li>)}</ul>
        </div>
      )}
    </Group>
  );
}

export function DangerZone({ name }: { name: string }) {
  const { busy, save } = useSave(), [open, setOpen] = useState(false), [typed, setTyped] = useState(""), [error, setError] = useState<string | null>(null);
  const remove = async () => {
    const r = await save(() => deleteWorkspace({ confirm: typed }), { quiet: true });
    if (!r.ok) { setError(r.message); return; }
    toast.show("The workspace is deleted");
    window.location.assign(routes.results);
  };
  return (
    <Group id="delete" title="Delete this workspace" note="Removes the brand, every campaign and ad, all results and everything Lucy learned. Ads that are running on a platform keep running there until you pause them."
      aside={<Button variant="danger" onClick={() => { setTyped(""); setError(null); setOpen(true); }}>Delete</Button>}>
      <Dialog open={open} onOpenChange={setOpen} size="sm" title={`Delete ${name}?`} description="This cannot be undone." footer={<><Button onClick={() => setOpen(false)}>Keep it</Button><Button variant="danger" disabled={typed.trim() !== name.trim()} loading={busy} loadingLabel="Deleting" onClick={() => void remove()}>Delete everything</Button></>}>
        <div className="pb-2"><Field label={`Type ${name} to confirm`} error={error ?? undefined}><Input data-autofocus value={typed} autoComplete="off" onChange={(e) => { setTyped(e.target.value); setError(null); }} /></Field></div>
      </Dialog>
    </Group>
  );
}
