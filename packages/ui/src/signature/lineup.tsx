import type { AspectRatio } from "@marketone/core";
import type { CSSProperties, ReactNode } from "react";
import { cn } from "../lib/cn.ts";

/** Width and height of each ad shape as a share of the tallest frame. Areas stay close, so no format looks more important. */
export const FRAME_SHAPES: Record<AspectRatio, { w: number; t: number; name: string }> = {
  "9:16": { w: 0.5625, t: 1, name: "Vertical, 9:16" },
  "4:5": { w: 0.592, t: 0.74, name: "Portrait, 4:5" },
  "1:1": { w: 0.62, t: 0.62, name: "Square, 1:1" },
  "1.91:1": { w: 0.802, t: 0.42, name: "Link image, 1.91:1" },
  "16:9": { w: 0.836, t: 0.47, name: "Wide, 16:9" },
};
export const LINEUP_ORDER: AspectRatio[] = ["9:16", "4:5", "1:1", "1.91:1", "16:9"];

export interface LineupFrame {
  id?: string;
  aspect: AspectRatio;
  /** Image or video address. */
  src?: string | null;
  kind?: "image" | "video";
  poster?: string | null;
  alt?: string;
  /** Draws anything inside the frame instead of src. */
  element?: ReactNode;
  /** "waiting" is an empty frame, "working" fills up with `progress`, "ready" shows the media. Worked out from src when left out. */
  state?: "waiting" | "working" | "ready" | "failed";
  /** 0 to 1 while working. */
  progress?: number;
  /** Under the baseline: the platform, the format, the time. */
  caption?: ReactNode;
  onSelect?: () => void;
  selected?: boolean;
  /** A 4px strip along the frame's bottom edge, where progress lives. `share` 0 to 1. While working it replaces the rising fill and the percent. */
  line?: { share: number; color?: string };
  /** Pale and almost colourless: waiting for its turn. Comes back to full colour in 420ms. */
  dim?: boolean;
}

export interface LineupProps {
  /** "logo" solid frames, "loading" shapes in motion, "empty" frames waiting for an ad, "filled" real ads. */
  mode?: "logo" | "loading" | "empty" | "filled";
  /** The five shapes in order when left out. */
  frames?: LineupFrame[];
  /** Height of the 9:16 frame in pixels. It shrinks to fit narrow places. */
  height?: number;
  /** Below this height the row scrolls sideways instead of shrinking. */
  minHeight?: number;
  gap?: number;
  baseline?: boolean;
  align?: "start" | "center" | "end";
  /** What a screen reader hears, for example "Making your ads". */
  label?: string;
  className?: string;
}

const corners = "rounded-media rounded-b-[3px]";

function FrameFace({ frame, mode, index, height }: { frame: LineupFrame; mode: NonNullable<LineupProps["mode"]>; index: number; height: number }) {
  const dim = cn("transition-[opacity,filter] duration-420", frame.dim && "opacity-45 saturate-[.2]");
  const state = frame.state ?? (frame.src || frame.element ? "ready" : frame.progress !== undefined ? "working" : "waiting");
  if (mode === "logo") return <span className={cn("absolute inset-0", corners, index === 0 ? "brand-fill" : "bg-ink")} />;
  if (mode === "loading") return <span className={cn("absolute inset-0", corners, index === 0 ? "brand-fill" : "bg-accent-line")} style={index === 0 ? undefined : { opacity: 1 - index * 0.17 }} />;
  if (state === "ready") {
    return (
      <span className={cn("absolute inset-0 overflow-hidden bg-sunken", corners, dim)}>
        {frame.element ??
          (frame.kind === "video" ? (
            <video src={frame.src ?? undefined} poster={frame.poster ?? undefined} aria-label={frame.alt} muted loop playsInline autoPlay className="size-full object-cover" />
          ) : (
            <img src={frame.src ?? undefined} alt={frame.alt ?? ""} className="size-full object-cover" />
          ))}
        <span aria-hidden className={cn("pointer-events-none absolute inset-0 shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--ink)_12%,transparent)]", corners)} />
      </span>
    );
  }
  if (state === "failed") {
    return (
      <span className={cn("absolute inset-0 flex items-center justify-center bg-bad-soft shadow-[inset_0_0_0_1.5px_color-mix(in_oklab,var(--bad)_50%,transparent)]", corners, dim)}>
        <svg aria-hidden viewBox="0 0 12 12" className="size-3.5"><path d="m2 2 8 8M10 2l-8 8" stroke="var(--bad)" strokeWidth="2.4" strokeLinecap="round" /></svg>
        <span className="sr-only">This one failed</span>
      </span>
    );
  }
  const progress = Math.round((frame.progress ?? 0) * 100);
  return (
    <span className={cn("absolute inset-0 overflow-hidden bg-[color-mix(in_oklab,var(--accent-soft)_55%,var(--ground))] shadow-[inset_0_0_0_1.5px_var(--accent-line)]", corners, dim)}>
      {state === "working" && !frame.line && (
        <>
          <span className="absolute inset-x-0 bottom-0 bg-accent-line transition-[height] duration-420 ease-settle" style={{ height: `${progress}%` }} />
          {height >= 64 && <span className="type-dense absolute bottom-1.5 left-2 font-[620] text-ink">{progress}%</span>}
        </>
      )}
    </span>
  );
}

