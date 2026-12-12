import type { PlainStatus, Platform } from "@marketone/core";
import type { ReactNode } from "react";
import { cn } from "../lib/cn.ts";
import { PLATFORM_NAMES, PlatformMark } from "../components/platform.tsx";
import { StatusMark } from "../components/status.tsx";

export interface TimelineStep {
  label: string;
  state: "done" | "active" | "waiting" | "failed";
  /** When it happened, or how long it usually takes. */
  time?: ReactNode;
}
export interface TimelineRow {
  platform: Platform;
  status: PlainStatus;
  statusDetail?: ReactNode;
  steps: TimelineStep[];
  /** What went wrong and what to do. */
  message?: ReactNode;
  action?: ReactNode;
  /** The platform's own link to the campaign. */
  link?: ReactNode;
}
export interface TimelineProps { rows: TimelineRow[]; label?: string; className?: string }

/** Publishing, platform by platform. Each step is a frame on that platform's baseline; it fills when the step is done. */
export function Timeline({ rows, label = "Publishing", className }: TimelineProps) {
  return (
    <ul aria-label={label} className={cn("flex flex-col", className)}>
      {rows.map((row) => (
        <li key={row.platform} className="grid gap-x-8 gap-y-4 border-b border-line py-5 first:pt-0 last:border-b-0 last:pb-0 md:grid-cols-[168px_1fr]">
          <div className="flex items-center justify-between gap-3 md:flex-col md:items-start md:justify-start md:gap-1.5">
            <span className="type-subheading flex items-center gap-2.5"><PlatformMark platform={row.platform} size={22} decorative />{PLATFORM_NAMES[row.platform]}</span>
            <StatusMark status={row.status} detail={row.statusDetail} size="sm" />
          </div>
          <div className="min-w-0">
            <ol className="grid grid-flow-col auto-cols-fr">
              {row.steps.map((step, i) => (
                <Step key={step.label} step={step} last={i === row.steps.length - 1} nextReached={["done", "active", "failed"].includes(row.steps[i + 1]?.state ?? "waiting")} />
              ))}
            </ol>
            {(row.message || row.action || row.link) && (
              <div className={cn("mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-control px-3.5 py-3", row.status === "rejected" || row.status === "error" ? "bg-bad-soft" : "bg-[color-mix(in_oklab,var(--ink)_5%,transparent)]")}>
                <div className="min-w-0 flex-1 basis-64">{row.message}</div>
                <div className="flex items-center gap-2">{row.link}{row.action}</div>
              </div>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

function Step({ step, last, nextReached }: { step: TimelineStep; last: boolean; nextReached: boolean }) {
  const words = { done: "done", active: "in progress", waiting: "not started", failed: "failed" }[step.state];
  return (
    <li className="min-w-0">
      <div className="relative flex h-8 items-end">
        {!last && <span aria-hidden className={cn("absolute bottom-0 left-0 right-0 h-[2px]", nextReached ? "bg-ink" : "bg-line-strong")} />}
        {last && <span aria-hidden className={cn("absolute bottom-0 left-0 h-[2px] w-[18px]", step.state === "waiting" ? "bg-line-strong" : "bg-ink")} />}
        <span
          aria-hidden
          className={cn(
            "relative flex h-[30px] w-[18px] items-center justify-center overflow-hidden rounded-[5px] rounded-b-[2px]",
            step.state === "done" && "bg-accent text-on-accent shadow-[inset_0_0_0_1px_var(--accent-ink)]",
            step.state === "active" && "bg-accent-soft shadow-[inset_0_0_0_1.5px_var(--accent-ink)]",
            step.state === "waiting" && "bg-ground shadow-[inset_0_0_0_1.5px_var(--line-strong)]",
            step.state === "failed" && "bg-bad text-white",
          )}
        >
          {step.state === "done" && <svg viewBox="0 0 12 12" className="size-3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2.6 6.4 4.9 8.7 9.4 3.6" /></svg>}
          {step.state === "failed" && <svg viewBox="0 0 12 12" className="size-3" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="m3 3 6 6M9 3 3 9" /></svg>}
          {step.state === "active" && <span className="absolute inset-x-0 bottom-0 h-1/2 animate-breathe bg-accent-ink" />}
        </span>
      </div>
      <p className={cn("type-dense mt-2 pr-2", step.state === "waiting" ? "text-ink-3" : "font-[580] text-ink")}>{step.label}<span className="sr-only">, {words}</span></p>
      {step.time && <p className="type-dense pr-2 text-ink-3">{step.time}</p>}
    </li>
  );
}
