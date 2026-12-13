"use client";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { PlusIcon } from "@phosphor-icons/react/dist/ssr/Plus";
import { XIcon } from "@phosphor-icons/react/dist/ssr/X";
import { Badge, cn, EditableText, IconButton, Skeleton, Tooltip } from "@marketone/ui";
import { editBrandField, resetBrandField } from "@/server/brand/actions.ts";
import type { EditableField } from "@/server/brand/corrections.ts";
import type { BrandView } from "@/server/brand/view.ts";
import { useSave } from "./hooks.ts";
import { lineName } from "./words.ts";

interface Editing { canEdit: boolean; ready: boolean; /** No website: everything comes from what the person told us. */ told: boolean; edited: BrandView["edited"]; toCheck: BrandView["toCheck"] }
const EditingContext = createContext<Editing>({ canEdit: false, ready: true, told: false, edited: {}, toCheck: [] });

/** Tells every line below whether it can be changed, what was changed before, and which lines need a second look. */
export function EditBrand({ view, canEdit, children }: { view: BrandView; canEdit: boolean; children: ReactNode }) {
  return <EditingContext value={{ canEdit, ready: view.cardReady || view.status !== "scanning", told: view.described !== null, edited: view.edited, toCheck: view.toCheck }}>{children}</EditingContext>;
}
export const useEditing = () => useContext(EditingContext);

/** One line of the brand: its name on the left, what we know on the right. */
export function Row({ label, hint, field, fields, children, className, wide }: { label: string; hint?: ReactNode; field?: EditableField; fields?: EditableField[]; children: ReactNode; className?: string; wide?: boolean }) {
  const { edited, toCheck, canEdit, told } = useEditing();
  const { tell, busy } = useSave();
  const [undoing, setUndoing] = useState(false);
  const mine = [...(field ? [field] : []), ...(fields ?? [])];
  const check = toCheck.find((c) => mine.some((f) => lineName(f) === lineName(c.line)));
  const changed = canEdit ? mine.filter((f) => edited[f] && edited[f]!.was != null && edited[f]!.was !== "") : [];
  return (
    <div className={cn("grid gap-x-10 gap-y-1.5 border-t border-line py-4 md:grid-cols-[176px_minmax(0,1fr)] md:py-5", className)}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 self-start md:flex-col md:items-start">
        <span className="pt-[1px] text-ink-2">{label}</span>
        {check && !changed.length && <Tooltip content={check.reason}><button type="button" className="rounded-chip"><Badge tone="warn" shape>Please check</Badge></button></Tooltip>}
        {hint && <span className="type-note text-ink-3">{hint}</span>}
      </div>
      <div className={cn("min-w-0", !wide && "max-w-reading")}>
        {children}
        {changed.length > 0 && (
          <button type="button" disabled={undoing || busy} className="type-note mt-1.5 text-ink-3 underline decoration-line-strong underline-offset-4 hover:text-ink disabled:no-underline" onClick={() => { setUndoing(true); void tell(Promise.all(changed.map((f) => resetBrandField({ field: f }))).then((r) => r.find((x) => !x.ok) ?? r[0]!), told ? "Back to what we wrote" : "Back to what your website says").finally(() => setUndoing(false)); }}>
            {undoing || busy ? "Putting it back" : told ? "You changed this. Use what we wrote" : "You changed this. Use what the website says"}
          </button>
        )}
      </div>
    </div>
  );
}

/** A sentence of the brand, changed where it stands. */
export function Line({ field, value, label, multiline, className, placeholder, maxLength, required }: { field: EditableField; value: string; label: string; multiline?: boolean; className?: string; placeholder?: string; maxLength?: number; required?: boolean }) {
  const { canEdit, ready, told } = useEditing();
  const { save } = useSave();
  if (!ready && !value) return <Skeleton lines={multiline ? 2 : 1} className="max-w-[420px] py-1.5" />;
  return <EditableText value={value} label={label} multiline={multiline} required={required} disabled={!canEdit} className={className} placeholder={placeholder ?? (told ? "Not known yet. Add it here" : "Not found on your website. Add it here")} maxLength={maxLength} onSave={async (next) => { await save(editBrandField({ field, value: next })); }} />;
}

