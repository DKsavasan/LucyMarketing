"use client";
import { useRef, useState } from "react";
import { EyeSlashIcon } from "@phosphor-icons/react/dist/ssr/EyeSlash";
import { PlusIcon } from "@phosphor-icons/react/dist/ssr/Plus";
import { Checkbox, Dialog, Button, cn, Field, Input, Select, toast } from "@marketone/ui";
import { updatePicture } from "@/server/brand/actions.ts";
import type { BrandView, PictureView } from "@/server/brand/view.ts";
import { useEditing } from "./edit.tsx";
import { useSave } from "./hooks.ts";
import { upload } from "./look.tsx";

/** The photos ads can be built from, at their own shapes. */
export function Photos({ view, limit = 10 }: { view: BrandView; limit?: number }) {
  const { canEdit } = useEditing();
  const { refresh } = useSave();
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<PictureView | null>(null);
  const [busy, setBusy] = useState(0);
  const file = useRef<HTMLInputElement>(null);
  const shown = all ? view.photos : view.photos.slice(0, limit);
  const add = async (files: File[]) => {
    setBusy(files.length);
    let done = 0, problem: string | null = null;
    for (const f of files) { try { await upload(f, { kind: "photo" }); done++; } catch (e) { problem = (e as Error).message; } setBusy((n) => n - 1); }
    setBusy(0);
    if (done) { refresh(); toast.good(done === 1 ? "Photo added" : `${done} photos added`); }
    if (problem) toast.bad(problem);
  };
  return (
    <div>
      <ul className="flex flex-wrap items-end gap-2">
        {shown.map((p) => (
          <li key={p.id} className="relative">
            <button type="button" disabled={!canEdit} onClick={() => setOpen(p)} aria-label={`${p.description ?? "Photo"}. Change`} className="block h-[104px] overflow-hidden rounded-media bg-sunken md:h-[124px]" style={{ aspectRatio: p.width && p.height ? Math.min(1.9, Math.max(0.56, p.width / p.height)) : 1 }}><img src={p.url} alt={p.description ?? ""} loading="lazy" className="size-full object-cover" /></button>
            {p.kind === "person" && !p.consent && <span className="type-dense absolute bottom-1.5 left-1.5 rounded-chip bg-ink px-1.5 py-0.5 text-ground">Needs consent</span>}
          </li>
        ))}
        {canEdit && <li><button type="button" disabled={busy > 0} onClick={() => file.current?.click()} className={cn("flex h-[104px] w-24 flex-col items-center justify-center gap-1.5 rounded-media text-ink-2 shadow-[inset_0_0_0_1.5px_var(--line-strong)] hover:text-ink hover:shadow-[inset_0_0_0_1.5px_var(--edge)] md:h-[124px]", busy > 0 && "animate-breathe")}><PlusIcon className="size-5" /><span className="type-label text-center">{busy ? `Adding ${busy}` : "Add photos"}</span></button></li>}
        {!canEdit && shown.length === 0 && <li className="text-ink-3">No photos yet</li>}
      </ul>
      {view.photos.length === 0 && canEdit && <p className="mt-2.5 text-ink-2">{view.described ? "No photos yet." : "We found no photos on your website we could use."} Ads look most like you with your own.</p>}
      {view.photos.length > limit && <Button size="sm" variant="ghost" className="-ml-1 mt-1.5" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${view.photos.length}`}</Button>}
      <input ref={file} type="file" multiple hidden accept="image/png,image/jpeg,image/webp" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; if (f.length) void add(f); }} />
      {open && <PhotoDialog photo={open} view={view} onClose={() => setOpen(null)} />}
    </div>
  );
}

const NONE = "none";
function PhotoDialog({ photo, view, onClose }: { photo: PictureView; view: BrandView; onClose: () => void }) {
  const [about, setAbout] = useState(photo.description ?? ""), [product, setProduct] = useState(photo.productId ?? NONE), [consent, setConsent] = useState(photo.consent);
  const { tell } = useSave();
  const [busy, setBusy] = useState(false);
  const put = async (change: Parameters<typeof updatePicture>[0], said: string) => { setBusy(true); const r = await tell(updatePicture(change), said); setBusy(false); if (r) onClose(); };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Photo" footer={<><Button variant="ghost" className="sm:mr-auto" icon={<EyeSlashIcon />} disabled={busy} onClick={() => void put({ assetId: photo.id, usable: false }, "Ads will not use this photo")}>Do not use in ads</Button><Button variant="primary" loading={busy} onClick={() => void put({ assetId: photo.id, description: about.trim() || null, productId: product === NONE ? null : product, ...(photo.kind === "person" ? { consent } : {}) }, "Photo saved")}>Save</Button></>}>
      <div className="flex flex-col gap-4 py-1">
        <img src={photo.url} alt={photo.description ?? ""} className="max-h-[42dvh] w-full rounded-media bg-sunken object-contain" />
        <Field label="What it shows" optional><Input value={about} maxLength={300} onChange={(e) => setAbout(e.target.value)} /></Field>
        {view.products.length > 0 && <Field label="Product in it"><Select value={product} onChange={setProduct} options={[{ value: NONE, label: "No product" }, ...view.products.map((p) => ({ value: p.id, label: p.name }))]} /></Field>}
        {photo.kind === "person" && <Checkbox checked={consent} onChange={setConsent} label="This person agreed to be in our ads" hint="Without this, the photo is never used." />}
      </div>
    </Dialog>
  );
}
