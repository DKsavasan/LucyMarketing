"use client";
import { useState, type ReactNode } from "react";
import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/ssr/ArrowsClockwise";
import { WarningIcon } from "@phosphor-icons/react/dist/ssr/Warning";
import { Button, cn, PlatformMark, Popover, toast, Unsettled, useDates } from "@marketone/ui";
import type { Freshness } from "@/server/results/types.ts";
import { refreshNumbers } from "@/server/results/actions.ts";

const ago = (m: number) => (m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} ${Math.round(m / 60) === 1 ? "hour" : "hours"} ago` : `${Math.round(m / 1440)} days ago`);

/** How fresh the numbers are, in one quiet line. The details per platform are a tap away. */
export function Updated({ lead, freshness, firstOpenDay, campaignId, className }: { lead: ReactNode; freshness: Freshness[]; firstOpenDay: string | null; campaignId: string | null; className?: string }) {
  const [busy, setBusy] = useState(false), dates = useDates();
  const known = freshness.filter((f) => f.minutesAgo !== null), broken = freshness.filter((f) => f.problem);
  const oldest = known.length ? Math.max(...known.map((f) => f.minutesAgo!)) : null;

  const refresh = async () => {
    setBusy(true);
    const r = await refreshNumbers({ campaignId });
    setBusy(false);
    if (r.ok) toast.show("Asking the platforms for new numbers", { description: "They appear here as they come in." });
    else toast.bad(r.error.message);
  };

  return (
    <div className={cn("flex flex-wrap items-center gap-x-5 gap-y-1 text-ink-2", className)}>
      <span className="inline-flex items-center gap-2.5">{lead}</span>
      {freshness.length > 0 && <Popover
        aria-label="When each platform last updated" className="w-[min(420px,calc(100vw-24px))]"
        trigger={
          <button type="button" className="-mx-1 inline-flex items-center gap-1.5 rounded-[5px] px-1 py-0.5 underline decoration-line-strong decoration-1 underline-offset-4 hover:text-ink hover:decoration-ink-3">
            {broken.length > 0 && <WarningIcon aria-hidden weight="fill" className="size-4 text-warn" />}
            {broken.length ? `${broken.map((f) => f.name).join(" and ")} did not update` : oldest === null ? "No numbers in yet" : `Updated ${ago(oldest)}`}
          </button>
        }
      >
        <ul className="flex flex-col gap-3.5">
          {freshness.map((f) => (
            <li key={f.platform} className="flex gap-3">
              <PlatformMark platform={f.platform} size={20} decorative className="mt-0.5" />
              <div className="type-note min-w-0 text-ink-2">
                {f.text}
                {f.problem && <p className="mt-1 text-warn-ink">{f.problem}</p>}
              </div>
            </li>
          ))}
        </ul>
        <Button size="sm" className="mt-4" loading={busy} loadingLabel="Asking" icon={<ArrowsClockwiseIcon aria-hidden className="size-4" />} onClick={() => void refresh()}>Update now</Button>
      </Popover>}
      {firstOpenDay && <span className="inline-flex items-center"><Unsettled title="These numbers can still change" /><span className="ml-1.5">Results since {dates.day(firstOpenDay)} can still change</span></span>}
    </div>
  );
}