/** Short words: who it is for, adjectives, moods. */
export function Words({ items, onSave, label, add, max = 8, maxLength = 120, empty, tone = "soft" }: { items: string[]; onSave: (next: string[]) => Promise<unknown>; label: string; add: string; max?: number; maxLength?: number; empty?: string; tone?: "soft" | "good" | "bad" }) {
  const { canEdit, ready } = useEditing();
  const [shown, setShown] = useState(items);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setShown(items), [items]);
  if (!ready && items.length === 0) return <Skeleton lines={1} className="max-w-[320px] py-1.5" />;
  const change = async (next: string[]) => {
    const was = shown;
    setShown(next); setError(null);
    try { await onSave(next); } catch (e) { setShown(was); setError(e instanceof Error ? e.message : "That did not save. Try again."); }
  };
  return (
    <div>
      <ul aria-label={label} className="flex flex-wrap items-center gap-1.5">
        {shown.map((item, i) => (
          <li key={`${i}-${item}`} className={cn("flex min-h-8 max-w-full items-center gap-1 rounded-control py-1 pl-3 font-[520]", canEdit ? "pr-1" : "pr-3", tone === "soft" && "bg-accent-soft", tone === "good" && "bg-good-soft text-good-ink", tone === "bad" && "bg-bad-soft text-bad-ink")}>
            <span className="min-w-0 break-words">{item}</span>
            {canEdit && <button type="button" aria-label={`Remove ${item}`} onClick={() => void change(shown.filter((x) => x !== item))} className="flex size-6 shrink-0 items-center justify-center rounded-chip text-[13px] opacity-60 hover:bg-ink/10 hover:opacity-100"><XIcon weight="bold" /></button>}
          </li>
        ))}
        {shown.length === 0 && !adding && <li className="text-ink-3">{empty ?? "Nothing yet"}</li>}
        {canEdit && shown.length < max && (
          <li>
            {adding
              ? <AddBox label={add} maxLength={maxLength} onAdd={(text) => { if (!shown.includes(text)) void change([...shown, text]); }} onDone={() => setAdding(false)} />
              : <button type="button" onClick={() => setAdding(true)} className="flex h-8 items-center gap-1.5 rounded-control px-2.5 text-ink-2 hover:bg-ink/7 hover:text-ink"><PlusIcon className="size-3.5" />{add}</button>}
          </li>
        )}
      </ul>
      {error && <p role="alert" className="type-note mt-1.5 text-bad-ink">{error}</p>}
    </div>
  );
}

/** Closing a box moves what is under it. Waiting a moment lets the click that closed it land where it was aimed. */
const AFTER_CLICK = 180;

function AddBox({ label, onAdd, onDone, maxLength }: { label: string; onAdd: (text: string) => void; onDone: () => void; maxLength: number }) {
  const [text, setText] = useState("");
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => box.current?.focus(), []);
  const add = () => { const t = text.trim(); if (t) onAdd(t); setText(""); };
  return (
    <input
      ref={box} value={text} aria-label={label} placeholder={label} maxLength={maxLength} onChange={(e) => setText(e.target.value)} onBlur={() => { add(); setTimeout(onDone, AFTER_CLICK); }}
      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } if (e.key === "Escape") { setText(""); onDone(); } }}
      className="h-8 w-52 rounded-control bg-raised px-3 shadow-[inset_0_0_0_2px_var(--accent-ink)] outline-none"
    />
  );
}

