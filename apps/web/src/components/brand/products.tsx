"use client";
import { useEffect, useRef, useState } from "react";
import { PlusIcon } from "@phosphor-icons/react/dist/ssr/Plus";
import { UploadSimpleIcon } from "@phosphor-icons/react/dist/ssr/UploadSimple";
import { Badge, Button, Checkbox, cn, Dialog, Field, Input, money, Select, Skeleton, Textarea, toast, useDates, type Dates } from "@marketone/ui";
import { removeProduct, saveProduct, updatePicture } from "@/server/brand/actions.ts";
import type { ProductView } from "@/server/brand/view.ts";
import { useEditing } from "./edit.tsx";
import { useSave } from "./hooks.ts";
import { upload } from "./look.tsx";

const KINDS = [{ value: "product", label: "Product" }, { value: "service", label: "Service" }, { value: "plan", label: "Plan" }, { value: "offer", label: "Offer" }, { value: "event", label: "Event" }, { value: "app", label: "App" }];
const EDITABLE_KINDS = KINDS.map((k) => k.value);
export const priceOf = (p: ProductView): string | null => p.priceText ?? (p.price === null ? null : p.currency ? money(p.price, p.currency) : String(p.price));
const note = (p: ProductView, dates: Dates) => [p.description?.trim().replace(/\.$/, ""), p.code ? `Code ${p.code}` : null, p.endsOn ? `Ends ${dates.day(p.endsOn)}` : null].filter(Boolean).join(". ");

