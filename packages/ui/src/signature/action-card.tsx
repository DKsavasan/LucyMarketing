"use client";
import type { Platform } from "@marketone/core";
import { useState, type ReactNode } from "react";
import { cn } from "../lib/cn.ts";
import { keepWhole } from "../lib/text.tsx";
import { Button } from "../components/button.tsx";
import { PlatformMark, PLATFORM_NAMES } from "../components/platform.tsx";
import { ToneShape, type Tone } from "../components/status.tsx";

export interface ActionCardProps {
  /** What happened and what to do, in one sentence. */
  title: ReactNode;
  /** Why it matters, in money. */
  why?: ReactNode;
  /** The money at stake, already formatted: "$105". */
  stake?: { amount: string; label: string };
  tone?: Tone;
  /** Money moving between platforms draws the two marks. */
  move?: { from: Platform; to: Platform; amount: string };
  platform?: Platform;
  evidence?: { label: string; value: ReactNode }[];
  /** What the main button does: "Move $15 a day". */
  actionLabel: string;
  onApply: () => void | Promise<void>;
  onDismiss?: () => void;
  /** "applied" shows what was done with an Undo. */
  state?: "open" | "applying" | "applied";
  appliedText?: ReactNode;
  onUndo?: () => void;
  /** The most important action is larger; the rest are rows. */
  lead?: boolean;
  badge?: ReactNode;
  className?: string;
}

export function ActionCard({ title, why, stake, tone = "accent", move, platform, evidence, actionLabel, onApply, onDismiss, state = "open", appliedText, onUndo, lead = false, badge, className }: ActionCardProps) {
  const [open, setOpen] = useState(false);
  if (state === "applied") {
    return (
      <article className={cn("flex flex-wrap items-center justify-between gap-3 rounded-panel px-5 py-3.5 shadow-[inset_0_0_0_1px_var(--line)]", className)}>
        <p className="flex min-w-0 flex-1 basis-56 items-center gap-2.5"><ToneShape tone="good" />{appliedText ?? title}</p>
        {onUndo && <Button size="sm" variant="ghost" onClick={onUndo}>Undo</Button>}
      </article>
    );
  }
  return (
    <article className={cn("rounded-panel bg-surface shadow-[0_0_0_1px_var(--line)]", lead ? "flex flex-col p-5 sm:p-6" : "flex flex-col justify-center px-5 py-4", className)}>
      <div className={cn("flex gap-x-8 gap-y-4", lead ? "flex-col sm:flex-row" : "flex-wrap items-center justify-between")}>
        <div className={cn("min-w-0", lead ? "flex-1" : "flex-1 basis-72")}>
          {(lead || badge) && (
            <div className="mb-2.5 flex items-center gap-2">
              {move ? <Move {...move} /> : platform ? <PlatformMark platform={platform} size={22} /> : <ToneShape tone={tone} className="size-3.5" />}
              {badge}
            </div>
          )}
          <h3 className={cn(lead ? "type-heading max-w-[34ch]" : "flex items-start gap-2.5 text-base font-[600] leading-snug")}>
            {!lead && !badge && <span className="mt-[2px] flex w-[18px] shrink-0 justify-center">{move ? <PlatformMark platform={move.to} size={18} /> : platform ? <PlatformMark platform={platform} size={18} /> : <ToneShape tone={tone} />}</span>}
            <span>{keepWhole(title)}</span>
          </h3>
          {why && <p className={cn("max-w-[60ch] text-ink-2", lead ? "mt-2" : "type-note mt-1", !lead && !badge && "pl-[28px]")}>{why}</p>}
        </div>
        {stake && (
          <div className={cn("shrink-0", lead ? "sm:text-right" : "text-right max-sm:hidden")}>
            <p className={cn("type-figure", lead ? "text-[40px]" : "text-[20px]")}>{stake.amount}</p>
            <p className="type-dense mt-1 text-ink-2">{stake.label}</p>
          </div>
        )}
        {!lead && <Buttons {...{ actionLabel, onApply, onDismiss, state, primary: false }} />}
      </div>
      {lead && (
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-5">
          <Buttons {...{ actionLabel, onApply, onDismiss, state, primary: true }} />
          {evidence && evidence.length > 0 && (
            <Button variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)} className="sm:ml-auto">{open ? "Hide the numbers" : "See the numbers"}</Button>
          )}
        </div>
      )}
      {evidence && open && (
        <dl className="mt-4 grid gap-x-8 gap-y-3 border-t border-line pt-4 sm:grid-cols-3">
          {evidence.map((e) => (
            <div key={e.label}>
              <dt className="type-note text-ink-2">{e.label}</dt>
              <dd className="type-dense mt-0.5 text-[15px] font-[620]">{e.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </article>
  );
}

function Buttons({ actionLabel, onApply, onDismiss, state, primary }: Pick<ActionCardProps, "actionLabel" | "onApply" | "onDismiss" | "state"> & { primary: boolean }) {
  return (
    <div className="flex items-center gap-1.5">
      <Button size={primary ? "md" : "sm"} variant={primary ? "primary" : "quiet"} loading={state === "applying"} loadingLabel="Making the change" onClick={() => void onApply()}>{actionLabel}</Button>
      {onDismiss && <Button size={primary ? "md" : "sm"} variant="ghost" className="text-ink-2" disabled={state === "applying"} onClick={onDismiss}>Not now</Button>}
    </div>
  );
}

function Move({ from, to, amount }: { from: Platform; to: Platform; amount: string }) {
  return (
    <span role="img" aria-label={`${amount} from ${PLATFORM_NAMES[from]} to ${PLATFORM_NAMES[to]}`} className="flex items-center gap-2">
      <PlatformMark platform={from} size={24} decorative />
      <svg aria-hidden viewBox="0 0 34 8" className="w-[34px] text-ink-3" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M1 4h31M29 1l3 3-3 3" /></svg>
      <PlatformMark platform={to} size={24} decorative />
    </span>
  );
}
