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

/**
 * The five ad shapes on one baseline: square, vertical, 4:5, vertical and link image. Never sorted by height, or they read as signal bars.
 * The third stands near the name's x-height, the fourth at its cap height. The tallest, in the brand's colour, is the One.
 * Each frame is [x, width, height, share of the brand's colour].
 */
const MARK = { width: 42.3, height: 16, frames: [[0, 6.6, 6.6, 0], [7.6, 9, 16, 100], [17.6, 7.5, 9.6, 55], [26.1, 7.2, 12.8, 55], [34.3, 8, 4.5, 0]] as const };

function MarkFrames() {
  return (
    <>
      {MARK.frames.map(([x, w, h, tone]) => <rect key={x} x={x} y={MARK.height - h} width={w} height={h} rx="1.3" style={{ fill: `color-mix(in oklab, var(--mark) ${tone}%, currentColor)` }} />)}
    </>
  );
}

/** Small places get the three tallest frames only, so the gaps stay open at 16 pixels. */
function TileFrames() {
  return (
    <g transform="translate(5.5 9.4) scale(0.826)" fill="var(--on-accent)">
      {MARK.frames.slice(1, 4).map(([x, w, h], i) => <rect key={x} x={x - 7.6} y={MARK.height - h} width={w} height={h} rx="1.5" opacity={[1, 0.5, 0.74][i]} />)}
    </g>
  );
}

export function Logo({ size = 24, variant = "mark", className, title = "Lucy" }: LogoProps) {
  if (variant === "tile") {
    return (
      <svg viewBox="0 0 32 32" width={size} height={size} role="img" aria-label={title} className={cn("shrink-0", className)}>
        <rect width="32" height="32" rx="8.5" fill="var(--accent)" />
        <TileFrames />
      </svg>
    );
  }
  return (
    <svg viewBox={`0 0 ${MARK.width} ${MARK.height}`} height={size} width={(size * MARK.width) / MARK.height} role="img" aria-label={title} className={cn("shrink-0", className)}>
      <MarkFrames />
    </svg>
  );
}

// Wide and tight. The L is a little narrower, so its open corner does not leave a hole before the u.
const LETTERS: [string, number][] = [["L", 104], ["u", 114], ["c", 116], ["y", 122]];

export function Wordmark({ size = 22, mark = true, className }: { size?: number; mark?: boolean; className?: string }) {
  return (
    <span role="img" aria-label="Lucy" className={cn("inline-flex select-none items-baseline whitespace-nowrap text-ink", className)} style={{ fontSize: size }}>
      {mark && (
        <svg viewBox={`0 0 ${MARK.width} ${MARK.height}`} aria-hidden className="mr-[0.25em] h-[0.86em] w-auto shrink-0 overflow-visible" style={{ aspectRatio: `${MARK.width} / ${MARK.height}` }}>
          <MarkFrames />
        </svg>
      )}
      <span aria-hidden className="font-[780] leading-none tracking-[-0.038em]">
        {LETTERS.map(([letter, width], i) => <span key={i} style={{ fontStretch: `${width}%` } as CSSProperties}>{letter}</span>)}
      </span>
    </span>
  );
}
