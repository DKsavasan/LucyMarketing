"use client";
import Link from "next/link";
import { cn, Tooltip } from "@marketone/ui";
import type { LessonCard, Proof } from "@/server/learning/loaders.ts";
import { againstOthers } from "./words.ts";

interface AdProof { id: string; hook: string; imageUrl: string | null; href: string | null; side: "with" | "without"; index: number; runs: { platform: string; cost: string | null }[] }

/** The same ad runs on several platforms. Here it stands once on each side, at its average height. */
function adsIn(proof: Proof[]): AdProof[] {
  const byAd = new Map<string, Proof[]>();
  for (const p of proof) byAd.set(`${p.side} ${p.adId}`, [...(byAd.get(`${p.side} ${p.adId}`) ?? []), p]);
  return [...byAd.values()].map((runs) => ({
    id: runs[0]!.adId, hook: runs[0]!.hook, imageUrl: runs[0]!.imageUrl, href: runs[0]!.href, side: runs[0]!.side,
    index: runs.reduce((s, r) => s + r.index, 0) / runs.length, runs: runs.map((r) => ({ platform: r.platformName, cost: r.cost })),
  })).sort((a, b) => b.index - a.index);
}

/** Sizes in pixels. The usual ad without it stands at `unit`; nothing grows past twice that. */
const SIZES = { lead: { unit: 96, max: 176, min: 26, width: "w-[max(56px,min(84px,9.5cqi))]", each: 4 }, row: { unit: 44, max: 84, min: 14, width: "w-9", each: 5 } };

/** The proof itself: each ad as tall as it did well, against the ads that did it differently. Their usual height is the line, so there is always one to compare with. */
export function ProofLine({ lesson, size, off }: { lesson: Pick<LessonCard, "proof" | "usual" | "sides">; size: keyof typeof SIZES; off?: boolean }) {
  const s = SIZES[size], names = lesson.sides, ads = adsIn(lesson.proof).map((a) => ({ ...a, index: a.index / lesson.usual })), lead = size === "lead";
  const sides = (["with", "without"] as const).map((side) => ({ side, ads: ads.filter((a) => a.side === side) })).filter((g) => g.ads.length);
  if (!sides.length) return null;
  const tallest = Math.max(1.12, ...ads.map((a) => a.index)), space = Math.min(s.max, tallest * s.unit) + (lead ? 12 : 2);
  return (
    <div className={cn("relative min-w-0 transition-opacity duration-220", lead && "[container-type:inline-size]", off && "opacity-45 grayscale")}>
      <div className="overflow-x-auto scrollbar-none"><div className={cn("relative flex w-max min-w-full", lead ? "gap-10 sm:gap-14" : "gap-5 pb-0.5")}>
        {sides.map((g) => (
          <div key={g.side}>
            <ul aria-label={`Ads: ${names[g.side]}`} className={cn("flex items-end", lead ? "gap-1.5 sm:gap-2" : "gap-1")} style={{ height: space }}>
              {g.ads.slice(0, s.each).map((a) => <li key={a.id}><Standing ad={a} height={Math.max(s.min, Math.min(s.max, a.index * s.unit))} width={s.width} lead={lead} others={names.without.toLowerCase()} /></li>)}
            </ul>
            {lead && <p aria-hidden className="type-note mt-3 text-ink-2">{names[g.side]}</p>}
          </div>
        ))}
        <span aria-hidden className="pointer-events-none absolute inset-x-0 border-t-2 border-ink" style={{ top: space }} />
        <span aria-hidden className="pointer-events-none absolute inset-x-0 border-t border-dashed border-ink-2" style={{ top: space - s.unit }} />
      </div></div>
      {lead && <p className="type-note flex items-center gap-2 text-ink-2 max-sm:mt-2 sm:absolute sm:bottom-0 sm:right-0"><span aria-hidden className="w-6 border-t border-dashed border-ink-2" />{names.without}, on average</p>}
    </div>
  );
}

function Standing({ ad, height, width, lead, others }: { ad: AdProof; height: number; width: string; lead: boolean; others: string }) {
  const dim = ad.side === "without", look = cn("relative block overflow-hidden rounded-t-media bg-accent-soft outline-offset-2 transition-[height] duration-420 ease-settle", width, dim && "opacity-60 hover:opacity-100 focus-visible:opacity-100", !ad.imageUrl && (dim ? "bg-ink/12" : "brand-fill"));
  const inside = <>{ad.imageUrl && <img src={ad.imageUrl} alt="" className="absolute inset-0 size-full object-cover" />}<span className="sr-only">{ad.hook.replace(/[.!?]+$/, "")}. {againstOthers(ad.index, others)}</span></>;
  const about = (
    <span className="block max-w-60">
      <span className="block font-[600]">{ad.hook}</span>
      <span className="block">{againstOthers(ad.index, others)}</span>
      {ad.runs.some((r) => r.cost) && <span className="mt-1 block opacity-80">{ad.runs.filter((r) => r.cost).map((r) => `${r.cost} on ${r.platform}`).join(", ")} for each result</span>}
    </span>
  );
  return (
    <Tooltip content={about} side={lead ? "top" : "bottom"}>
      {ad.href ? <Link href={ad.href} className={look} style={{ height }}>{inside}</Link> : <span tabIndex={0} className={look} style={{ height }}>{inside}</span>}
    </Tooltip>
  );
}
