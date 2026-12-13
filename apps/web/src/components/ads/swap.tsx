"use client";
import type { ReactNode } from "react";
import { Button, Dialog, ToneShape } from "@marketone/ui";
import type { GalleryGroup } from "@/server/generation/loaders.ts";
import type { AdCard } from "@/server/generation/views.ts";
import type { Reaction } from "./load.ts";
import { FORMAT_WORDS, stillOf } from "./words.ts";

export type SwapWith = { runnerUpId: string } | { conceptId: string };

/** One ad in a list: its picture, its line, what is known about it, and what can be done. */
export function AdRow({ ad, note, reaction, action }: { ad: AdCard; note: ReactNode; reaction?: Reaction; action?: ReactNode }) {
  const still = stillOf(ad);
  return (
    <li className="flex items-center gap-4 border-t border-line py-3 first:border-t-0">
      <span className="flex h-[76px] w-[62px] shrink-0 items-center justify-center overflow-hidden rounded-media bg-sunken">
        {still ? <img src={still.src} alt="" className="size-full object-cover" /> : <span className="px-1 text-center text-xs text-ink-3">{FORMAT_WORDS[ad.format]}</span>}
      </span>
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 font-[580]">{ad.headline}</p>
        <p className="type-note mt-0.5 line-clamp-2 text-ink-2">{note}</p>
        {reaction && <p className="type-note mt-0.5 tabular text-ink-2">{reaction.score.toFixed(1)} of 5 with the audience</p>}
      </div>
      {action}
    </li>
  );
}

/** Picks what takes the place of one ad: a finished runner-up straight away, or an idea that still has to be made. */
export function SwapDialog({ ad, group, reactions, busy, onSwap, onClose }: { ad: AdCard | null; group: GalleryGroup | null; reactions: Record<string, Reaction>; busy: string | null; onSwap: (w: SwapWith) => void; onClose: () => void }) {
  const ideas = (group?.ideas ?? []).filter((i) => i.status !== "rejected").sort((a, b) => (reactions[b.id]?.score ?? 0) - (reactions[a.id]?.score ?? 0)).slice(0, 4);
  return (
    <Dialog open={ad !== null} onOpenChange={(open) => { if (!open) onClose(); }} title="Swap this ad" description={ad ? `Pick what runs instead of “${ad.headline}”. It stays here as a runner-up.` : undefined}>
      {group && group.runnerUps.length > 0 && (
        <section>
          <h3 className="type-subheading">Finished runners-up</h3>
          <ul className="mt-1">
            {group.runnerUps.map((r) => <AdRow key={r.id} ad={r} note={r.why[0] ?? FORMAT_WORDS[r.format]} reaction={reactions[r.id]} action={<Button size="sm" loading={busy === r.id} disabled={busy !== null} onClick={() => onSwap({ runnerUpId: r.id })}>Use this</Button>} />)}
          </ul>
        </section>
      )}
      {ideas.length > 0 && (
        <section className={group?.runnerUps.length ? "mt-6" : undefined}>
          <h3 className="type-subheading">Ideas that can still be made</h3>
          <p className="type-note text-ink-2">Making one takes a minute or two.</p>
          <ul className="mt-1">
            {ideas.map((i) => (
              <li key={i.id} className="flex items-center gap-4 border-t border-line py-3 first:border-t-0">
                <div className="min-w-0 flex-1">
                  <p className="font-[580]">{i.hook}</p>
                  <p className="type-note mt-0.5 line-clamp-2 text-ink-2">{FORMAT_WORDS[i.format]}. {i.offer}</p>
                  {reactions[i.id] && <p className="type-note mt-0.5 tabular text-ink-2">{reactions[i.id]!.score.toFixed(1)} of 5 with the audience</p>}
                </div>
                <Button size="sm" loading={busy === i.id} disabled={busy !== null} onClick={() => onSwap({ conceptId: i.id })}>Make this</Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {group && !group.runnerUps.length && !ideas.length && <p className="flex items-center gap-2 text-ink-2"><ToneShape tone="neutral" />There is nothing left to swap in. Open the ad and ask for a change instead.</p>}
    </Dialog>
  );
}