/** What the business sells, as a price list. */
export function ProductList({ items, currency, limit = 6, adding, noun = "product" }: { items: ProductView[]; currency: string; limit?: number; adding?: string; noun?: "product" | "offer" }) {
  const { canEdit, ready } = useEditing(), dates = useDates();
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<ProductView | "new" | null>(null);
  if (!ready && items.length === 0) return <Skeleton lines={3} className="max-w-[420px] py-1.5" />;
  const shown = all ? items : items.slice(0, limit);
  return (
    <div>
      <ul className="-mx-2 flex flex-col">
        {shown.map((p) => {
          const row = (
            <>
              {p.photo ? <img src={p.photo} alt="" className="size-11 shrink-0 rounded-media bg-sunken object-cover" /> : <span aria-hidden className="flex size-11 shrink-0 items-end rounded-media bg-accent-soft p-1.5 text-sm font-[660] leading-none text-accent-ink">{[...p.name.replace(/^the /i, "")][0]?.toUpperCase()}</span>}
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2"><span className="truncate font-[580]">{p.name}</span>{p.bestSeller && <Badge tone="accent">Best seller</Badge>}</span>
                {note(p, dates) && <span className="type-note block truncate text-ink-2">{note(p, dates)}</span>}
              </span>
              <span className="tabular shrink-0 font-[600]">{priceOf(p) ?? <span className="font-[430] text-ink-3">{noun === "offer" || p.kind === "offer" ? "" : "No price"}</span>}</span>
            </>
          );
          const look = "flex w-full items-center gap-3 rounded-control px-2 py-1.5 text-left";
          return <li key={p.id}>{canEdit ? <button type="button" onClick={() => setOpen(p)} aria-label={`Change ${p.name}`} className={cn(look, "hover:bg-ink/5")}>{row}</button> : <div className={look}>{row}</div>}</li>;
        })}
        {items.length === 0 && <li className="px-2 text-ink-3">{noun === "offer" ? "No offers at the moment" : "Nothing here yet. Add what you sell so ads can name it."}</li>}
      </ul>
      <div className="mt-1.5 flex flex-wrap gap-1">
        {items.length > limit && <Button size="sm" variant="ghost" className="-ml-1" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${items.length}`}</Button>}
        {canEdit && <Button size="sm" variant="ghost" className={items.length > limit ? "" : "-ml-1"} icon={<PlusIcon />} onClick={() => setOpen("new")}>{adding ?? "Add a product"}</Button>}
      </div>
      <ProductDialog item={open} noun={noun} currency={currency} onClose={() => setOpen(null)} />
    </div>
  );
}

function ProductDialog({ item, noun, currency, onClose }: { item: ProductView | "new" | null; noun: "product" | "offer"; currency: string; onClose: () => void }) {
  const was = item && item !== "new" ? item : null;
  const start = { name: was?.name ?? "", kind: was && EDITABLE_KINDS.includes(was.kind) ? was.kind : noun, description: was?.description ?? "", price: was?.price?.toString() ?? "", currency: was?.currency ?? currency, url: was?.url ?? "", code: was?.code ?? "", endsOn: was?.endsOn ?? "", bestSeller: was?.bestSeller ?? false };
  const [v, setV] = useState(start);
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);
  const [busy, setBusy] = useState<"save" | "remove" | null>(null);
  const [picked, setPicked] = useState<{ file: File; url: string } | null>(null);
  const { save, refresh } = useSave();
  const photo = useRef<HTMLInputElement>(null);
  useEffect(() => { if (item) { setV(start); setError(null); setPicked(null); } }, [item]);
  useEffect(() => () => { if (picked) URL.revokeObjectURL(picked.url); }, [picked]);
  const set = <K extends keyof typeof v>(k: K, value: (typeof v)[K]) => { setV((now) => ({ ...now, [k]: value })); setError((e) => (e?.field === k ? null : e)); };
  const wrong = (field: string) => (error?.field === field ? error.message : undefined);

  const submit = async () => {
    const price = v.price.trim() === "" ? null : Number(v.price.replace(",", "."));
    if (price !== null && !Number.isFinite(price)) return setError({ message: "Use a number for the price.", field: "price" });
    setBusy("save");
    const r = await saveProduct({ id: was?.id, name: v.name, kind: v.kind as "product", description: v.description || null, price, currency: price === null ? null : v.currency.toUpperCase(), priceText: was?.priceText ?? null, url: v.url || null, bestSeller: v.bestSeller, features: was?.features ?? [], code: v.code || null, endsOn: v.endsOn || null });
    if (!r.ok) { setBusy(null); return setError(r.error); }
    const missed = picked ? await addPhoto(picked.file, r.data.id).then(() => null, (e: Error) => e.message) : null;
    setBusy(null);
    refresh(); onClose();
    if (missed) toast.bad(`${v.name} is saved, but the photo is not. ${missed}`); else toast.good(was ? "Saved" : `${v.name} added`);
  };
  const remove = async () => {
    if (!was) return;
    setBusy("remove");
    try { await save(removeProduct({ id: was.id })); toast.good(`${was.name} removed`); onClose(); } catch (e) { setError({ message: (e as Error).message }); }
    setBusy(null);
  };
  const addPhoto = async (f: File, productId: string) => { const { id } = await upload(f, { kind: "product_photo", productId }); await save(updatePicture({ assetId: id, productId })); };
  const isOffer = v.kind === "offer" || v.kind === "event";
  return (
    <Dialog
      open={item !== null} onOpenChange={(o) => { if (!o) onClose(); }} title={was ? was.name : noun === "offer" ? "Add an offer" : "Add a product"}
      footer={<>{was && <Button variant="danger" className="sm:mr-auto" loading={busy === "remove"} onClick={() => void remove()}>Remove</Button>}<Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy === "save"} onClick={() => void submit()}>Save</Button></>}
    >
      <div className="flex flex-col gap-4 py-1">
        <div className="flex items-center gap-3">
          {picked || was?.photo ? <img src={picked?.url ?? was?.photo ?? undefined} alt="" className="size-20 rounded-media bg-sunken object-cover" /> : <span className="flex size-20 items-center justify-center rounded-media bg-sunken text-ink-3">No photo</span>}
          <div>
            <Button size="sm" icon={<UploadSimpleIcon />} onClick={() => photo.current?.click()}>{picked ? "Pick another photo" : was?.photo ? "Add another photo" : "Add a photo"}</Button>
            {!picked && !was?.photo && <p className="type-note mt-1.5 text-ink-2">With a real photo, ads can show this exact item.</p>}
          </div>
          <input ref={photo} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) setPicked({ file: f, url: URL.createObjectURL(f) }); }} />
        </div>
        <div className="grid gap-4 sm:grid-cols-[1fr_150px]">
          <Field label="Name" error={wrong("name")}><Input value={v.name} onChange={(e) => set("name", e.target.value)} {...(was ? {} : { "data-autofocus": true })} /></Field>
          <Field label="Kind"><Select options={KINDS} value={v.kind} onChange={(k) => set("kind", k)} /></Field>
        </div>
        <Field label={isOffer ? "What people get" : "In one or two sentences"} error={wrong("description")}><Textarea rows={2} value={v.description} onChange={(e) => set("description", e.target.value)} /></Field>
        <div className="grid grid-cols-[1fr_96px] gap-3 sm:grid-cols-[1fr_96px_1.6fr]">
          <Field label="Price" optional error={wrong("price")}><Input inputMode="decimal" value={v.price} onChange={(e) => set("price", e.target.value)} /></Field>
          <Field label="Currency" error={wrong("currency")}><Input value={v.currency} maxLength={3} onChange={(e) => set("currency", e.target.value.toUpperCase())} /></Field>
          <Field label="Page to send people to" optional error={wrong("url")} className="max-sm:col-span-2"><Input type="url" placeholder="https://" value={v.url} onChange={(e) => set("url", e.target.value)} /></Field>
        </div>
        {isOffer && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Code" optional error={wrong("code")}><Input value={v.code} onChange={(e) => set("code", e.target.value)} /></Field>
            <Field label="Ends on" optional error={wrong("endsOn")}><Input type="date" value={v.endsOn} onChange={(e) => set("endsOn", e.target.value)} /></Field>
          </div>
        )}
        {!isOffer && <Checkbox checked={v.bestSeller} onChange={(b) => set("bestSeller", b)} label="This is one of my best sellers" />}
        {error && !error.field && <p role="alert" className="type-note rounded-control bg-bad-soft px-3 py-2.5 text-bad-ink">{error.message}</p>}
      </div>
    </Dialog>
  );
}
