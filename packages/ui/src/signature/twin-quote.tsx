import type { ReactNode } from "react";
import { cn } from "../lib/cn.ts";
import { ToneShape, type Tone } from "../components/status.tsx";

export interface TwinQuoteProps {
  /** The twin's own words, without quotation marks. */
  children: string;
  /** Who this twin stands for: "Nurse, 34, Leeds". */
  person: string;
  /** Would they act on it? Shown as a word with its shape. */
  reaction?: { tone: Extract<Tone, "good" | "warn" | "bad">; label: string };
  /** The moment or mood added to the question, such as "Just after payday". */
  moment?: string;
  /** Twins in demo mode are simulated and always say so. */
  badge?: ReactNode;
  size?: "md" | "lg";
  className?: string;
}

/** What a digital twin said. The hanging mark is a frame with a spoken corner, not a pair of quotation marks. */
export function TwinQuote({ children, person, reaction, moment, badge, size = "md", className }: TwinQuoteProps) {
  return (
    <figure className={cn("m-0 grid grid-cols-[auto_1fr] gap-x-3.5", className)}>
      <svg aria-hidden viewBox="0 0 18 26" className={cn("mt-1 fill-mark", size === "lg" ? "h-[26px]" : "h-5")}>
        <path d="M3.4 0h11.2A3.4 3.4 0 0 1 18 3.4v13.2a3.4 3.4 0 0 1-3.4 3.4H9.2L3.6 25.6A.9.9 0 0 1 2 25v-5.4a3.4 3.4 0 0 1-2-3V3.4A3.4 3.4 0 0 1 3.4 0Z" />
      </svg>
      <div className="min-w-0">
        <blockquote className={cn("max-w-[58ch] text-pretty", size === "lg" ? "type-heading font-[560]" : "type-subheading font-[520] tracking-[-0.006em]")}>{children}</blockquote>
        <figcaption className="type-note mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-ink-2">
          <span className="font-[560] text-ink">{person}</span>
          {reaction && <span className="inline-flex items-center gap-1.5"><ToneShape tone={reaction.tone} className="size-2.5" />{reaction.label}</span>}
          {moment && <span>{moment}</span>}
          {badge}
        </figcaption>
      </div>
    </figure>
  );
}
