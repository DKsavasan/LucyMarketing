"use client";
import { useEffect, useState } from "react";
import { CheckIcon } from "@phosphor-icons/react/dist/ssr/Check";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/ssr/MagnifyingGlass";
import { XIcon } from "@phosphor-icons/react/dist/ssr/X";
import { Button, cn, IconButton, Input, Sheet, Skeleton, WorkingMark } from "@marketone/ui";
import type { CreativeSettings } from "@marketone/core";
import { saveMoodboard, searchMoodboard, type MoodboardPick } from "@/server/brand/actions.ts";
import { useEditing } from "./edit.tsx";
import { useSave } from "./hooks.ts";
import { count } from "./words.ts";

type Pick = CreativeSettings["moodboard"][number];
const MOST = 12;

/** Ads the person likes the look of. We keep what makes each one work in words, never the picture. */
export function Moodboard({ picks }: { picks: Pick[] }) {
  const { canEdit } = useEditing();
  const { tell } = useSave();
  const [open, setOpen] = useState(false);
  const drop = (id: string) => void tell(saveMoodboard({ picks: picks.filter((p) => p.referenceId !== id) }), "Removed from your mood board");
  return (
    <div className="pt-5">
      {picks.length === 0 ? <p className="max-w-reading text-ink-2">Pick a few ads whose look you like. Yours will lean that way, without copying anything from them.</p> : (
        <ul className="grid gap-x-10 md:grid-cols-2">
          {picks.map((p) => (
            <li key={p.referenceId} className="group/pick flex items-start gap-3 border-b border-line py-3.5">
              <div className="min-w-0 flex-1"><p className="font-[580]">{p.title}</p><p className="type-note mt-0.5 line-clamp-3 text-ink-2">{p.summary}</p></div>
              {canEdit && <IconButton size="sm" label={`Remove ${p.title}`} onClick={() => drop(p.referenceId)} className="-mr-1.5 opacity-60 group-hover/pick:opacity-100"><XIcon /></IconButton>}
            </li>
          ))}
        </ul>
      )}
      {canEdit && <Button className="mt-5" onClick={() => setOpen(true)}>{picks.length ? "Find more" : "Find ads you like"}</Button>}
      {open && <Finder picks={picks} onClose={() => setOpen(false)} />}
    </div>
  );
}

function Finder({ picks, onClose }: { picks: Pick[]; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<MoodboardPick[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  const [chosen, setChosen] = useState<Pick[]>(picks);
  const [busy, setBusy] = useState(false);
  const { tell } = useSave();
  const look = async (o: { query?: string; likeId?: string }) => {
    setLooking(true); setError(null);
    const r = await searchMoodboard(o);
    setLooking(false);
    if (r.ok) setFound(r.data.picks); else setError(r.error.message);
  };
  useEffect(() => { void look({}); }, []);
  const toggle = (p: MoodboardPick) => setChosen((now) => now.some((c) => c.referenceId === p.id) ? now.filter((c) => c.referenceId !== p.id) : now.length >= MOST ? now : [...now, { referenceId: p.id, title: p.title.slice(0, 200), summary: p.summary.slice(0, 1200) }]);
  const save = async () => { setBusy(true); const r = await tell(saveMoodboard({ picks: chosen }), "Mood board saved"); setBusy(false); if (r) onClose(); };
  return (
    <Sheet open size="lg" onOpenChange={(o) => { if (!o) onClose(); }} title="Find ads you like" description="Tap the ones that feel right. These are for looking at only and never appear in your ads."
      footer={<><span className="type-note mr-auto text-ink-2">{chosen.length >= MOST ? `${MOST} picked, which is the most you can keep` : `${chosen.length} picked`}</span><Button variant="primary" size="lg" loading={busy} onClick={() => void save()}>Save mood board</Button></>}>
      <form onSubmit={(e) => { e.preventDefault(); void look({ query: query.trim() }); }} className="sticky top-0 z-10 bg-raised pb-4 pt-1"><Input aria-label="Search ads" placeholder="Try: warm kitchen photo, big type, hand drawn" value={query} onChange={(e) => setQuery(e.target.value)} before={looking ? <WorkingMark className="text-[13px]" /> : <MagnifyingGlassIcon />} /></form>
      {error && <p role="alert" className="rounded-control bg-bad-soft px-3.5 py-3 text-bad-ink">{error}</p>}
      {!found && !error && <div className="columns-2 gap-3 sm:columns-3">{[220, 160, 190, 240, 170, 210].map((h) => <Skeleton key={h} className="mb-3 w-full rounded-media" style={{ height: h }} />)}</div>}
      {found?.length === 0 && <p className="text-ink-2">Nothing matched. Try fewer or plainer words.</p>}
      <ul className={cn("columns-2 gap-3 sm:columns-3", looking && "opacity-50")}>
        {found?.map((p) => {
          const on = chosen.some((c) => c.referenceId === p.id);
          return (
            <li key={p.id} className="mb-3 break-inside-avoid">
              <button type="button" aria-pressed={on} onClick={() => toggle(p)} className="relative block w-full overflow-hidden rounded-media bg-sunken text-left">
                {p.imageUrl ? <img src={p.imageUrl} alt={p.title} loading="lazy" referrerPolicy="no-referrer" className="block w-full" /> : <span className="block p-3"><span className="block font-[580]">{p.title}</span><span className="type-note mt-1 line-clamp-6 text-ink-2">{p.summary}</span></span>}
                <span aria-hidden className={cn("absolute inset-0 rounded-media", on ? "shadow-[inset_0_0_0_3px_var(--accent-ink),inset_0_0_0_5px_var(--raised)]" : "shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--ink)_14%,transparent)]")} />
                {on && <span aria-hidden className="absolute right-2 top-2 flex size-6 items-center justify-center rounded-chip bg-accent text-sm text-on-accent"><CheckIcon weight="bold" /></span>}
              </button>
              <button type="button" onClick={() => void look({ likeId: p.id })} className="type-note mt-1 text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-ink">More like this</button>
            </li>
          );
        })}
      </ul>
      <p className="sr-only" aria-live="polite">{found ? count(found.length, "ad") : ""}</p>
    </Sheet>
  );
}
