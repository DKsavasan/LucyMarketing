"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { PlusIcon } from "@phosphor-icons/react/dist/ssr/Plus";
import { XIcon } from "@phosphor-icons/react/dist/ssr/X";
import { Button, cn, Field, Input, Lineup, LINEUP_ORDER, Textarea, toast, type LineupFrame } from "@marketone/ui";
import { describeBrand, readDescription } from "@/server/brand/actions.ts";
import type { BrandView } from "@/server/brand/view.ts";
import { upload } from "../brand/look.tsx";
import { Body, Foot } from "./foot.tsx";
import { stepHref } from "./steps.ts";

const MOST = LINEUP_ORDER.length, TYPES = ["image/png", "image/jpeg", "image/webp"];
type Photo = { file: File; url: string };

/** For people who sell through a shop page, a booking page or a profile: their own words and photos, and the same brand card comes out. */
export function Told({ known, onWebsite }: { known: BrandView | null; onWebsite: () => void }) {
  const router = useRouter();
  const [v, setV] = useState({ name: known?.described?.name ?? "", offer: known?.described?.offer ?? "", link: known?.url?.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "") ?? "" });
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [photoNote, setPhotoNote] = useState<string | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [moving, move] = useTransition();
  const picker = useRef<HTMLInputElement>(null), made = useRef<Photo[]>([]);
  useEffect(() => () => made.current.forEach((p) => URL.revokeObjectURL(p.url)), []);

  const had = (known?.photos ?? []).slice(0, MOST), room = MOST - had.length, working = step !== null || moving;
  const set = (key: keyof typeof v) => (e: { target: { value: string } }) => { setV({ ...v, [key]: e.target.value }); if (error?.field === key) setError(null); };
  const wrong = (key: string) => (error?.field === key ? error.message : undefined);
  const add = (files: File[]) => {
    const good = files.filter((f) => TYPES.includes(f.type)), taken = good.slice(0, room - photos.length).map((file) => ({ file, url: URL.createObjectURL(file) }));
    made.current.push(...taken);
    setPhotos([...photos, ...taken]);
    setPhotoNote(good.length < files.length ? "Use JPG, PNG or WebP photos." : good.length > taken.length ? `${MOST} photos is the most. You can add more later.` : null);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (working) return;
    for (const [field, message] of [["name", "What should we call you?"], ["offer", "Say what you offer in a sentence or two."], ["link", "Add the link people should go to."]] as const) if (!v[field].trim()) return setError({ field, message });
    setError(null); setStep("Saving");
    const r = await describeBrand({ name: v.name.trim(), offer: v.offer.trim(), link: v.link.trim(), photos: photos.length });
    if (!r.ok) { setStep(null); return setError(r.error); }
    if (!r.data.started) {
      let missed: string | null = null, n = 0;
      for (const [i, p] of photos.entries()) {
        setStep(photos.length > 1 ? `Adding photo ${i + 1} of ${photos.length}` : "Adding your photo");
        try { await upload(p.file, { kind: "photo" }); } catch (x) { missed = (x as Error).message; n++; }
      }
      if (missed) toast.bad(`${n === 1 ? "One photo was" : `${n} photos were`} not added. ${missed}`);
      const begun = await readDescription({});
      if (!begun.ok) { setStep(null); setPhotos([]); return setError(begun.error); }
    }
    setStep(null);
    move(() => router.push(stepHref("card")));
  };

  const frames = LINEUP_ORDER.map((aspect, i): LineupFrame => {
    const before = had[i], mine = photos[i - had.length];
    if (before) return { id: before.id, aspect, src: before.url, alt: before.description ?? "A photo you added" };
    if (mine) return { id: mine.url, aspect, element: <Taken url={mine.url} />, alt: `Remove photo ${i + 1}`, onSelect: working ? undefined : () => { setPhotos(photos.filter((p) => p !== mine)); setPhotoNote(null); } };
    const next = i === had.length + photos.length;
    return { id: `empty-${i}`, aspect, element: <Empty next={next} />, alt: "Add photos", onSelect: working ? undefined : () => picker.current?.click() };
  });

  return (
    <form onSubmit={submit} noValidate className="flex flex-1 flex-col">
      <Body className="pb-12 pt-[clamp(28px,8dvh,84px)]">
        <h1 className="type-verdict">Tell us what you do</h1>
        <p className="mt-3 text-lg text-ink-2">No website needed. Your own words are enough, and ads only say what you tell us.</p>
        <div className="mt-9 grid gap-x-16 gap-y-10 md:mt-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
          <div className="flex flex-col gap-6">
            <Field label="Your name, or what you call your work" error={wrong("name")}><Input autoFocus autoComplete="organization" maxLength={80} value={v.name} disabled={working} placeholder="Bea's Bread Club" onChange={set("name")} /></Field>
            <Field label="What do you offer?" hint="One or two sentences. Add a price if you have one." error={wrong("offer")}><Textarea rows={4} maxLength={600} value={v.offer} disabled={working} placeholder="Sourdough classes for beginners in my kitchen in Leeds. Three hours, six people, £45 each, and everyone takes a loaf home." onChange={set("offer")} /></Field>
            <Field label="Where should people go?" hint="A shop, booking or profile page that anyone can open." error={wrong("link")}><Input type="text" inputMode="url" autoCapitalize="none" spellCheck={false} maxLength={500} value={v.link} disabled={working} placeholder="instagram.com/yourname" onChange={set("link")} /></Field>
            {error && !error.field && <p role="alert" className="rounded-control bg-bad-soft px-4 py-3 text-bad-ink">{error.message}</p>}
          </div>
          <div className="min-w-0 self-end" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (!working) add([...e.dataTransfer.files]); }}>
            <Lineup frames={frames} height={250} minHeight={84} gap={12} label="Your photos" />
            <p className="mt-3.5" aria-live="polite"><span className="type-label">Your photos</span> <span className={cn(photoNote ? "text-bad-ink" : "text-ink-2")}>{photoNote ?? (had.length + photos.length ? `${had.length + photos.length} of ${MOST}. Ads are made from these.` : "Up to five, if you have them. Ads look most like you with your own.")}</span></p>
            <input ref={picker} type="file" multiple hidden accept={TYPES.join(",")} onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; if (f.length) add(f); }} />
          </div>
        </div>
        <Button type="button" variant="quiet" className="mt-8 w-full md:hidden" disabled={working} onClick={onWebsite}>I have a website</Button>
      </Body>
      <Foot
        action={<Button type="submit" variant="primary" size="lg" loading={working} loadingLabel={step ?? "Opening your brand"}>Make my brand card</Button>}
        secondary={<Button type="button" variant="ghost" size="lg" className="max-md:hidden" disabled={working} onClick={onWebsite}>I have a website</Button>}
      />
    </form>
  );
}

const Taken = ({ url }: { url: string }) => (
  <>
    <img src={url} alt="" className="size-full object-cover" />
    <span aria-hidden className="absolute right-1.5 top-1.5 flex size-6 items-center justify-center rounded-chip bg-ink text-[12px] text-ground"><XIcon weight="bold" /></span>
  </>
);
const Empty = ({ next }: { next: boolean }) => (
  <span className="absolute inset-0 flex items-center justify-center bg-[color-mix(in_oklab,var(--accent-soft)_55%,var(--ground))] text-accent-ink shadow-[inset_0_0_0_1.5px_var(--accent-line)]">{next && <PlusIcon aria-hidden className="size-6" weight="bold" />}</span>
);
