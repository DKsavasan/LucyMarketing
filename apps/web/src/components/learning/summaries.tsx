"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CaretDownIcon } from "@phosphor-icons/react/dist/ssr/CaretDown";
import { Button, cn, money, toast } from "@marketone/ui";
import { requestDigest } from "@/server/learning/actions.ts";
import type { DigestCard } from "@/server/learning/loaders.ts";
import { shortDay } from "./words.ts";

const stamp = (list: DigestCard[]) => JSON.stringify(list.map((d) => [d.id, d.verdict, d.period.until]));

/** What Lucy learned each week. The newest is open, older ones fold away. */
export function Summaries({ digests, canEdit, weekly, hasAds }: { digests: DigestCard[]; canEdit: boolean; weekly: boolean; hasAds: boolean }) {
  const router = useRouter(), [waiting, setWaiting] = useState(false), before = useRef("");
  const now = stamp(digests);
  useEffect(() => {
    if (!waiting) return;
    if (before.current !== now) { setWaiting(false); toast.good("Your summary is ready", { id: "digest" }); return; }
    const poll = setInterval(() => router.refresh(), 3000), stop = setTimeout(() => { setWaiting(false); toast.show("Your summary is still being written. It will show up here when it is done.", { id: "digest" }); }, 90_000);
    return () => { clearInterval(poll); clearTimeout(stop); };
  }, [waiting, now, router]);
  const write = async () => {
    before.current = now; setWaiting(true);
    try { const r = await requestDigest({}); if (!r.ok) { setWaiting(false); toast.bad(r.error.message, { id: "digest" }); } } catch { setWaiting(false); toast.bad("That did not go through. Check your connection and try again.", { id: "digest" }); }
  };
  if (!digests.length && !hasAds) return null;
  return (
    <section aria-labelledby="weekly">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div>
          <h2 id="weekly" className="type-heading">Week by week</h2>
          {!digests.length && <p className="mt-1.5 text-ink-2">{weekly ? "A short summary arrives every Monday, with a next campaign already drafted." : "Weekly summaries are switched off in settings. You can still ask for one."}</p>}
        </div>
        {canEdit && <Button loading={waiting} loadingLabel="Writing it now" onClick={() => void write()}>Sum up the last seven days</Button>}
      </div>
      {digests.length > 0 && <div className="mt-5 border-b border-line">{digests.map((d, n) => <Week key={d.id} digest={d} open={n === 0} />)}</div>}
    </section>
  );
}

function Week({ digest: d, open: first }: { digest: DigestCard; open: boolean }) {
  const [open, setOpen] = useState(first);
  return (
    <div className="border-t border-line">
      <h3>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-4 py-4 text-left">
          <span className="type-note w-28 shrink-0 text-ink-2 max-sm:w-20">{shortDay(d.period.since)} to {shortDay(d.period.until)}</span>
          <span className={cn("min-w-0 flex-1 font-[600]", !open && "truncate")}>{d.subject}</span>
          <CaretDownIcon aria-hidden className={cn("shrink-0 text-ink-2 transition-transform duration-220", open && "rotate-180")} />
        </button>
      </h3>
      {open && (
        <div className="grid gap-x-14 gap-y-6 pb-7 sm:pl-32 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <div className="max-w-reading">
            <p>{d.verdict}</p>
            {d.learned.length > 0 && <ul className="mt-4 flex flex-col gap-3">{d.learned.map((l, n) => <li key={n}><p className="font-[580]">{l.lesson}</p><p className="type-note text-ink-2">{l.evidence}</p></li>)}</ul>}
            {d.watch && <p className="mt-4 text-ink-2">Keep an eye on this: {d.watch}</p>}
          </div>
          <div>
            <p className="type-note text-ink-2">Spent that week</p>
            <p className="type-subheading">{money(d.numbers.spend, d.numbers.currency)}{d.numbers.previousSpend > 0 && <span className="type-note ml-2 text-ink-2">{money(d.numbers.previousSpend, d.numbers.currency)} the week before</span>}</p>
            <p className="type-note mt-5 text-ink-2">Suggested next</p>
            <p className="font-[580]">{d.nextCampaign.sentence}</p>
            <p className="type-note mt-0.5 text-ink-2">{d.nextCampaign.why}</p>
            {d.draft && <Button asChild size="sm" className="mt-3"><Link href={d.draft.href}>Open the draft</Link></Button>}
          </div>
        </div>
      )}
    </div>
  );
}
