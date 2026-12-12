"use client";
import Link from "next/link";
import { useState } from "react";
import { Badge, Breadcrumb, Button, Checkbox, cn, Field, Input, Textarea } from "@marketone/ui";
import { activatePrompt, savePrompt } from "@/server/admin/actions.ts";
import type { PromptVersion } from "@/server/admin/prompts.ts";
import { adminRoutes, at, label } from "./words.ts";
import { useSave } from "./use-admin.ts";

const code = "[&_textarea]:font-mono [&_textarea]:text-[13px] [&_textarea]:leading-[1.6]";
export function PromptEditor({ promptKey, versions }: { promptKey: string; versions: PromptVersion[] }) {
  const { busy, save } = useSave(), start = versions.find((v) => v.active) ?? versions[0]!;
  const [from, setFrom] = useState(start.version), [system, setSystem] = useState(start.system), [template, setTemplate] = useState(start.template), [notes, setNotes] = useState(""), [use, setUse] = useState(true), [error, setError] = useState<{ message: string; field?: string } | null>(null);
  const base = versions.find((v) => v.version === from) ?? start, changed = system !== base.system || template !== base.template, text = `${system}\n${template}`, missing = start.placeholders.filter((p) => !new RegExp(`\\{\\{\\s*${p.replace(/[.]/g, "\\.")}\\s*\\}\\}`).test(text));
  const open = (v: PromptVersion) => { setFrom(v.version); setSystem(v.system); setTemplate(v.template); setError(null); };
  const submit = async () => {
    const r = await save(() => savePrompt({ key: promptKey, system, template, notes: notes || null, activate: use }), { done: use ? "Saved, and in use from now on" : "Saved as a new version", quiet: true });
    if (r.ok) { setError(null); setNotes(""); setFrom(r.data.version); } else setError(r);
  };
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2"><Breadcrumb Link={Link} items={[{ label: "Prompts", href: adminRoutes.prompts }, { label: label(promptKey) }]} /><h1 className="type-title">{label(promptKey)}</h1></div>
      <div className="grid gap-x-12 gap-y-10 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-5">
          <Field label="What the model should know and do" error={error?.field === "system" ? error.message : undefined}><Textarea rows={12} maxRows={34} spellCheck={false} className={code} value={system} onChange={(e) => { setSystem(e.target.value); setError(null); }} /></Field>
          <Field label="The task" error={error && error.field !== "system" ? error.message : undefined}><Textarea rows={6} maxRows={24} spellCheck={false} className={code} value={template} onChange={(e) => { setTemplate(e.target.value); setError(null); }} /></Field>
          {start.placeholders.length > 0 && <div><p className="type-label">Filled in by the app</p><ul className="mt-2 flex flex-wrap gap-1.5">{start.placeholders.map((p) => <li key={p} className={cn("rounded-chip px-2 py-1 font-mono text-[12px]", missing.includes(p) ? "bg-bad-soft text-bad-ink" : "bg-sunken")}>{p}{missing.includes(p) && " is missing"}</li>)}</ul></div>}
          <div className="flex flex-wrap items-end gap-x-5 gap-y-4 border-t border-line pt-5">
            <Field label="What you changed" optional className="min-w-56 flex-1"><Input value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} /></Field>
            <div className="pb-2.5"><Checkbox checked={use} onChange={(v) => setUse(v === true)} label="Use it right away" /></div>
            <Button variant="primary" disabled={!changed || missing.length > 0} loading={busy} loadingLabel="Saving" onClick={() => void submit()}>{changed ? `Save version ${versions[0]!.version + 1}` : "No changes"}</Button>
          </div>
        </div>
        <aside>
          <h2 className="type-subheading">Versions</h2>
          <ul className="mt-3 border-b border-line">
            {versions.map((v) => (
              <li key={v.version} className="border-t border-line py-3">
                <div className="flex items-center justify-between gap-3"><button type="button" onClick={() => open(v)} aria-pressed={v.version === from} className={cn("underline-offset-4 hover:underline", v.version === from && "font-[620]")}>Version {v.version}</button>{v.active ? <Badge tone="good" shape>In use</Badge> : <Button size="sm" disabled={busy} onClick={() => void save(() => activatePrompt({ key: promptKey, version: v.version }), { done: `Version ${v.version} is in use` })}>Use this</Button>}</div>
                <p className="type-note mt-0.5 text-ink-2">{at(v.createdAt)}{v.notes && `. ${v.notes}`}</p>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}
