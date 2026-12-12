"use client";
import { useState } from "react";
import { cn, Lineup, Skeleton } from "@marketone/ui";

/** The sentence just sent, so the next page opens with it already in place. */
const carried: { sentence: string | null } = { sentence: null };
export const carry = (sentence: string | null) => { carried.sentence = sentence; };

export function PlanLoading() {
  const [sentence] = useState(() => carried.sentence);
  if (sentence) return (
    <div role="status" aria-label="Starting your plan" className="flex flex-1 flex-col">
      <p className="type-subheading text-ink-2">Planning your campaign</p>
      <SentenceLine text={sentence} />
      <div className="mt-9 grid items-end gap-x-16 gap-y-10 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]"><span /><Lineup mode="loading" height={150} label="Making your plan" className="max-md:order-first" /></div>
    </div>
  );
  return (
    <div role="status" aria-label="Loading the plan" className="flex flex-1 flex-col">
      <Skeleton className="h-5 w-56" />
      <div className="mt-8 grid gap-x-14 gap-y-9 lg:grid-cols-[minmax(0,1fr)_328px]">
        <div className="flex flex-col gap-3"><Skeleton className="h-9 w-full" /><Skeleton className="h-9 w-11/12" /><Skeleton className="h-9 w-2/5" /></div>
        <div className="flex flex-col gap-3"><Skeleton className="h-4 w-28" /><Skeleton className="h-9 w-44" /><Skeleton className="h-3 w-full" /></div>
      </div>
      <Skeleton className="mt-16 h-5 w-40" />
      <div className="mt-5 grid gap-y-9 md:grid-cols-2">
        {[0, 1].map((i) => <div key={i}><div className="flex items-end gap-1.5 border-b-2 border-ink">{["h-28 w-16", "h-20 w-16", "h-[70px] w-[70px]"].map((s) => <Skeleton key={s} className={`${s} rounded-b-[3px] rounded-t-media`} />)}</div><Skeleton lines={3} className="mt-4 w-4/5" /></div>)}
      </div>
    </div>
  );
}

/** The sentence standing on its line, the same size and place on every page it passes through. */
export const SentenceLine = ({ text }: { text: string }) => <p className={cn("type-verdict mt-3 min-h-[1.1em] border-b-2 border-ink pb-4", text.length > 110 && "text-[clamp(22px,2.4vw,32px)] leading-[1.16]")}>{text}</p>;
