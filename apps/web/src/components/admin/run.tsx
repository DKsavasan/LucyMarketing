"use client";
import Link from "next/link";
import { Badge, Breadcrumb, cn, DataTable, type Tone } from "@marketone/ui";
import type { RunTimeline } from "@/server/admin/monitor.ts";
import { adminRoutes, at, label, span, usd } from "./words.ts";

const TONE: Record<string, Tone> = { running: "learning", done: "good", failed: "bad", info: "neutral" }, WORD: Record<string, string> = { running: "Not finished", done: "Done", failed: "Failed", info: "Note" };
/** One job on a line of time: the steps the person saw, then the paid calls behind them. */
export function Run({ run, name, workspace }: { run: RunTimeline; name: string; workspace: string }) {
  const times = [...run.steps.flatMap((s) => [s.startedAt, s.endedAt ?? s.startedAt]), ...run.calls.map((c) => c.at)].map((t) => Date.parse(t)), from = Math.min(...times), whole = Math.max(1, Math.max(...times) - from), place = (iso: string) => ((Date.parse(iso) - from) / whole) * 100;
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-2"><Breadcrumb Link={Link} items={[{ label: "Jobs", href: adminRoutes.jobs }, { label: name }]} /><h1 className="type-title">{name}</h1><p className="text-ink-2">{workspace && `${workspace}. `}{span(run.seconds) || "No time"} from first to last, {usd(run.totalUsd)} in paid calls</p></div>
      <section>
        <h2 className="type-heading mb-3">Steps</h2>
        {run.steps.length ? (
          <ol className="border-b border-line">
            {run.steps.map((s, n) => (
              <li key={n} className="grid items-center gap-x-5 gap-y-1 border-t border-line py-2 md:grid-cols-[minmax(0,1.3fr)_minmax(0,2fr)_72px_112px]">
                <span className="min-w-0"><span className="block truncate" title={s.label}>{s.label}</span><span className="type-note text-ink-3">{label(s.step)}, {at(s.startedAt)}</span></span>
                <span aria-hidden className="relative h-3 max-md:hidden"><span className={cn("absolute h-full rounded-[3px]", s.status === "failed" ? "bg-bad" : s.status === "running" ? "hatch text-ink-3" : s.status === "info" ? "bg-ink-3" : "brand-fill")} style={{ left: `${Math.min(99, place(s.startedAt))}%`, width: `max(4px, ${place(s.endedAt ?? s.startedAt) - place(s.startedAt)}%)` }} /></span>
                <span className="type-dense text-ink-2 md:text-right">{span(s.seconds)}</span><span><Badge tone={TONE[s.status]} shape>{WORD[s.status]}</Badge></span>
              </li>
            ))}
          </ol>
        ) : <p className="text-ink-2">No steps were noted.</p>}
      </section>
      {run.calls.length > 0 && <section><h2 className="type-heading mb-3">Paid calls</h2><DataTable label="Paid calls" rows={run.calls.map((c, n) => ({ ...c, n }))} rowKey={(c) => String(c.n)} maxHeight={560} columns={[
        { key: "at", header: "When", align: "left", value: (c) => c.at, render: (c) => at(c.at) }, { key: "task", header: "Job", align: "left", value: (c) => label(c.task || c.vendor) }, { key: "model", header: "Model", align: "left", value: (c) => c.modelId ?? "" },
        { key: "ms", header: "Time", value: (c) => c.ms, render: (c) => (c.ms === null ? "–" : `${(c.ms / 1000).toFixed(1)} s`) }, { key: "cost", header: "Cost", value: (c) => c.costUsd, render: (c) => (c.cached ? "From cache" : usd(c.costUsd)) }, { key: "ok", header: "Result", align: "left", value: (c) => (c.ok ? "Worked" : (c.error ?? "Failed")), render: (c) => <span className={cn("block max-w-72 truncate", !c.ok && "text-bad-ink")} title={c.error ?? undefined}>{c.ok ? "Worked" : (c.error ?? "Failed")}</span> },
      ]} /></section>}
    </div>
  );
}
