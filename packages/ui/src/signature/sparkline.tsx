import { cn } from "../lib/cn.ts";

export interface SparklineProps {
  values: (number | null)[];
  width?: number;
  height?: number;
  /** Any CSS colour; the accent when left out. */
  color?: string;
  /** How many of the last values can still change. They are drawn dashed. */
  unsettled?: number;
  /** Says what the line shows, for screen readers. Leave out when the number is next to it. */
  label?: string;
  className?: string;
}

export function Sparkline({ values, width = 88, height = 26, color = "var(--ink-2)", unsettled = 0, label, className }: SparklineProps) {
  const known = values.filter((v): v is number => v !== null);
  if (known.length < 2) return <span className={cn("type-dense inline-block text-ink-3", className)} style={{ width }}>Too early</span>;
  const [low, high] = [Math.min(...known), Math.max(...known)];
  const pad = 4;
  const x = (i: number) => pad + (i / (values.length - 1)) * (width - pad * 2);
  const y = (v: number) => (high === low ? height / 2 : pad + (1 - (v - low) / (high - low)) * (height - pad * 2));
  const path = (from: number, to: number) => {
    let d = "";
    let pen = false;
    for (let i = from; i <= to; i++) {
      const v = values[i];
      if (v == null) { pen = false; continue; }
      d += `${pen ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
      pen = true;
    }
    return d;
  };
  const last = values.length - 1;
  const split = Math.max(0, last - unsettled);
  const end = values.findLastIndex((v) => v !== null);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} className={cn("inline-block shrink-0 overflow-visible", className)} fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d={path(0, split)} />
      {unsettled > 0 && <path d={path(split, last)} strokeDasharray="1.5 3.5" />}
      {end >= 0 && <circle cx={x(end)} cy={y(values[end]!)} r="2.75" fill={color} stroke="none" />}
    </svg>
  );
}