/** Inside the frame, because the row clips anything below it. Grows from the left when it first appears. */
function FrameLine({ share, color = "var(--accent-ink)" }: NonNullable<LineupFrame["line"]>) {
  return (
    <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 block h-1 overflow-hidden rounded-b-[3px]">
      <span className="block h-full w-(--share) transition-[width,background-color] duration-420 ease-settle starting:w-0" style={{ "--share": `${Math.min(1, Math.max(0, share)) * 100}%`, background: color } as CSSProperties} />
    </span>
  );
}

/** Frames in their true ad shapes, standing on one baseline. */
export function Lineup({ mode = "filled", frames, height = 220, minHeight = 64, gap, baseline = mode !== "logo", align = "start", label, className }: LineupProps) {
  const list: LineupFrame[] = frames ?? LINEUP_ORDER.map((aspect) => ({ aspect }));
  const space = gap ?? Math.max(3, Math.round(height * 0.06));
  const sum = list.reduce((n, f) => n + FRAME_SHAPES[f.aspect].w, 0);
  const gaps = space * (list.length - 1);
  const captions = list.some((f) => f.caption);
  const busy = mode === "loading";
  const scale = { "--H": `max(${minHeight}px, min(${height}px, calc((100cqi - ${gaps + 1}px) / ${sum.toFixed(4)})))` } as CSSProperties;
  const interactive = mode === "filled" && list.some((f) => f.onSelect);

  return (
    <div className={cn("@container w-full", className)} role={busy ? "status" : interactive ? "group" : label || mode === "filled" ? undefined : "presentation"} aria-label={label} aria-busy={busy || undefined}>
      <div className={cn("relative", baseline && "pb-[2px]")} style={scale}>
        <div className={cn("scrollbar-none flex overflow-x-auto overflow-y-hidden", align === "center" && "justify-center", align === "end" && "justify-end")} style={{ gap: space }}>
          {list.map((frame, i) => {
            const shape = FRAME_SHAPES[frame.aspect];
            const vars = { "--w": shape.w, "--t": shape.t, "--i": i } as CSSProperties;
            const face = <FrameFace frame={frame} mode={mode} index={i} height={height * shape.t} />;
            const line = frame.line && mode !== "logo" && !busy && <FrameLine {...frame.line} />;
            const box = cn("lineup-frame relative block shrink-0", busy ? "lineup-morph" : mode !== "logo" && "lineup-settle");
            return (
              <div key={frame.id ?? i} className="shrink-0" aria-hidden={busy || mode === "logo" || undefined}>
                <div className="flex items-end" style={{ height: "var(--H)" }}>
                  {frame.onSelect ? (
                    <button type="button" onClick={frame.onSelect} aria-pressed={frame.selected} aria-label={frame.alt ?? shape.name} className={cn(box, "outline-offset-[-3px]", corners)} style={vars}>
                      {face}
                      {line}
                      {frame.selected && <span aria-hidden className={cn("absolute inset-0 shadow-[inset_0_0_0_3px_var(--accent-ink),inset_0_0_0_5px_var(--surface)]", corners)} />}
                    </button>
                  ) : (
                    <span className={box} style={vars}>{face}{line}</span>
                  )}
                </div>
                {captions && <div className="type-dense mt-2.5 truncate text-ink-2" style={{ width: `calc(var(--H) * ${shape.w})` }}>{frame.caption}</div>}
              </div>
            );
          })}
        </div>
        {baseline && <div aria-hidden data-baseline className="absolute inset-x-0 h-[2px] bg-ink" style={{ top: "var(--H)" }} />}
      </div>
    </div>
  );
}
