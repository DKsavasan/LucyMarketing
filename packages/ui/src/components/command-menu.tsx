"use client";
import { Command } from "cmdk";
import { Dialog as D } from "radix-ui";
import { useEffect, type ReactNode } from "react";
import { cn } from "../lib/cn.ts";
import { MagnifyingGlassIcon } from "../lib/icons.ts";
import { listItem } from "./select.tsx";

export interface CommandItem { id: string; label: string; hint?: ReactNode; icon?: ReactNode; keywords?: string[]; shortcut?: string; onSelect: () => void }
export interface CommandGroup { heading?: string; items: CommandItem[] }
export interface CommandMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groups: CommandGroup[];
  placeholder?: string;
  emptyText?: string;
  /** Opens with Command+K or Control+K. */
  hotkey?: boolean;
}

export function CommandMenu({ open, onOpenChange, groups, placeholder = "Find a campaign, an ad or a setting", emptyText = "Nothing matches. Try a shorter word.", hotkey = true }: CommandMenuProps) {
  useEffect(() => {
    if (!hotkey) return;
    const listen = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, [hotkey, open, onOpenChange]);

  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-[oklch(0.15_0.02_var(--h)/0.42)] data-[state=open]:animate-fade-in" />
        <D.Content aria-describedby={undefined} className="fixed left-1/2 top-[14vh] z-50 w-[min(600px,calc(100vw-24px))] -translate-x-1/2 overflow-hidden rounded-sheet bg-raised text-ink shadow-float outline-none data-[state=open]:animate-fade-in">
          <D.Title className="sr-only">Search and jump to</D.Title>
          <Command loop label="Search and jump to">
            <div className="flex items-center gap-3 border-b border-line px-5">
              <MagnifyingGlassIcon aria-hidden className="size-5 shrink-0 text-ink-3" />
              <Command.Input placeholder={placeholder} className="h-14 w-full bg-transparent text-lg outline-none" />
            </div>
            <Command.List className="max-h-[min(420px,60vh)] overflow-y-auto p-2">
              <Command.Empty className="px-3 py-10 text-center text-ink-2">{emptyText}</Command.Empty>
              {groups.map((g, i) => (
                <Command.Group key={g.heading ?? i} heading={g.heading} className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:text-sm [&_[cmdk-group-heading]]:text-ink-3">
                  {g.items.map((item) => (
                    <Command.Item key={item.id} value={`${item.label} ${item.id}`} keywords={item.keywords} onSelect={() => { onOpenChange(false); item.onSelect(); }} className={cn(listItem, "gap-3 px-3 py-2.5 data-[selected=true]:bg-accent-soft")}>
                      {item.icon && <span className="flex shrink-0 text-[19px] text-ink-2">{item.icon}</span>}
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      {item.hint && <span className="type-note shrink-0 text-ink-2">{item.hint}</span>}
                      {item.shortcut && <kbd className="type-dense font-sans text-ink-3">{item.shortcut}</kbd>}
                    </Command.Item>
                  ))}
                </Command.Group>
              ))}
            </Command.List>
          </Command>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
