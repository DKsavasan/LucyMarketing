"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { Row } from "@marketone/core/db";
import { Button, cn, DemoBadge, toast, WorkingMark } from "@marketone/ui";
import { useRealtimeRows } from "@/lib/realtime.ts";
import { seeNextDays } from "@/server/demo/actions.ts";
import type { AheadOffer } from "@/server/demo/ahead.ts";

const NOTES: Row<"progress_events">[] = [];
/** A start nobody has picked up after this long is called out. */
const SLOW_MS = 25_000;
const STEPS = [{ days: 3, label: "See the next 3 days" }, { days: 7, label: "See the next week" }] as const;

/** Sample accounts have no real days to wait for. `panel` stands where the first numbers are missing, `line` is the quiet one under the dates. */
export function Ahead({ offer, look, className }: { offer: AheadOffer; look: "panel" | "line"; className?: string }) {
  const router = useRouter(), [asked, setAsked] = useState<{ days: number; sent: boolean } | null>(null), [slow, setSlow] = useState(false);
  const going = offer.state === "playing" || offer.state === "starting", busy = asked !== null || going, refresh = useCallback(() => router.refresh(), [router]);
  const { rows } = useRealtimeRows({ table: "progress_events", filter: { column: "subject_id", value: offer.workspaceId }, initial: NOTES, order: { column: "id", ascending: false }, limit: 5, pollMs: 2000, enabled: going });
  const note = rows.find((r) => r.step === "clock"), said = (note?.detail ?? {}) as { day?: number; days?: number };

  // What the server says wins as soon as it has been asked again
  useEffect(() => setAsked((a) => (a?.sent ? null : a)), [offer]);
  // The first day counted, and the end: both change what the server has to say. A job that went quiet says nothing, so the page is also read now and then
  const turn = going && note ? (note.status !== "running" ? `over ${note.id}` : offer.state === "starting" && (said.day ?? 0) > 0 ? "begun" : null) : null;
  useEffect(() => { if (turn) refresh(); }, [turn, refresh]);
  useEffect(() => {
    if (!going) return;
    const t = setInterval(() => { if (document.visibilityState === "visible") refresh(); }, 8000);
    return () => clearInterval(t);
  }, [going, refresh]);
  useEffect(() => {
    setSlow(false);
    if (offer.state !== "starting") return;
    const t = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(t);
  }, [offer.state]);

  const ask = async (days: 3 | 7) => {
    if (busy) return;
    setAsked({ days, sent: false });
    const r = await seeNextDays({ days }).catch(() => null);
    if (r?.ok) setAsked({ days, sent: true }); else { setAsked(null); toast.bad(r?.error.message ?? "That did not go through. Check your connection and try again.", { id: "ahead" }); }
    refresh();
  };

  const days = offer.days || asked?.days || 0, day = Math.min(days, offer.state === "playing" ? Math.max(offer.day, note?.status === "running" && said.days === offer.days ? (said.day ?? 0) : 0) : 0);
  const progress = busy && (
    <span role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <WorkingMark className="text-[13px] text-accent-ink" />
      <span className="tabular">{day > 0 ? `Day ${day} of ${days}` : `Getting ready to show ${days === 7 ? "the next week" : `the next ${days} days`}`}</span>
      {days > 0 && days <= 14 && <span aria-hidden className="flex gap-1">{Array.from({ length: days }, (_, n) => <span key={n} className={cn("h-1.5 w-4 rounded-[2px] transition-colors duration-220", n < day ? "bg-ink-2" : "bg-line-strong opacity-50")} />)}</span>}
    </span>
  );
  const trouble = slow ? "This is taking longer than it should. You can leave this page, the days go on without you." : offer.state === "failed" && !busy ? "The last try stopped early. Try it again." : offer.state === "far" ? "This demo is already a year ahead of today. It does not go further." : null;

  if (look === "line") {
    return (
      <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 text-ink-2", className)}>
        <DemoBadge title="Your ad accounts are samples, so days can go by faster here" />
        {progress || (offer.state !== "far" && STEPS.map((s) => <button key={s.days} type="button" onClick={() => void ask(s.days)} className="rounded-[5px] py-0.5 max-md:py-1.5 underline decoration-line-strong decoration-1 underline-offset-4 hover:text-ink hover:decoration-ink-3">{s.label}</button>))}
        {trouble && <span className="basis-full">{trouble}</span>}
      </div>
    );
  }
  return (
    <section aria-label="Look ahead in the demo" className={cn("max-w-[560px] rounded-panel bg-sunken px-5 py-5", className)}>
      <p className="flex items-center gap-2.5 font-[600]"><DemoBadge title="Your ad accounts are samples, so days can go by faster here" />You do not have to wait</p>
      <p className="mt-2 text-ink-2">Your ad accounts are samples, so the days can go by faster here. The numbers are simulated for the ads you published, and no money is spent.</p>
      <div className="mt-4 flex min-h-11 flex-wrap items-center gap-2.5">
        {progress || (offer.state !== "far" && STEPS.map((s, n) => <Button key={s.days} variant={n === 0 ? "primary" : "quiet"} onClick={() => void ask(s.days)}>{s.label}</Button>))}
      </div>
      {trouble && <p className="type-note mt-3 text-ink-2">{trouble}</p>}
    </section>
  );
}
