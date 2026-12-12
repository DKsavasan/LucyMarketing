"use client";
import { Toaster as Sonner, toast as sonner, type ExternalToast } from "sonner";
import { ToneShape } from "./status.tsx";
import { WorkingMark } from "./button.tsx";

export interface ToastOptions { id?: string | number; description?: string; action?: { label: string; onClick: () => void }; duration?: number }

const opts = ({ action, ...rest }: ToastOptions = {}): ExternalToast => ({ ...rest, ...(action ? { action: { label: action.label, onClick: () => action.onClick() } } : {}) });

/** Says what just happened. For a change that can be taken back, pass an Undo action. */
export const toast = {
  show: (message: string, o?: ToastOptions) => sonner(message, opts(o)),
  good: (message: string, o?: ToastOptions) => sonner.success(message, opts(o)),
  warn: (message: string, o?: ToastOptions) => sonner.warning(message, opts(o)),
  bad: (message: string, o?: ToastOptions) => sonner.error(message, opts({ duration: 8000, ...o })),
  working: (message: string, o?: ToastOptions) => sonner.loading(message, opts(o)),
  dismiss: (id?: string | number) => sonner.dismiss(id),
};

/** Put once near the root of the app. */
export function Toaster() {
  return (
    <Sonner
      position="bottom-left"
      gap={8}
      offset={20}
      mobileOffset={{ bottom: 84, left: 12, right: 12 }}
      duration={5000}
      icons={{ success: <ToneShape tone="good" />, warning: <ToneShape tone="warn" />, error: <ToneShape tone="bad" />, loading: <WorkingMark className="text-[12px]" /> }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast: "flex w-full items-center gap-3 rounded-panel bg-ink py-3 pl-4 pr-3 font-sans text-ground shadow-float sm:w-[380px]",
          icon: "flex shrink-0 [&_svg]:size-3.5",
          content: "min-w-0 flex-1",
          title: "text-base font-[560] leading-snug",
          description: "type-note mt-0.5 opacity-75",
          actionButton: "h-8 shrink-0 rounded-[8px] px-3 text-sm font-[620] bg-[color-mix(in_oklab,var(--ground)_16%,transparent)] hover:bg-[color-mix(in_oklab,var(--ground)_26%,transparent)]",
        },
      }}
    />
  );
}
