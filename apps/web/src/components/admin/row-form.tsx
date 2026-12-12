"use client";
import { useMemo, useState } from "react";
import type { Platform } from "@marketone/core";
import { Button, Combobox, Dialog, Field, Input, PLATFORM_NAMES, Select, Sheet, Switch, Textarea } from "@marketone/ui";
import { removeAdminRow, saveAdminRow } from "@/server/admin/actions.ts";
import type { AdminTableView, RowChange } from "@/server/admin/edit.ts";
import { History } from "./history.tsx";
import { fieldsOf, fromDraft, same, toDraft, type Draft, type FieldShape } from "./schema.ts";
import { label } from "./words.ts";
import { useSave } from "./use-admin.ts";

/** Field paths such as copy.headline are kept as they are written in the code. */
const nameOf = (key: string, option: string) => (key === "platform" ? (PLATFORM_NAMES[option as Platform] ?? option) : option.includes(".") ? option : label(option));
const NONE = "__none__", code = "[&_textarea]:font-mono [&_textarea]:text-[12.5px] [&_textarea]:leading-[1.55]";

/** One row as a form made from its own schema. Nothing is sent until every field reads correctly. */
export function RowForm({ view, row, changes, title, onClose }: { view: AdminTableView; row: AdminTableView["rows"][number] | null; changes: RowChange[]; title: string; onClose: () => void }) {
  const fields = useMemo(() => fieldsOf(view.schema), [view.schema]), { busy, save } = useSave();
  const [draft, setDraft] = useState<Record<string, Draft>>(() => Object.fromEntries(fields.map((f) => [f.key, toDraft(f, row?.values[f.key] ?? (f.key === "enabled" ? true : null))])));
  const [error, setError] = useState<{ key: string | null; message: string } | null>(null), [removing, setRemoving] = useState(false);
  const read = fields.map((f) => ({ f, r: fromDraft(f, draft[f.key] ?? null) }));
  const changed = read.filter(({ f, r }) => !row || !r.ok || !same(r.value, row.values[f.key] ?? (f.control === "choices" || f.control === "lines" ? [] : null))).map(({ f }) => f.key);
  const set = (key: string, v: Draft) => { setDraft((d) => ({ ...d, [key]: v })); if (error?.key === key || !error?.key) setError(null); };
  const submit = async () => {
    const bad = read.find(({ r }) => !r.ok);
    if (bad && !bad.r.ok) { setError({ key: bad.f.key, message: bad.r.message }); return; }
    const r = await save(() => saveAdminRow({ table: view.name, id: row?.id ?? null, values: Object.fromEntries(read.map(({ f, r }) => [f.key, r.ok ? r.value : null])) }), { done: row ? "Saved. The old version is kept below." : "Added", quiet: true });
    if (r.ok) { onClose(); return; }
    const [first, ...rest] = (r.field ?? "").split("."), key = fields.some((f) => f.key === first) ? first! : null;
    setError({ key, message: rest.length ? `${rest.join(", ")}: ${r.message}` : r.message });
  };
  const remove = async () => { if (row && (await save(() => removeAdminRow({ table: view.name, id: row.id }), { done: "Removed. You can put it back from the edits below the table." })).ok) onClose(); };
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()} size="lg" title={title} description={row ? undefined : "Every field is checked before it is saved."}
      footer={<>
        {row && view.canRemove && <Button variant="danger" className="sm:mr-auto" onClick={() => setRemoving(true)}>Remove</Button>}
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={row !== null && !changed.length} loading={busy} loadingLabel="Checking" onClick={() => void submit()}>{row ? (changed.length ? `Save ${changed.length === 1 ? label(changed[0]!).toLowerCase() : `${changed.length} changes`}` : "No changes") : "Add this row"}</Button>
      </>}>
      <div className="flex flex-col gap-5 pb-4">
        {error && !error.key && <p role="alert" className="rounded-control bg-bad-soft px-3 py-2.5 text-bad-ink">{error.message}</p>}
        {fields.map((f) => <Control key={f.key} field={f} value={draft[f.key] ?? null} locked={row !== null && view.idColumns.includes(f.key)} changed={row !== null && changed.includes(f.key)} error={error?.key === f.key ? error.message : undefined} onChange={(v) => set(f.key, v)} />)}
        {row && <section className="mt-4"><h3 className="type-subheading mb-3">Earlier versions</h3><History changes={changes} onRestored={onClose} /></section>}
      </div>
      <Dialog open={removing} onOpenChange={setRemoving} size="sm" title="Remove this row?" description="New campaigns stop using it right away. You can put it back from the list of edits." footer={<><Button onClick={() => setRemoving(false)}>Keep it</Button><Button variant="danger" loading={busy} onClick={() => void remove()}>Remove</Button></>} />
    </Sheet>
  );
}

function Control({ field: f, value, locked, changed, error, onChange }: { field: FieldShape; value: Draft; locked: boolean; changed: boolean; error?: string; onChange: (v: Draft) => void }) {
  const name = label(f.key), text = typeof value === "string" ? value : "";
  if (f.control === "switch") return <Switch side="end" checked={value === true} onChange={onChange} label={name} hint={changed ? "Changed" : undefined} />;
  const control = f.control === "choice" ? <Select value={value === null ? NONE : text} onChange={(v) => onChange(v === NONE ? null : v)} disabled={locked} options={[...(f.nullable ? [{ value: NONE, label: "Any" }] : []), ...f.options.map((o) => ({ value: o, label: nameOf(f.key, o) }))]} placeholder="Choose one" />
    : f.control === "choices" ? <Combobox multiple value={Array.isArray(value) ? value : []} onChange={onChange} options={f.options.map((o) => ({ value: o, label: PLATFORM_NAMES[o as Platform] ?? label(o) }))} />
    : f.control === "long" ? <Textarea rows={2} value={text} onChange={(e) => onChange(e.target.value)} />
    : f.control === "lines" ? <Textarea rows={3} maxRows={14} value={text} onChange={(e) => onChange(e.target.value)} />
    : f.control === "json" ? <Textarea rows={4} maxRows={22} spellCheck={false} className={code} value={text} onChange={(e) => onChange(e.target.value)} />
    : <Input value={text} disabled={locked} inputMode={f.control === "number" ? "decimal" : undefined} onChange={(e) => onChange(e.target.value)} />;
  return <Field label={name} error={error} aside={changed ? "Changed" : locked ? "Fixed" : undefined} hint={f.control === "lines" ? "One on each line" : undefined}>{control}</Field>;
}
