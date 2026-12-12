"use client";
import { DropdownMenu as M, Popover as P, Tooltip as T } from "radix-ui";
import type { ReactNode } from "react";
import { cn } from "../lib/cn.ts";
import type { LinkComponent } from "../lib/link.tsx";
import { PlainLink } from "../lib/link.tsx";
import { floatingPanel, listItem } from "./select.tsx";

type Side = "top" | "right" | "bottom" | "left";
type Align = "start" | "center" | "end";

export interface TooltipProps { content: ReactNode; children: ReactNode; side?: Side; align?: Align; open?: boolean; delay?: number }

/** A short note on hover or keyboard focus. The child must be focusable; never put the only copy of something here. */
export function Tooltip({ content, children, side = "top", align = "center", open, delay = 250 }: TooltipProps) {
  return (
    <T.Provider delayDuration={delay} skipDelayDuration={200}>
      <T.Root open={open}>
        <T.Trigger asChild>{children}</T.Trigger>
        <T.Portal>
          <T.Content side={side} align={align} sideOffset={6} collisionPadding={10} className="z-[70] max-w-64 animate-fade-in rounded-[7px] bg-ink px-2.5 py-1.5 text-sm font-[480] leading-snug text-ground">
            {content}
          </T.Content>
        </T.Portal>
      </T.Root>
    </T.Provider>
  );
}

export interface PopoverProps { trigger: ReactNode; children: ReactNode; side?: Side; align?: Align; open?: boolean; onOpenChange?: (open: boolean) => void; className?: string; "aria-label"?: string }

export function Popover({ trigger, children, side = "bottom", align = "start", open, onOpenChange, className, "aria-label": ariaLabel }: PopoverProps) {
  return (
    <P.Root open={open} onOpenChange={onOpenChange}>
      <P.Trigger asChild>{trigger}</P.Trigger>
      <P.Portal>
        <P.Content aria-label={ariaLabel} side={side} align={align} sideOffset={6} collisionPadding={12} className={cn(floatingPanel, "max-h-[var(--radix-popover-content-available-height)] w-72 max-w-[calc(100vw-24px)] overflow-auto p-4", className)}>
          {children}
        </P.Content>
      </P.Portal>
    </P.Root>
  );
}

export type MenuEntry =
  | { type?: "item"; label: ReactNode; icon?: ReactNode; hint?: ReactNode; shortcut?: string; href?: string; onSelect?: () => void; disabled?: boolean; danger?: boolean; checked?: boolean }
  | { type: "separator" }
  | { type: "heading"; label: ReactNode };
export interface MenuProps { trigger: ReactNode; items: MenuEntry[]; side?: Side; align?: Align; className?: string; Link?: LinkComponent }

export function Menu({ trigger, items, side = "bottom", align = "end", className, Link = PlainLink }: MenuProps) {
  return (
    <M.Root>
      <M.Trigger asChild>{trigger}</M.Trigger>
      <M.Portal>
        <M.Content side={side} align={align} sideOffset={6} collisionPadding={12} loop className={cn(floatingPanel, "max-h-[var(--radix-dropdown-menu-content-available-height)] min-w-52 max-w-[min(320px,calc(100vw-24px))] overflow-auto p-1.5", className)}>
          {items.map((item, i) => {
            if (item.type === "separator") return <M.Separator key={i} className="mx-2.5 my-1.5 h-px bg-line" />;
            if (item.type === "heading") return <M.Label key={i} className="type-note px-2.5 pb-1 pt-2 text-ink-3">{item.label}</M.Label>;
            const body = (
              <>
                {item.icon && <span className={cn("flex shrink-0 text-[17px]", !item.danger && !item.disabled && "text-ink-2")}>{item.icon}</span>}
                <span className="min-w-0 flex-1">
                  {item.label}
                  {item.hint && <span className="type-note block text-ink-2">{item.hint}</span>}
                </span>
                {item.checked && <span aria-hidden className="h-3 w-2 rounded-[2.5px] bg-accent-ink" />}
                {item.shortcut && <kbd className="type-dense font-sans text-ink-3">{item.shortcut}</kbd>}
              </>
            );
            const look = cn(listItem, "data-[highlighted]:bg-sunken data-[disabled]:pointer-events-none data-[disabled]:text-ink-3", item.danger && "text-bad-ink data-[highlighted]:bg-bad-soft");
            return item.href ? (
              <M.Item key={i} asChild disabled={item.disabled} onSelect={item.onSelect} className={look}>
                <Link href={item.href}>{body}</Link>
              </M.Item>
            ) : (
              <M.Item key={i} disabled={item.disabled} onSelect={item.onSelect} className={look}>{body}</M.Item>
            );
          })}
        </M.Content>
      </M.Portal>
    </M.Root>
  );
}
