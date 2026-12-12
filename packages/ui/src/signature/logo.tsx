import type { CSSProperties } from "react";
import { cn } from "../lib/cn.ts";

export interface LogoProps {
  /** Pixels. Height of the mark, or of the tile. */
  size?: number;
  /** "tile" sits on an accent square, for small places such as the collapsed sidebar and the browser tab. */
  variant?: "mark" | "tile";
  className?: string;
  title?: string;
}

/** Square, vertical and link image on one baseline. The vertical one, in the brand's colour, is the One. */
const MARK = { width: 38.2, height: 16, frames: [[0, 10.2, 10.2], [12, 9, 16], [22.8, 15.4, 8.1]] as const };

function MarkFrames({ side, middle, dim = 1 }: { side: string; middle: string; dim?: number }) {
  return (
    <>
      {MARK.frames.map(([x, w, h], i) => <rect key={i} x={x} y={MARK.height - h} width={w} height={h} rx="1.7" fill={i === 1 ? middle : side} opacity={i === 1 ? 1 : dim} />)}
    </>
  );
}

export function Logo({ size = 24, variant = "mark", className, title = "Lucy" }: LogoProps) {
  if (variant === "tile") {
    return (
      <svg viewBox="0 0 32 32" width={size} height={size} role="img" aria-label={title} className={cn("shrink-0", className)}>
        <rect width="32" height="32" rx="8.5" fill="var(--accent)" />
        <g transform="translate(4 11.2) scale(0.628)"><MarkFrames side="var(--on-accent)" middle="var(--on-accent)" dim={0.62} /></g>
      </svg>
    );
  }
  return (
    <svg viewBox={`0 0 ${MARK.width} ${MARK.height}`} height={size} width={(size * MARK.width) / MARK.height} role="img" aria-label={title} className={cn("shrink-0", className)}>
      <MarkFrames side="currentColor" middle="var(--mark)" />
    </svg>
  );
}

// The name goes from narrow to wide, the way one ad goes from a story to a banner.
const LETTERS: [string, number][] = [["L", 70], ["u", 86], ["c", 104], ["y", 125]];

export function Wordmark({ size = 22, mark = true, className }: { size?: number; mark?: boolean; className?: string }) {
  return (
    <span role="img" aria-label="Lucy" className={cn("inline-flex select-none items-baseline whitespace-nowrap text-ink", className)} style={{ fontSize: size }}>
      {mark && (
        <svg viewBox={`0 0 ${MARK.width} ${MARK.height}`} aria-hidden className="mr-[0.36em] h-[0.86em] w-auto shrink-0" style={{ aspectRatio: `${MARK.width} / ${MARK.height}` }}>
          <MarkFrames side="currentColor" middle="var(--mark)" />
        </svg>
      )}
      <span aria-hidden className="font-[700] leading-none tracking-[-0.022em]">
        {LETTERS.map(([letter, width], i) => <span key={i} style={{ fontStretch: `${width}%` } as CSSProperties}>{letter}</span>)}
      </span>
    </span>
  );
}
