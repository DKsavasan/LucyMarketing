"use client";
import { useEffect, useRef, useState } from "react";
import { PaperPlaneRightIcon } from "@phosphor-icons/react/dist/ssr/PaperPlaneRight";
import { cn, IconButton, Sheet, Textarea, WorkingMark } from "@marketone/ui";
import type { ResultsView } from "@/server/results/types.ts";
import { dashboardChat } from "@/server/results/actions.ts";
import { resultsHref } from "@/lib/results-params.ts";

interface Turn { role: "user" | "assistant"; text: string }

/** Ask about what is on screen. The answer is written from the same numbers, and the talk is gone when the page is. */
export function Ask({ view, open, onOpenChange }: { view: Pick<ResultsView, "state" | "platforms" | "table" | "goal" | "title" | "verdict">; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [turns, setTurns] = useState<Turn[]>([]), [question, setQuestion] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const reader = useRef<ReadableStreamDefaultReader<string> | null>(null), end = useRef<HTMLDivElement>(null);
  useEffect(() => () => void reader.current?.cancel().catch(() => {}), []);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [turns]);

  const ask = async (text: string) => {
    const q = text.trim();
    if (q.length < 2 || busy) return;
    const history = turns.filter((t) => t.text);
    setTurns([...history, { role: "user", text: q }, { role: "assistant", text: "" }]);
    setQuestion(""); setBusy(true); setError(null);
    try {
      const r = await dashboardChat({ search: resultsHref(view.state, {}, "/results").split("?")[1] ?? "", question: q, history: history.slice(-8) });
      if (!r.ok) throw new Error(r.error.message, { cause: "plain" });
      reader.current = r.data.getReader();
      for (;;) {
        const { done, value } = await reader.current.read();
        if (done) break;
        setTurns((t) => [...t.slice(0, -1), { role: "assistant", text: (t.at(-1)?.text ?? "") + value }]);
      }
    } catch (e) {
      setTurns((t) => (t.at(-1)?.role === "assistant" && !t.at(-1)!.text ? t.slice(0, -2) : t));
      setQuestion(q);
      setError(e instanceof Error && e.cause === "plain" ? e.message : "The answer did not come through. Check your connection and ask again.");
    } finally { reader.current = null; setBusy(false); }
  };

  return (
    <Sheet
      open={open} onOpenChange={onOpenChange} title="Ask about your results" description={`Answers use the numbers you are looking at: ${view.title}.`}
      footer={
        <form className="flex w-full flex-col gap-2" onSubmit={(e) => { e.preventDefault(); void ask(question); }}>
          {error && <p role="alert" className="text-bad-ink">{error}</p>}
          <div className="relative">
            <Textarea
              data-autofocus rows={2} maxRows={6} aria-label="Your question" placeholder="Type a question" value={question} maxLength={500} onChange={(e) => setQuestion(e.target.value)} className="pr-12"
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void ask(question); } }}
            />
            <IconButton label="Ask" type="submit" variant="primary" size="sm" loading={busy} disabled={question.trim().length < 2} className="absolute bottom-2 right-2"><PaperPlaneRightIcon weight="fill" /></IconButton>
          </div>
        </form>
      }
    >
      {turns.length === 0 ? (
        <ul className="flex flex-col">
          {ideas(view).map((q) => (
            <li key={q} className="border-b border-line last:border-b-0">
              <button type="button" onClick={() => void ask(q)} className="type-subheading w-full rounded-[4px] py-3.5 text-left hover:text-accent-ink">{q}</button>
            </li>
          ))}
        </ul>
      ) : (
        <ol aria-live="polite" aria-busy={busy} className="flex flex-col gap-5 pb-2 pt-1">
          {turns.map((t, i) => (
            <li key={i} className={cn(t.role === "user" ? "type-subheading mt-2 first:mt-0" : "max-w-reading whitespace-pre-wrap")}>
              {t.text || <span className="inline-flex items-center gap-2 text-ink-2"><WorkingMark />Reading your numbers</span>}
            </li>
          ))}
        </ol>
      )}
      <div ref={end} />
    </Sheet>
  );
}

/** Questions worth asking about exactly what is on screen. */
function ideas(view: Parameters<typeof Ask>[0]["view"]): string[] {
  const weak = view.platforms.find((p) => p.label.label === "Weak"), best = view.platforms.find((p) => p.label.label === "Best"), winner = view.table.kind === "ads" ? view.table.rows.find((r) => r.label?.label === "Winner") : null;
  return [
    view.verdict.state === "early" ? "When will I know if it works?" : "What should I change first?",
    weak ? `Why do ${view.goal.plural} cost so much on ${weak.name}?` : null,
    winner ? `What makes "${winner.name}" work?` : null,
    best ? `Should I put more money into ${best.name}?` : null,
    "What changed in the last few days?",
  ].filter((q): q is string => q !== null).slice(0, 4);
}
