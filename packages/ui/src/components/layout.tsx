import type { CSSProperties, ReactNode } from "react";
import { cn } from "../lib/cn.ts";
import { PlainLink, type LinkComponent } from "../lib/link.tsx";

export interface AvatarProps { name: string; src?: string | null; size?: number; /** "brand" is a rounded square for businesses; "person" is round. */ shape?: "person" | "brand"; className?: string }

export function Avatar({ name, src, size = 32, shape = "person", className }: AvatarProps) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]!.toUpperCase()).join("");
  return (
    <span role="img" aria-label={name} className={cn("relative inline-flex shrink-0 select-none items-center justify-center overflow-hidden font-[660]", shape === "brand" ? "bg-accent text-on-accent" : "bg-accent-soft text-accent-ink", className)} style={{ width: size, height: size, fontSize: size * 0.38, fontStretch: "108%", borderRadius: shape === "person" ? "50%" : size * 0.26 }}>
      <span aria-hidden>{initials}</span>
      {src && <img src={src} alt="" className="absolute inset-0 size-full object-cover" />}
    </span>
  );
}

export interface KeyValueItem { label: ReactNode; value: ReactNode; hint?: ReactNode }
export interface KeyValueProps { items: KeyValueItem[]; /** "rows" for a list, "columns" to set facts side by side. */ layout?: "rows" | "columns"; className?: string }

