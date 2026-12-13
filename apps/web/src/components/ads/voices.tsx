"use client";
import { useState } from "react";
import { Button, Input, TwinQuote } from "@marketone/ui";
import { askTwin } from "@/server/generation/actions.ts";
import type { JudgeRound } from "@/server/generation/views.ts";
import { SimulatedBadge } from "./crowd.tsx";
import { OFFLINE } from "./words.ts";

/** "Priya, 34, Leeds" is shown as it is; an internal reference becomes a number. */
const personOf = (ref: string, i: number): string => (/[a-z]{3,}/i.test(ref) && /\s|,/.test(ref) ? ref : `Person ${i + 1}`);
const moodOf = (score: number | null) => (score === null ? undefined : score >= 4 ? { tone: "good" as const, label: "Would stop for it" } : score >= 3 ? { tone: "warn" as const, label: "Not sure" } : { tone: "bad" as const, label: "Would scroll past" });

/** A few people from the test, the keenest and the hardest to please, each ready for one more question. */
export function Voices({ round, canAsk, earlier }: { round: JudgeRound; canAsk: boolean; /** They saw this ad as it was before a change. */ earlier: boolean }) {
  const sorted = [...round.quotes].sort((a, b) => (b.score ?? 0) - (a.score ?? 0)), [all, setAll] = useState(false);
  // Both ends first: what wins people and what loses them
  const shown = all ? sorted : sorted.length > 4 ? [...sorted.slice(0, 2), ...sorted.slice(-2)] : sorted;
  return (
    <div>
      <h3 className="type-heading flex flex-wrap items-center gap-x-3 gap-y-1">{canAsk ? "Ask the people who saw it" : "The people who saw it"}{earlier && " before the change"} {round.simulated && <SimulatedBadge long />}</h3>
      <div className="mt-6 flex flex-col gap-8">
        {shown.map((q) => <Voice key={q.twinRef} studyId={round.studyId} twinRef={q.twinRef} person={personOf(q.twinRef, round.quotes.indexOf(q))} score={q.score} simulated={round.simulated} canAsk={canAsk}>{q.answer}</Voice>)}
      </div>
      {sorted.length > shown.length && <Button variant="ghost" size="sm" className="-ml-3 mt-5" onClick={() => setAll(true)}>Show {sorted.length - shown.length} more</Button>}
    </div>
  );
}

function Voice({ studyId, twinRef, person, score, simulated, canAsk, children }: { studyId: string; twinRef: string; person: string; score: number | null; simulated: boolean; canAsk: boolean; children: string }) {
  const [open, setOpen] = useState(false), [text, setText] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const [talk, setTalk] = useState<{ question: string; answer: string }[]>([]);
  const ask = async () => {
    const question = text.trim();
    if (question.length < 3 || busy) return;
    setBusy(true); setError(null);
    const result = await askTwin({ studyId, twinRef, question }).catch(() => null);
    setBusy(false);
    if (!result?.ok) return setError(result ? result.error.message : OFFLINE);
    setTalk((t) => [...t, { question, answer: result.data.answer }]); setText("");
  };
  return (
    <div>
      <TwinQuote person={person} reaction={moodOf(score)}>{children.replace(/[.]$/, "")}</TwinQuote>
      {canAsk && <div className="ml-[26px] mt-2.5 flex flex-col gap-3">
        {talk.map((t, i) => (
          <div key={i} className="animate-fade-in">
            <p className="type-note text-ink-2">You asked: {t.question}</p>
            <p className="mt-1 max-w-reading rounded-panel rounded-tl-[3px] bg-accent-soft px-3.5 py-2.5">{t.answer}</p>
          </div>
        ))}
        {open ? (
          <form className="flex max-w-reading items-start gap-2" onSubmit={(e) => { e.preventDefault(); void ask(); }}>
            <div className="min-w-0 flex-1">
              <Input autoFocus aria-label={`Ask ${person} a question`} placeholder="What would change your mind?" value={text} maxLength={300} disabled={busy} aria-invalid={!!error} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }} />
              {error && <p role="alert" className="type-note mt-1 text-bad-ink">{error}</p>}
            </div>
            <Button type="submit" loading={busy} loadingLabel="Waiting for an answer" disabled={text.trim().length < 3}>Ask</Button>
          </form>
        ) : <Button variant="ghost" size="sm" className="-ml-3 w-fit" onClick={() => setOpen(true)}>{talk.length ? "Ask something else" : `Ask ${person} a question`}</Button>}
        {simulated && talk.length > 0 && <p className="type-note text-ink-2">A simulated answer. Use it as a hint, not as proof.</p>}
      </div>}
    </div>
  );
}
