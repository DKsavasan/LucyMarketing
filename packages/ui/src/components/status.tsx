import type { PlainStatus } from "@marketone/core";
import type { ReactNode } from "react";
import { cn } from "../lib/cn.ts";

export type Tone = "neutral" | "good" | "warn" | "bad" | "learning" | "accent";

const badgeTone: Record<Tone, string> = {
  neutral: "bg-[color-mix(in_oklab,var(--ink)_8%,transparent)] text-ink-2",
  good: "bg-good-soft text-good-ink",
  warn: "bg-warn-soft text-warn-ink",
  bad: "bg-bad-soft text-bad-ink",
  learning: "text-ink-2 shadow-[inset_0_0_0_1px_var(--line-strong)]",
  accent: "bg-accent-soft text-accent-ink",
};

/** One shape per tone, so a status never depends on colour: circle, triangle, cross, hatched frame, frame. */
export function ToneShape({ tone, className }: { tone: Tone; className?: string }) {
  const cls = cn("inline-block size-3 shrink-0", className);
  if (tone === "good") return <svg aria-hidden viewBox="0 0 12 12" className={cls}><circle cx="6" cy="6" r="5" fill="var(--good)" /></svg>;
  if (tone === "warn") return <svg aria-hidden viewBox="0 0 12 12" className={cls}><path d="M6 .9 11.5 11H.5Z" fill="var(--warn)" stroke="var(--warn)" strokeWidth="1" strokeLinejoin="round" /></svg>;
  if (tone === "bad") return <svg aria-hidden viewBox="0 0 12 12" className={cls}><path d="m2 2 8 8M10 2l-8 8" stroke="var(--bad)" strokeWidth="2.8" strokeLinecap="round" /></svg>;
  if (tone === "learning") return <HatchedFrame className={cls} />;
  return <svg aria-hidden viewBox="0 0 12 12" className={cls}><rect x="2.5" y="1" width="7" height="10" rx="1.8" fill={tone === "accent" ? "var(--accent-ink)" : "var(--ink-3)"} /></svg>;
}

function HatchedFrame({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 12 12" className={className} fill="none" stroke="var(--ink-2)">
      <rect x="1.1" y="1.1" width="9.8" height="9.8" rx="2" strokeWidth="1.3" />
      <path d="M1.8 6.6 6.6 1.8M3 10l7-7M6.4 10.4l4-4" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

export interface BadgeProps { tone?: Tone; children: ReactNode; /** Draws the tone's shape before the words. */ shape?: boolean; icon?: ReactNode; className?: string }

export function Badge({ tone = "neutral", children, shape = false, icon, className }: BadgeProps) {
  return (
    <span className={cn("inline-flex h-[22px] max-w-full shrink-0 items-center gap-1.5 whitespace-nowrap rounded-chip px-[7px] text-sm font-[580] leading-none", badgeTone[tone], className)}>
      {shape && <ToneShape tone={tone} className="size-2.5" />}
      {icon}
      <span className="truncate">{children}</span>
    </span>
  );
}

/** Marks simulated data. A perforated edge, like a specimen stamp, so it reads the same on any brand colour. */
export function DemoBadge({ children = "Demo", title = "These numbers are simulated", className }: { children?: ReactNode; title?: string; className?: string }) {
  return (
    <span title={title} className={cn("inline-flex h-[19px] shrink-0 items-center whitespace-nowrap rounded-[5px] border border-dashed border-edge px-1.5 text-xs font-[600] leading-none text-ink-2", className)}>
      {children}
    </span>
  );
}

export const STATUS_WORDS: Record<PlainStatus, string> = {
  created: "Created", submitted: "Sent", in_review: "In review", live: "Live", learning: "Learning", paused: "Paused", rejected: "Rejected", ended: "Ended", error: "Needs a fix",
};

/** The shape for each status on its own. */
export function StatusShape({ status, className }: { status: PlainStatus; className?: string }) {
  const cls = cn("inline-block size-3 shrink-0", className);
  const svg = (children: ReactNode) => <svg aria-hidden viewBox="0 0 12 12" className={cls} fill="none">{children}</svg>;
  switch (status) {
    case "created": return svg(<rect x="1.6" y="1.6" width="8.8" height="8.8" rx="2" stroke="var(--ink-3)" strokeWidth="1.4" strokeDasharray="2.2 1.6" />);
    case "submitted": return svg(<><rect x="1.2" y="1.2" width="9.6" height="9.6" rx="2" stroke="var(--ink-2)" strokeWidth="1.4" /><path d="M6 8.4V3.8M4 5.6l2-2 2 2" stroke="var(--ink-2)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></>);
    case "in_review": return svg(<><circle cx="6" cy="6" r="4.8" stroke="var(--ink-2)" strokeWidth="1.4" /><path d="M6 1.2a4.8 4.8 0 0 1 0 9.6Z" fill="var(--ink-2)" /></>);
    case "live": return svg(<circle cx="6" cy="6" r="5" fill="var(--good)" />);
    case "learning": return <HatchedFrame className={cls} />;
    case "paused": return svg(<path d="M4 2v8M8 2v8" stroke="var(--warn)" strokeWidth="2.4" strokeLinecap="round" />);
    case "rejected": return svg(<path d="m2.2 2.2 7.6 7.6M9.8 2.2 2.2 9.8" stroke="var(--bad)" strokeWidth="2.6" strokeLinecap="round" />);
    case "ended": return svg(<rect x="1.8" y="1.8" width="8.4" height="8.4" rx="1.8" fill="var(--ink-3)" />);
    case "error": return svg(<><path d="M6 1.1 11.3 10.8H.7Z" fill="var(--bad)" stroke="var(--bad)" strokeWidth="1.1" strokeLinejoin="round" /><path d="M6 4.8v2.5M6 9v.1" stroke="var(--surface)" strokeWidth="1.3" strokeLinecap="round" /></>);
  }
}

export interface StatusMarkProps { status: PlainStatus; /** The platform's own word, or a reason. Shown after the plain word. */ detail?: ReactNode; /** Other words for the same status. */ label?: string; size?: "sm" | "md"; className?: string }

export function StatusMark({ status, detail, label, size = "md", className }: StatusMarkProps) {
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1.5 font-[560]", size === "sm" ? "text-sm" : "text-base", className)}>
      <StatusShape status={status} />
      <span className="whitespace-nowrap">{label ?? STATUS_WORDS[status]}</span>
      {detail && <span className="type-note truncate text-ink-2">{detail}</span>}
    </span>
  );
}
