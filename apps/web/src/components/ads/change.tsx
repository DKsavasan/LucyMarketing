"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Row } from "@marketone/core/db";
import { Button, cn, Field, Textarea, toast, ToneShape, WorkingMark } from "@marketone/ui";
import { useRealtimeRows } from "@/lib/realtime.ts";
import { routes } from "@/lib/routes.ts";
import { editAd } from "@/server/generation/actions.ts";
import { OFFLINE } from "./words.ts";

type Event = Row<"progress_events">;
const TRY = ["Warmer and friendlier", "Shorter text", "Lead with the price", "A calmer picture"];
/** A change that has said nothing for this long has stopped. */
const STALE = 10 * 60_000;

const detail = (e: Event | undefined, name: string): string | null => { const d = e?.detail; const v = d && typeof d === "object" && !Array.isArray(d) ? d[name] : null; return typeof v === "string" ? v : null; };

/** One box for any change. The work shows line by line under it, and the ad updates when it is done. */
export function AskForChange({ adId, campaignId, events, making, isLive }: { adId: string; campaignId: string; events: Event[]; making: boolean; isLive: boolean }) {
  const router = useRouter();
  const { rows } = useRealtimeRows({ table: "progress_events", filter: { column: "subject_id", value: adId }, initial: events, order: { column: "id", ascending: true }, pollMs: 1500 });
  const last = rows.at(-1), running = last && last.status !== "done" && last.status !== "failed" && Date.now() - Date.parse(last.created_at) < STALE ? detail(last, "key") : null;
  const [text, setText] = useState("");
  const [asked, setAsked] = useState<{ key: string | null; words: string } | null>(null);
  const key = asked ? asked.key : running;

  // One line per step, newest words last. The final line is the answer
  const lines = useMemo(() => {
    const latest = new Map<string, Event>();
    if (key) for (const e of rows) if (detail(e, "key") === key) { latest.delete(e.step); latest.set(e.step, e); }
    return [...latest.values()];
  }, [rows, key]);
  const end = lines.find((e) => e.step === "edit" && (e.status === "done" || e.status === "failed")), busy = (asked !== null || running !== null) && !end;

  const answered = useRef<number | null>(null);
  useEffect(() => {
    if (!end || answered.current === end.id) return;
    answered.current = end.id;
    const next = detail(end, "adId");
    if (end.status === "done" && next && next !== adId) router.push(routes.ad(campaignId, next)); else router.refresh();
  }, [end, adId, campaignId, router]);
  // Pictures change halfway, so the preview follows along
  const seen = lines.length;
  useEffect(() => { if (seen > 1) router.refresh(); }, [seen, router]);

  const ask = async (instruction: string) => {
    const words = instruction.trim();
    if (words.length < 2 || busy) return;
    setAsked({ key: null, words });
    const result = await editAd({ adId, instruction: words }).catch(() => null);
    if (!result?.ok) { setAsked(null); setText(words); toast.bad(result ? result.error.message : OFFLINE); return; }
    setAsked({ key: result.data.key, words });
    setText("");
  };

  return (
    <section aria-label="Ask for a change">
      <form onSubmit={(e) => { e.preventDefault(); void ask(text); }}>
        <Field label="Ask for a change" hint={isLive ? "This ad is running, so your change becomes a new version to approve." : undefined}>
          <Textarea rows={2} maxRows={6} value={text} disabled={busy || making} maxLength={600} placeholder="Make it warmer, and show the product closer"
            onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void ask(text); } }} />
        </Field>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {TRY.map((t) => <button key={t} type="button" disabled={busy || making} onClick={() => setText(t)} className="rounded-full border border-line-strong px-2.5 py-1 text-sm text-ink-2 hover:border-ink hover:text-ink disabled:opacity-50">{t}</button>)}
          <Button type="submit" className="ml-auto" loading={busy} loadingLabel="Changing it" disabled={making || text.trim().length < 2}>Change it</Button>
        </div>
      </form>
      {(busy || end) && (
        <div aria-live="polite" className="mt-4 border-t border-line pt-4">
          {asked && <p className="type-note mb-2.5 text-ink-2">You asked: “{asked.words}”</p>}
          <ul className="flex flex-col gap-2.5">
            {lines.length === 0 && <Line state="running" label="Getting started" />}
            {lines.filter((e) => e !== end && !(end && e.step === "edit")).map((e) => <Line key={e.step} state={end?.status === "failed" ? "tried" : end || e.status === "done" || e.status === "info" ? "done" : "running"} label={e.label} />)}
            {end && <Line state={end.status === "failed" ? "failed" : "result"} label={end.label} />}
          </ul>
        </div>
      )}
    </section>
  );
}

function Line({ state, label }: { state: "running" | "done" | "tried" | "failed" | "result"; label: string }) {
  return (
    <li className="flex animate-fade-in items-start gap-3">
      <span className="flex h-[22px] w-5 shrink-0 items-center justify-center">{state === "running" ? <WorkingMark className="text-[14px] text-accent-ink" /> : <ToneShape tone={state === "failed" ? "warn" : state === "tried" ? "neutral" : "good"} />}</span>
      <span className={cn(state === "done" || state === "tried" ? "text-ink-2" : "font-[580]")}>{label}</span>
    </li>
  );
}
