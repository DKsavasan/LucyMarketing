"use client";
import { Tabs as T, ToggleGroup as G } from "radix-ui";
import type { ReactNode } from "react";
import { cn } from "../lib/cn.ts";

export interface SegmentedOption<V extends string = string> { value: V; label: ReactNode; icon?: ReactNode; disabled?: boolean; /** Needed when the label is only an icon. */ "aria-label"?: string }
export interface SegmentedProps<V extends string = string> {
  options: SegmentedOption<V>[];
  value: V;
  onChange: (value: V) => void;
  size?: "sm" | "md";
  block?: boolean;
  className?: string;
  "aria-label": string;
}

/** Two to six choices where exactly one is always on. */
export function Segmented<V extends string = string>({ options, value, onChange, size = "md", block, className, "aria-label": ariaLabel }: SegmentedProps<V>) {
  return (
    <G.Root type="single" value={value} onValueChange={(v) => v && onChange(v as V)} aria-label={ariaLabel} className={cn("scrollbar-none inline-flex max-w-full items-stretch gap-0.5 overflow-x-auto rounded-control bg-[color-mix(in_oklab,var(--ink)_7%,transparent)] p-[3px]", block && "flex w-full", className)}>
      {options.map((o) => (
        <G.Item
          key={o.value}
          value={o.value}
          disabled={o.disabled}
          aria-label={o["aria-label"]}
          className={cn(
            "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[7px] font-[540] text-ink-2 transition-[background-color,color,box-shadow] duration-140 hover:text-ink disabled:cursor-not-allowed disabled:text-ink-3",
            "data-[state=on]:bg-raised data-[state=on]:font-[600] data-[state=on]:text-ink data-[state=on]:shadow-[0_0_0_1px_color-mix(in_oklab,var(--ink)_9%,transparent),0_1px_2px_color-mix(in_oklab,var(--shadow-color)_14%,transparent)]",
            size === "sm" ? "h-[26px] px-2.5 text-sm" : "h-[34px] px-3.5 text-base",
            block && "flex-1",
          )}
        >
          {o.icon && <span className="flex text-[1.15em]">{o.icon}</span>}
          {o.label}
        </G.Item>
      ))}
    </G.Root>
  );
}

export interface TabItem<V extends string = string> { value: V; label: ReactNode; count?: number; content?: ReactNode; disabled?: boolean }
export interface TabsProps<V extends string = string> { items: TabItem<V>[]; value: V; onChange: (value: V) => void; className?: string; contentClassName?: string; "aria-label"?: string }

/** Tabs stand on one baseline; the open one carries the weight. */
export function Tabs<V extends string = string>({ items, value, onChange, className, contentClassName, "aria-label": ariaLabel }: TabsProps<V>) {
  return (
    <T.Root value={value} onValueChange={(v) => onChange(v as V)} className={className}>
      <T.List aria-label={ariaLabel} className="scrollbar-none relative flex gap-6 overflow-x-auto shadow-[inset_0_-1px_0_var(--line-strong)]">
        {items.map((t) => (
          <T.Trigger
            key={t.value}
            value={t.value}
            disabled={t.disabled}
            className="relative flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap text-base font-[540] text-ink-2 outline-offset-[-3px] transition-colors after:absolute after:inset-x-0 after:bottom-0 after:h-[3px] after:rounded-t-[2px] hover:text-ink data-[state=active]:font-[620] data-[state=active]:text-ink data-[state=active]:after:bg-accent-ink disabled:cursor-not-allowed disabled:text-ink-3"
          >
            {t.label}
            {t.count !== undefined && <span className="type-dense text-ink-3">{t.count}</span>}
          </T.Trigger>
        ))}
      </T.List>
      {items.map((t) => t.content !== undefined && <T.Content key={t.value} value={t.value} className={cn("pt-5 outline-offset-4", contentClassName)}>{t.content}</T.Content>)}
    </T.Root>
  );
}
