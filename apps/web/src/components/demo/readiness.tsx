"use client";
import { useEffect, useState } from "react";
import { Badge, Button, Skeleton, type Tone } from "@marketone/ui";
import { checkDemoReadiness } from "@/server/demo/actions.ts";
import type { CheckState, Readiness as Result } from "@/server/demo/readiness.ts";

const LOOK: Record<CheckState, { tone: Tone; word: string }> = { ready: { tone: "good", word: "Ready" }, attention: { tone: "warn", word: "Look at this" }, broken: { tone: "bad", word: "Not working" }, unknown: { tone: "neutral", word: "Not known" } };
const KEPT = "lucy-demo-readiness";
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

/** Asks every service the demo leans on. The last answer is kept for this tab, so it is still there after a reload. */
export function Readiness({ workspaceId }: { workspaceId: string }) {
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = `${KEPT}:${workspaceId}`;
  useEffect(() => { try { const kept = sessionStorage.getItem(key); if (kept) setResult(JSON.parse(kept) as Result); } catch { /* nothing kept */ } }, [key]);
  const check = async () => {
    setBusy(true); setError(null);
    try {
      const r = await checkDemoReadiness({});
      if (r.ok) { setResult(r.data); try { sessionStorage.setItem(key, JSON.stringify(r.data)); } catch { /* private window */ } } else setError(r.error.message);
    } catch { setError("The check did not finish. Check your connection and try again."); }
    setBusy(false);
  };
  const broken = result?.checks.filter((c) => c.state === "broken").length ?? 0;
  return (
    <section aria-labelledby="readiness">
      <div className="flex min-h-10 items-start justify-between gap-4 pb-4">
        <div>
          <h2 id="readiness" className="type-heading">Is everything ready?</h2>
          <p role="status" className="type-note mt-1 text-ink-2">{busy ? "Asking every service" : result ? `${broken ? `${broken} of ${result.checks.length} not working` : "Nothing is broken"}, checked at ${time(result.checkedAt)}` : "Asks every service the demo uses. Nothing is charged."}</p>
        </div>
        <Button loading={busy} loadingLabel="Checking" onClick={() => void check()}>{result ? "Check again" : "Check now"}</Button>
      </div>
      {error && <p role="alert" className="mb-3 rounded-control bg-bad-soft px-3 py-2.5 text-bad-ink">{error}</p>}
      {result ? (
        <ul aria-busy={busy}>
          {result.checks.map((c) => (
            <li key={c.key} className="flex items-start justify-between gap-6 border-t border-line py-3">
              <div className="min-w-0">
                <p className="font-[580]">{c.label}</p>
                <p className="type-note text-pretty text-ink-2">{c.detail}{c.fix && <span className="text-ink"> {c.fix}</span>}</p>
              </div>
              <Badge tone={LOOK[c.state].tone} shape className="mt-0.5">{LOOK[c.state].word}</Badge>
            </li>
          ))}
        </ul>
      ) : busy ? <Skeleton lines={6} className="border-t border-line pt-4" /> : null}
    </section>
  );
}
