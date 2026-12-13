"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { PlusIcon } from "@phosphor-icons/react/dist/ssr/Plus";
import { cn, toast, ToneShape, WorkingMark } from "@marketone/ui";
import type { PlanPhotos } from "@/server/brand/photo-state.ts";
import { upload } from "../brand/look.tsx";
import { plural } from "./words.ts";

const TYPES = ["image/png", "image/jpeg", "image/webp"], LOOK_AGAIN = 3_000, GIVE_UP = 25;

/** The real photos of what is advertised, in view before any ad is made. Without one the ads leave the product out, and that is said here. */
export function ProductPhotos({ photos, className }: { photos: PlanPhotos; className?: string }) {
  const router = useRouter(), picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(0), [over, setOver] = useState(false), [looks, setLooks] = useState(0);
  const { name, pictures } = photos, reading = photos.state === "reading" && looks < GIVE_UP;
  useEffect(() => setLooks(0), [photos.productId]);
  useEffect(() => {
    if (!reading) return;
    const timer = setInterval(() => { if (document.visibilityState === "visible") { setLooks((n) => n + 1); router.refresh(); } }, LOOK_AGAIN);
    return () => clearInterval(timer);
  }, [reading, router]);

  const add = async (files: File[]) => {
    const good = files.filter((f) => TYPES.includes(f.type));
    let problem = good.length < files.length ? "Use JPG, PNG or WebP photos." : null, done = 0;
    setBusy(good.length);
    for (const f of good) { try { await upload(f, { kind: "product_photo", productId: photos.productId }); done++; } catch (e) { problem = (e as Error).message; } setBusy((n) => n - 1); }
    if (done) { router.refresh(); toast.good(done === 1 ? "Photo added" : `${done} photos added`); }
    if (problem) toast.bad(problem);
  };
  const button = <button type="button" disabled={busy > 0} onClick={() => picker.current?.click()} className="rounded-[4px] font-[580] text-accent-ink underline decoration-accent-line underline-offset-[3px] hover:decoration-accent-ink disabled:no-underline">{busy ? `Adding ${plural(busy, "photo")}` : "Add photos"}</button>;

  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); if (!busy) void add([...e.dataTransfer.files]); }}
      className={cn("rounded-media", over && "bg-accent-soft outline-2 outline-offset-4 outline-accent-line", className)}
    >
      <div aria-live="polite">
        {photos.state === "ready" ? (
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
            <ul className="flex gap-1.5">
              {pictures.map((p) => <li key={p.id} className="size-14 overflow-hidden rounded-media bg-sunken"><img src={p.url} alt={`${name}, your own photo`} className="size-full object-cover" /></li>)}
              <li><button type="button" aria-label="Add photos" disabled={busy > 0} onClick={() => picker.current?.click()} className={cn("flex size-14 items-center justify-center rounded-media text-ink-2 shadow-[inset_0_0_0_1.5px_var(--line-strong)] hover:text-ink hover:shadow-[inset_0_0_0_1.5px_var(--edge)]", busy > 0 && "animate-breathe")}><PlusIcon className="size-4" weight="bold" /></button></li>
            </ul>
            <p className="type-note">{pictures.length === 1 ? "The ads show your product from this photo." : "The ads show your product from these photos."}</p>
          </div>
        ) : reading ? (
          <p className="flex items-baseline gap-2.5"><WorkingMark className="shrink-0 text-[13px] text-accent-ink" /><span>{photos.website ? `Getting photos of ${name} from your website` : `Looking for photos of ${name}`}</span></p>
        ) : (
          <p className="flex gap-2.5 text-ink"><ToneShape tone="warn" className="mt-[5px]" /><span className="max-w-reading">We found no photo of {name}, so the ads will not show it. {button}<span className="max-md:hidden"> or drop them here.</span></span></p>
        )}
      </div>
      <input ref={picker} type="file" multiple hidden accept={TYPES.join(",")} onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; if (f.length) void add(f); }} />
    </div>
  );
}