/** Sentences in a list. Clearing one removes it. */
export function Lines({ items, onSave, label, add, max = 8, maxLength = 300, empty, marker }: { items: string[]; onSave: (next: string[]) => Promise<unknown>; label: string; add: string; max?: number; maxLength?: number; empty?: string; marker?: ReactNode }) {
  const { canEdit, ready } = useEditing();
  const [adding, setAdding] = useState(false);
  if (!ready && items.length === 0) return <Skeleton lines={3} className="max-w-[420px] py-1.5" />;
  return (
    <div>
      <ul aria-label={label} className="flex flex-col gap-1">
        {items.map((item, i) => (
          <li key={`${i}-${item}`} className="group/line flex items-start gap-2.5">
            {marker ?? <span aria-hidden className="mt-[7px] h-[11px] w-[7px] shrink-0 rounded-[2px] bg-accent-line" />}
            <div className="min-w-0 flex-1"><EditableText value={item} label={`${label}, ${i + 1}`} multiline maxLength={maxLength} disabled={!canEdit} onSave={async (next) => { await onSave(next ? items.map((x, n) => (n === i ? next : x)) : items.filter((_, n) => n !== i)); }} /></div>
            {canEdit && <IconButton label={`Remove: ${item}`} size="sm" className="size-6 text-[13px] opacity-0 focus-visible:opacity-100 group-hover/line:opacity-100 max-md:opacity-60" onClick={() => void onSave(items.filter((_, n) => n !== i)).catch(() => {})}><XIcon /></IconButton>}
          </li>
        ))}
        {items.length === 0 && !adding && <li className="text-ink-3">{empty ?? "Nothing yet"}</li>}
      </ul>
      {canEdit && items.length < max && (
        adding
          ? <div className="mt-2 flex"><AddLine label={add} maxLength={maxLength} onDone={() => setAdding(false)} onAdd={(t) => onSave([...items, t])} /></div>
          : <button type="button" onClick={() => setAdding(true)} className="-ml-2 mt-1 flex h-8 items-center gap-1.5 rounded-control px-2 text-ink-2 hover:bg-ink/7 hover:text-ink"><PlusIcon className="size-3.5" />{add}</button>
      )}
    </div>
  );
}

function AddLine({ label, onAdd, onDone, maxLength }: { label: string; onAdd: (text: string) => Promise<unknown>; onDone: () => void; maxLength: number }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => box.current?.focus(), []);
  const finish = async () => {
    const t = text.trim();
    if (!t) return void setTimeout(onDone, AFTER_CLICK);
    try { await onAdd(t); onDone(); } catch (e) { setError(e instanceof Error ? e.message : "That did not save. Try again."); }
  };
  return (
    <span className="block w-full">
      <textarea ref={box} rows={1} value={text} aria-label={label} placeholder={label} maxLength={maxLength} onChange={(e) => setText(e.target.value.replace(/\n/g, " "))} onBlur={() => void finish()}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void finish(); } if (e.key === "Escape") onDone(); }}
        className="field-sizing-content block min-h-10 w-full resize-none rounded-control bg-raised px-3 py-2 shadow-[inset_0_0_0_2px_var(--accent-ink)] outline-none" />
      {error && <span role="alert" className="type-note mt-1 block text-bad-ink">{error}</span>}
    </span>
  );
}

/** Saves one field of the brand from a control that shows its own errors. */
export function useField(field: EditableField) {
  const { save } = useSave();
  return (value: unknown) => save(editBrandField({ field, value }));
}

/** Lines the website left unclear that have no row of their own on this screen. */
export function OtherChecks({ shown }: { shown: string[] }) {
  const { toCheck, edited } = useEditing();
  const rest = toCheck.filter((c) => !shown.includes(lineName(c.line)) && !Object.keys(edited).some((f) => lineName(f) === lineName(c.line)));
  if (!rest.length) return null;
  return <Row label="Worth checking"><ul className="flex flex-col gap-2">{rest.map((c, i) => <li key={`${i}-${c.line}`}><span className="font-[560]">{lineName(c.line)}.</span> <span className="text-ink-2">{c.reason}</span></li>)}</ul></Row>;
}
