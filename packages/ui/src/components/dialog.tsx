"use client";
import { Dialog as D } from "radix-ui";
import type { ReactNode } from "react";
import { cn } from "../lib/cn.ts";
import { XIcon } from "../lib/icons.ts";
import { IconButton } from "./button.tsx";

interface ModalBase {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  /** Buttons, main one last. Stays in view while the content scrolls. */
  footer?: ReactNode;
  /** Stops an outside click or Escape from closing it, for work that would be lost. */
  persistent?: boolean;
  className?: string;
}

const scrim = "fixed inset-0 z-50 bg-[oklch(0.15_0.02_var(--h)/0.42)] data-[state=open]:animate-fade-in data-[state=closed]:opacity-0 data-[state=closed]:transition-opacity dark:bg-[oklch(0.08_0.01_var(--h)/0.62)]";
const bottomSheet = "max-sm:inset-x-0 max-sm:bottom-0 max-sm:max-h-[92dvh] max-sm:rounded-t-sheet max-sm:data-[state=open]:animate-drawer-in max-sm:data-[state=closed]:animate-drawer-out";

function Head({ title, description }: Pick<ModalBase, "title" | "description">) {
  return (
    <header className="flex shrink-0 items-start gap-4 px-5 pb-3 pt-5 sm:px-6 sm:pt-6">
      <div className="min-w-0 flex-1">
        <D.Title className="type-heading">{title}</D.Title>
        {description ? <D.Description className="mt-1 text-ink-2">{description}</D.Description> : null}
      </div>
      <D.Close asChild>
        <IconButton label="Close" size="sm" className="-mr-1.5 -mt-1"><XIcon /></IconButton>
      </D.Close>
    </header>
  );
}

const Foot = ({ children }: { children: ReactNode }) => (
  <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 px-5 pb-[max(20px,env(safe-area-inset-bottom))] pt-3 max-sm:flex-col-reverse max-sm:items-stretch sm:px-6 sm:pb-6">{children}</footer>
);

/** Focus goes to the panel, so a screen reader starts at its title. Mark a field with data-autofocus to start there instead. */
const startFocus = (e: Event) => {
  e.preventDefault();
  const panel = e.currentTarget as HTMLElement;
  (panel.querySelector<HTMLElement>("[data-autofocus]") ?? panel).focus();
};

const hold = (persistent?: boolean) => (persistent ? { onEscapeKeyDown: (e: Event) => e.preventDefault(), onPointerDownOutside: (e: Event) => e.preventDefault(), onInteractOutside: (e: Event) => e.preventDefault() } : {});

export interface DialogProps extends ModalBase { size?: "sm" | "md" | "lg" }
const widths = { sm: "sm:max-w-[420px]", md: "sm:max-w-[540px]", lg: "sm:max-w-[760px]" };

/** A question or a short task. On a phone it comes up from the bottom. */
export function Dialog({ open, onOpenChange, trigger, title, description, children, footer, persistent, size = "md", className }: DialogProps) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      {trigger && <D.Trigger asChild>{trigger}</D.Trigger>}
      <D.Portal>
        <D.Overlay className={scrim} />
        <D.Content
          {...(description ? {} : { "aria-describedby": undefined })}
          {...hold(persistent)}
          onOpenAutoFocus={startFocus}
          className={cn("fixed z-50 flex flex-col bg-raised text-ink shadow-float outline-none", bottomSheet, "sm:left-1/2 sm:top-[46%] sm:max-h-[86dvh] sm:w-[calc(100vw-48px)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-sheet sm:data-[state=open]:animate-fade-in", widths[size], className)}
        >
          <Head title={title} description={description} />
          {children && <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-3 pt-1 sm:px-6">{children}</div>}
          {footer && <Foot>{footer}</Foot>}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

export interface SheetProps extends ModalBase { size?: "md" | "lg" }

/** Detail next to the page: from the right on desktop, from the bottom on a phone. */
export function Sheet({ open, onOpenChange, trigger, title, description, children, footer, persistent, size = "md", className }: SheetProps) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      {trigger && <D.Trigger asChild>{trigger}</D.Trigger>}
      <D.Portal>
        <D.Overlay className={scrim} />
        <D.Content
          {...(description ? {} : { "aria-describedby": undefined })}
          {...hold(persistent)}
          onOpenAutoFocus={startFocus}
          className={cn(
            "fixed z-50 flex flex-col bg-raised text-ink shadow-float outline-none",
            bottomSheet,
            "sm:bottom-3 sm:right-3 sm:top-3 sm:rounded-sheet sm:data-[state=open]:animate-sheet-in sm:data-[state=closed]:animate-sheet-out",
            size === "lg" ? "sm:w-[min(720px,calc(100vw-48px))]" : "sm:w-[min(460px,calc(100vw-48px))]",
            className,
          )}
        >
          <Head title={title} description={description} />
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5 pt-1 sm:px-6">{children}</div>
          {footer && <div className="shadow-[0_-1px_0_var(--line)]"><Foot>{footer}</Foot></div>}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
