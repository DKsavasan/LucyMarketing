"use client";
import { useEffect, useMemo, useState } from "react";
import { PlusIcon } from "@phosphor-icons/react/dist/ssr/Plus";
import { Button, cn, Dialog, Field, Input, Select, Skeleton, Textarea, toast } from "@marketone/ui";
import type { FactView } from "@/server/brand/view.ts";
import { removeFact, saveFact } from "@/server/brand/actions.ts";
import { useEditing } from "./edit.tsx";
import { useSave } from "./hooks.ts";
import { FACT_KINDS } from "./words.ts";

export const Source = ({ url, host, own }: { url: string | null; host: string | null; own?: boolean }) =>
  url && host ? <a href={url} target="_blank" rel="noreferrer noopener" className="type-note text-ink-3 underline decoration-line-strong underline-offset-4 hover:text-ink">{pageName(url, host)}</a> : own ? <span className="type-note text-ink-3">Added by you</span> : null;
const pageName = (url: string, host: string) => { try { const p = new URL(url).pathname.replace(/\/$/, ""); return p ? `${host}${p.length > 34 ? `${p.slice(0, 33)}…` : p}` : host; } catch { return host; } };

/** Everything an ad may claim, each with the page it came from. Words in quotes are copied exactly. */
export function FactList({ facts, limit = 8, filters = true }: { facts: FactView[]; limit?: number; filters?: boolean }) {
  const { canEdit, ready } = useEditing();
  const [kind, setKind] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<FactView | "new" | null>(null);
  const kinds = useMemo(() => FACT_KINDS.map((k) => ({ ...k, n: facts.filter((f) => f.kind === k.value).length })).filter((k) => k.n), [facts]);
  if (!ready && facts.length === 0) return <Skeleton lines={4} className="max-w-[460px] py-1.5" />;
  const mine = kind ? facts.filter((f) => f.kind === kind) : facts;
  const shown = all ? mine : mine.slice(0, limit);
  return (
    <div>
      {filters && kinds.length > 2 && (
        <div role="group" aria-label="Show" className="scrollbar-none -mx-1 mb-3 flex gap-1 overflow-x-auto px-1 max-md:-mx-4 max-md:px-4">
          {[{ value: null, label: "All", n: facts.length }, ...kinds].map((k) => (
            <button key={k.label} type="button" aria-pressed={kind === k.value} onClick={() => { setKind(k.value); setAll(false); }} className={cn("h-8 shrink-0 rounded-control px-3 text-sm font-[560]", kind === k.value ? "bg-ink text-ground" : "text-ink-2 hover:bg-ink/7 hover:text-ink")}>{k.label} <span className="tabular opacity-65">{k.n}</span></button>
          ))}
        </div>
      )}
      <ul className={cn("-mx-2", filters ? "gap-x-10 md:columns-2 [&>li]:break-inside-avoid" : "flex flex-col")}>
        {shown.map((f) => {
          const body = (
            <span className="block">
              {f.quote ? <span className="block text-balance font-[520]">“{f.quote.replace(/^["“]|["”]$/g, "")}”</span> : <span className="block font-[520]">{f.text}</span>}
              {f.quote && f.attribution && <span className="type-note text-ink-2">{f.attribution}</span>}
            </span>
          );
          return (
            <li key={f.id} className={cn("flex flex-col gap-0.5 rounded-control px-2 py-2", canEdit && "hover:bg-ink/5")}>
              {canEdit ? <button type="button" onClick={() => setOpen(f)} aria-label={`Change: ${f.text}`} className="rounded-chip text-left">{body}</button> : body}
              <Source url={f.sourceUrl} host={f.sourceHost} own={f.source === "user"} />
            </li>
          );
        })}
        {facts.length === 0 && <li className="px-2 text-ink-3">No facts yet. Add one thing a customer could check, such as a guarantee or a rating.</li>}
      </ul>
      <div className="mt-1.5 flex flex-wrap gap-1">
        {mine.length > limit && <Button size="sm" variant="ghost" className="-ml-1" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${mine.length}`}</Button>}
        {canEdit && <Button size="sm" variant="ghost" className={mine.length > limit ? "" : "-ml-1"} icon={<PlusIcon />} onClick={() => setOpen("new")}>Add a fact</Button>}
      </div>
      <FactDialog item={open} onClose={() => setOpen(null)} />
    </div>
  );
}

const ONE: Record<string, string> = { review: "Review", rating: "Rating", number: "Number", guarantee: "Guarantee", benefit: "Benefit", spec: "Detail", price: "Price", offer: "Offer", customer: "Customer", award: "Award", ingredient: "Ingredient" };
function FactDialog({ item, onClose }: { item: FactView | "new" | null; onClose: () => void }) {
  const was = item && item !== "new" ? item : null;
  const [v, setV] = useState({ kind: "other", text: "", quote: "", attribution: "" });
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);
  const [busy, setBusy] = useState<"save" | "remove" | null>(null);
  const { save, refresh } = useSave();
  useEffect(() => { if (item) { setV({ kind: was?.kind ?? "benefit", text: was?.text ?? "", quote: was?.quote ?? "", attribution: was?.attribution ?? "" }); setError(null); } }, [item]);
  const submit = async () => {
    setBusy("save");
    const r = await saveFact({ id: was?.id, kind: v.kind as "other", text: v.text, quote: v.quote || null, attribution: v.attribution || null });
    setBusy(null);
    if (!r.ok) return setError(r.error);
    refresh(); toast.good(was ? "Saved" : "Fact added"); onClose();
  };
  const remove = async () => {
    if (!was) return;
    setBusy("remove");
    try { await save(removeFact({ id: was.id })); toast.good("Fact removed. Ads will not use it again"); onClose(); } catch (e) { setError({ message: (e as Error).message }); }
    setBusy(null);
  };
  const said = v.kind === "review" || Boolean(v.quote);
  return (
    <Dialog
      open={item !== null} onOpenChange={(o) => { if (!o) onClose(); }} title={was ? "Change this fact" : "Add a fact"} description="Ads only claim what is in this list, so write it the way you could prove it."
      footer={<>{was && <Button variant="danger" className="sm:mr-auto" loading={busy === "remove"} onClick={() => void remove()}>Remove</Button>}<Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy === "save"} onClick={() => void submit()}>Save</Button></>}
    >
      <div className="flex flex-col gap-4 py-1">
        <Field label="Kind"><Select options={FACT_KINDS.map((k) => ({ value: k.value, label: ONE[k.value] ?? k.label }))} value={v.kind} onChange={(kind) => setV({ ...v, kind })} /></Field>
        <Field label="The fact" error={error?.field === "text" ? error.message : undefined}><Textarea rows={2} value={v.text} placeholder="10-year guarantee on the steel body" onChange={(e) => setV({ ...v, text: e.target.value })} /></Field>
        {said && <Field label="Their exact words" optional><Textarea rows={2} value={v.quote} onChange={(e) => setV({ ...v, quote: e.target.value })} /></Field>}
        {said && <Field label="Who said it" hint="A first name or a role is enough." error={error?.field === "attribution" ? error.message : undefined}><Input value={v.attribution} onChange={(e) => setV({ ...v, attribution: e.target.value })} /></Field>}
        {error && !error.field && <p role="alert" className="type-note rounded-control bg-bad-soft px-3 py-2.5 text-bad-ink">{error.message}</p>}
      </div>
    </Dialog>
  );
}
