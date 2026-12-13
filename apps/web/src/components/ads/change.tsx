"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Row } from "@marketone/core/db";
import { Button, cn, Field, Textarea, toast, ToneShape, WorkingMark } from "@marketone/ui";
import { useRealtimeRows } from "@/lib/realtime.ts";
import { routes } from "@/lib/routes.ts";
import { editAd } from "@/server/generation/actions.ts";
import { partName, type Change } from "./changed.ts";
import { OFFLINE } from "./words.ts";

type Event = Row<"progress_events">;
const TRY = ["Friendlier", "Shorter text", "Lead with the price", "Calmer picture"];
/** A change that has said nothing for this long has stopped. */
const STALE = 10 * 60_000;

const detail = (e: Event | undefined, name: string): string | null => { const d = e?.detail; const v = d && typeof d === "object" && !Array.isArray(d) ? d[name] : null; return typeof v === "string" ? v : null; };

export interface ChangeState {
  lines: Event[]; end: Event | undefined; busy: boolean; asked: string | null;
  /** The part being worked on right now, so the preview can show where. */
  part: "words" | "picture" | "film" | null;
  /** When the work on it began. */
  since: number;
  ask: (instruction: string) => Promise<boolean>; clear: () => void;
}

/** One request at a time: sends it, follows its progress lines, and moves to the new version when there is one. */
export function useChange(adId: string, campaignId: string, events: Event[]): ChangeState {
  const router = useRouter();
  const { rows } = useRealtimeRows({ table: "progress_events", filter: { column: "subject_id", value: adId }, initial: events, order: { column: "id", ascending: true }, pollMs: 1500 });
  const last = rows.at(-1), running = last && last.status !== "done" && last.status !== "failed" && Date.now() - Date.parse(last.created_at) < STALE ? detail(last, "key") : null;
  const [asked, setAsked] = useState<{ key: string | null; words: string } | null>(null);
  // A change that was on its way when the page opened is followed to its answer too
  const [followed, setFollowed] = useState(running);
  if (running && running !== followed) setFollowed(running);
  const key = asked ? asked.key : followed;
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

  const ask = async (instruction: string): Promise<boolean> => {
    const words = instruction.trim();
    if (words.length < 2 || busy) return false;
    setAsked({ key: null, words });
    const result = await editAd({ adId, instruction: words }).catch(() => null);
    if (!result?.ok) { setAsked(null); toast.bad(result ? result.error.message : OFFLINE); return false; }
    setAsked({ key: result.data.key, words });
    return true;
  };
  const now = lines.at(-1)?.step, begun = key ? rows.find((e) => detail(e, "key") === key) : undefined;
  return { lines, end, busy, asked: asked?.words ?? null, since: begun ? Date.parse(begun.created_at) : 0, part: !busy ? null : now === "film" ? "film" : now === "picture" ? "picture" : "words", ask, clear: () => { setAsked(null); setFollowed(null); } };
}

/** One box for any change. The work shows line by line under it, and what changed can be taken back. */
export function AskForChange({ change, changed, cards, making, isLive, onUndo, undoing }: { change: ChangeState; changed: Change | null; /** How many cards of its own the ad has. */ cards: number; making: boolean; isLive: boolean; onUndo: (() => void) | null; undoing: boolean }) {
  const { lines, end, busy, asked } = change, off = busy || making, [text, setText] = useState("");
  // The answer can be here a moment before the page has read the new words
  const mine = changed !== null && Date.parse(changed.at) >= change.since ? changed : null;
  const send = async () => { const words = text; if (words.trim().length < 2 || off) return; setText(""); if (!(await change.ask(words))) setText(words); };
  return (
    <section aria-label="Ask for a change">
      <form onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <Field label="Ask for a change" hint={isLive ? "This ad was published, so your change becomes a new version to approve." : undefined}>
          <Textarea rows={2} maxRows={6} value={text} disabled={off} maxLength={600} placeholder="Make it warmer, and show the product closer"
            onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }} />
        </Field>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {TRY.map((t) => <button key={t} type="button" disabled={off} onClick={() => setText(t)} className="rounded-full border border-line-strong px-2.5 py-1 text-sm text-ink-2 transition-colors duration-140 hover:border-ink hover:text-ink disabled:opacity-50">{t}</button>)}
          <Button type="submit" className="ml-auto" loading={busy} loadingLabel="Changing it" disabled={making || text.trim().length < 2}>Change it</Button>
        </div>
      </form>
      {(busy || end) && (
        <div aria-live="polite" className="mt-4 rounded-control bg-sunken px-4 py-3.5">
          {asked && <p className="type-note mb-2 text-ink-2">You asked: “{asked}”</p>}
          <ul className="flex flex-col gap-2">
            {lines.length === 0 && <Line state="running" label="Getting started" />}
            {lines.filter((e) => e !== end && !(end && e.step === "edit")).map((e) => <Line key={e.step} state={end?.status === "failed" ? "tried" : end || e.status === "done" || e.status === "info" ? "done" : "running"} label={e.label} />)}
            {end && <Line state={end.status === "failed" ? "failed" : "result"} label={end.label} />}
          </ul>
          {end?.status === "done" && mine && mine.words.length > 0 && (
            <dl className="mt-3 flex flex-col gap-2 border-t border-line pt-3">
              {mine.words.slice(0, 4).map((w) => <div key={w.path}><dt className="type-note text-ink-2">{partName(w.path, cards)}</dt><dd className="m-0"><mark className="rounded-[4px] bg-accent-soft px-1 text-ink">{w.after || "Removed"}</mark>{w.before && <del className="type-note ml-2 text-ink-2 decoration-ink-3">{w.before}</del>}</dd></div>)}
            </dl>
          )}
          {end?.status === "done" && mine && onUndo && <Button size="sm" className="mt-3" loading={undoing} onClick={onUndo}>Undo this change</Button>}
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
