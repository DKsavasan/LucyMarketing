import type { ReactNode } from "react";
import { cn } from "../lib/cn.ts";
import { Lineup, type LineupFrame } from "./lineup.tsx";

export interface EmptyStateProps {
  /** What belongs here, in a few words. */
  title: ReactNode;
  /** What to do next. */
  children?: ReactNode;
  action?: ReactNode;
  secondary?: ReactNode;
  /** The frames to show. Five empty shapes when left out. */
  frames?: LineupFrame[];
  /** "page" for a whole screen, "section" inside one. */
  size?: "page" | "section";
  className?: string;
}

export function EmptyState({ title, children, action, secondary, frames, size = "page", className }: EmptyStateProps) {
  const page = size === "page";
  return (
    <section className={cn("flex max-w-[600px] flex-col", page ? "gap-7 py-6" : "gap-5 py-3", className)}>
      <Lineup mode="empty" frames={frames} height={page ? 172 : 92} />
      <div>
        <h2 className={page ? "type-title" : "type-heading"}>{title}</h2>
        {children && <div className="mt-2 max-w-[52ch] text-ink-2">{children}</div>}
        {(action || secondary) && <div className="mt-5 flex flex-wrap items-center gap-2">{action}{secondary}</div>}
      </div>
    </section>
  );
}

export interface ErrorStateProps {
  /** What went wrong, plainly. */
  title: ReactNode;
  /** What to do about it. */
  children?: ReactNode;
  action?: ReactNode;
  secondary?: ReactNode;
  /** A reference the team can look up. */
  reference?: string;
  size?: "page" | "section";
  className?: string;
}

export function ErrorState({ title, children, action, secondary, reference, size = "page", className }: ErrorStateProps) {
  const page = size === "page";
  return (
    <section role="alert" className={cn("flex max-w-[600px] flex-col", page ? "gap-7 py-6" : "gap-5 py-3", className)}>
      <Lineup
        mode="empty"
        height={page ? 172 : 92}
        frames={[
          { aspect: "9:16" },
          { aspect: "4:5" },
          { aspect: "1:1", element: <FallenFrame /> },
          { aspect: "1.91:1" },
          { aspect: "16:9" },
        ]}
      />
      <div>
        <h2 className={page ? "type-title" : "type-heading"}>{title}</h2>
        {children && <div className="mt-2 max-w-[52ch] text-ink-2">{children}</div>}
        {(action || secondary) && <div className="mt-5 flex flex-wrap items-center gap-2">{action}{secondary}</div>}
        {reference && <p className="type-dense mt-5 text-ink-3">Reference {reference}</p>}
      </div>
    </section>
  );
}

/** The frame that fell out of line. */
function FallenFrame() {
  return (
    <span className="absolute inset-0 flex items-center justify-center bg-bad-soft">
      <svg aria-hidden viewBox="0 0 24 24" className="w-[34%]"><path d="m5 5 14 14M19 5 5 19" stroke="var(--bad)" strokeWidth="3.4" strokeLinecap="round" /></svg>
    </span>
  );
}