export function KeyValue({ items, layout = "rows", className }: KeyValueProps) {
  if (layout === "columns") {
    return (
      <dl className={cn("flex flex-wrap gap-x-9 gap-y-4", className)}>
        {items.map((item, i) => (
          <div key={i} className="min-w-0">
            <dt className="type-note text-ink-2">{item.label}</dt>
            <dd className="type-subheading mt-0.5">{item.value}</dd>
            {item.hint && <dd className="type-note text-ink-3">{item.hint}</dd>}
          </div>
        ))}
      </dl>
    );
  }
  return (
    <dl className={cn("divide-y divide-line", className)}>
      {items.map((item, i) => (
        <div key={i} className="flex items-baseline justify-between gap-6 py-2.5">
          <dt className="shrink-0 text-ink-2">{item.label}</dt>
          <dd className="min-w-0 text-right font-[540]">
            {item.value}
            {item.hint && <span className="type-note block text-ink-3">{item.hint}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export interface Crumb { label: ReactNode; href?: string }
export interface BreadcrumbProps { items: Crumb[]; Link?: LinkComponent; className?: string }

/** The way back up. The last item is where you are. On a phone only the level above shows. */
export function Breadcrumb({ items, Link = PlainLink, className }: BreadcrumbProps) {
  const last = items.length - 1;
  return (
    <nav aria-label="Breadcrumb" className={cn("min-w-0", className)}>
      <ol className="flex min-w-0 items-center text-sm">
        {items.map((item, i) => (
          <li key={i} className={cn("flex min-w-0 items-center", i < last - 1 && "max-sm:hidden", i === last && "max-sm:hidden")}>
            {i > 0 && <span aria-hidden className={cn("mx-2 h-3.5 w-[1.5px] shrink-0 rotate-[18deg] bg-line-strong", i === last - 1 && "max-sm:hidden")} />}
            {i === last || !item.href ? (
              <span aria-current={i === last ? "page" : undefined} className={cn("truncate", i === last ? "font-[560] text-ink" : "text-ink-2")}>{item.label}</span>
            ) : (
              <Link href={item.href} className="flex items-center gap-1 truncate rounded-[4px] text-ink-2 hover:text-ink hover:underline">
                <svg aria-hidden viewBox="0 0 12 12" className="size-3 shrink-0 sm:hidden" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M7.5 2 3.5 6l4 4" /></svg>
                {item.label}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export interface PageHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  /** Status, a Demo badge, dates. Sits on the title line. */
  meta?: ReactNode;
  breadcrumb?: ReactNode;
  /** The one main action of the page. */
  action?: ReactNode;
  /** Anything else, quieter, before the main action. */
  secondary?: ReactNode;
  className?: string;
}

export function PageHeader({ title, description, meta, breadcrumb, action, secondary, className }: PageHeaderProps) {
  return (
    <header className={cn("flex flex-col gap-3", className)}>
      {breadcrumb}
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div className="min-w-0 max-w-reading flex-1 basis-80">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
            <h1 className="type-title">{title}</h1>
            {meta}
          </div>
          {description && <p className="mt-2 text-ink-2">{description}</p>}
        </div>
        {(action || secondary) && (
          <div className="flex shrink-0 flex-wrap items-center gap-2 max-sm:w-full max-sm:[&>*]:flex-1">
            {secondary}
            {action}
          </div>
        )}
      </div>
    </header>
  );
}

export interface StickyActionBarProps {
  /** What the action is about: a total, how many ads, what is left to do. */
  children?: ReactNode;
  action: ReactNode;
  secondary?: ReactNode;
  className?: string;
}

/** The screen's main action, always within reach: bottom right on desktop, pinned to the bottom on a phone. */
export function StickyActionBar({ children, action, secondary, className }: StickyActionBarProps) {
  return (
    <div data-action-bar className={cn("sticky bottom-[calc(var(--tab-bar,0px)+0px)] z-30 -mx-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 bg-raised px-4 py-3 shadow-[0_-1px_0_var(--line),0_-14px_30px_-18px_color-mix(in_oklab,var(--shadow-color)_26%,transparent)] md:bottom-4 md:mx-0 md:rounded-panel md:py-3 md:pl-5 md:pr-3 md:shadow-float", className)}>
      <div className="min-w-0 flex-1 basis-52">{children}</div>
      <div className="flex items-center gap-2 max-md:w-full max-md:flex-wrap-reverse max-md:[&>*]:grow max-md:[&>*:last-child:not(:first-child)]:grow-[999]">
        {secondary}
        {action}
      </div>
    </div>
  );
}

/** Grey shapes in the size of what is coming. Use the Lineup instead when ads are coming. */
export function Skeleton({ className, style, lines }: { className?: string; style?: CSSProperties; /** Draws this many lines of text. */ lines?: number }) {
  const look = "animate-breathe rounded-chip bg-[color-mix(in_oklab,var(--ink)_9%,transparent)] motion-reduce:animate-none";
  if (lines) {
    return (
      <span aria-hidden className={cn("flex flex-col gap-2.5", className)} style={style}>
        {Array.from({ length: lines }, (_, i) => <span key={i} className={cn(look, "h-[11px] rounded-[4px]")} style={{ width: i === lines - 1 && lines > 1 ? "58%" : `${96 - ((i * 7) % 15)}%` }} />)}
      </span>
    );
  }
  return <span aria-hidden className={cn("block", look, className)} style={style} />;
}

export interface ProgressLineProps { /** 0 to 1. Leave out when there is no way to know. */ value?: number; label: string; /** Words under the line, for example "3 of 12 ads ready". */ note?: ReactNode; tone?: "accent" | "good" | "warn" | "bad"; className?: string }

const lineTone = { accent: "brand-fill", good: "bg-good", warn: "bg-warn", bad: "bg-bad" };

export function ProgressLine({ value, label, note, tone = "accent", className }: ProgressLineProps) {
  const known = value !== undefined;
  return (
    <div className={className}>
      <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={known ? Math.round(value * 100) : undefined} className="relative h-1.5 w-full overflow-hidden rounded-full bg-[color-mix(in_oklab,var(--ink)_11%,transparent)]">
        {known ? (
          <span className={cn("block h-full rounded-full transition-[width] duration-420", lineTone[tone])} style={{ width: `${Math.min(1, Math.max(0, value)) * 100}%` }} />
        ) : (
          <span className={cn("block h-full w-1/4 animate-slide rounded-full motion-reduce:w-full motion-reduce:animate-none motion-reduce:opacity-40", lineTone[tone])} />
        )}
      </div>
      {note && <p className="type-note mt-2 text-ink-2">{note}</p>}
    </div>
  );
}
