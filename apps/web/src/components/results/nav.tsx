"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryStates } from "nuqs";
import { createContext, use, useCallback, useMemo, useTransition, type AnchorHTMLAttributes, type MouseEvent, type ReactNode } from "react";
import { cn } from "@marketone/ui";
import { resultsHref, resultsParsers, type ResultsState } from "@/lib/results-params.ts";

interface Nav {
  /** What the address says now, a moment ahead of the numbers on screen. */
  state: ResultsState;
  /** New numbers are on their way. */
  pending: boolean;
  set: (patch: Partial<ResultsState>, o?: { replace?: boolean }) => void;
  go: (href: string) => void;
  hrefWith: (patch: Partial<ResultsState>) => string;
}
const Context = createContext<Nav | null>(null);

/** Every control on the results screen changes the address. The old numbers stay on screen, dimmed, until the new ones are here. */
export function ResultsNav({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [state, setState] = useQueryStates(resultsParsers, { shallow: false, scroll: false, history: "push", startTransition });
  const set = useCallback<Nav["set"]>((patch, o) => void setState(patch, o?.replace ? { history: "replace" } : undefined), [setState]);
  const go = useCallback((href: string) => startTransition(() => router.push(href)), [router]);
  const value = useMemo<Nav>(() => ({ state, pending, set, go, hrefWith: (patch) => resultsHref(state, patch) }), [state, pending, set, go]);
  return <Context value={value}>{children}</Context>;
}

export function useResults(): Nav {
  const nav = use(Context);
  if (!nav) throw new Error("useResults needs ResultsNav above it");
  return nav;
}

/** A link to another zoom of this screen. It keeps the page in place while the next numbers load. */
export function ZoomLink({ href, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; children?: ReactNode }) {
  const { go } = useResults();
  return (
    <Link
      href={href} {...rest}
      onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(e);
        if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        go(href);
      }}
    />
  );
}

/** Dims what is about to be replaced, after a moment, so quick changes do not flicker. */
export function Fresh({ children, className }: { children: ReactNode; className?: string }) {
  const { pending } = useResults();
  return (
    <div aria-busy={pending || undefined} className={cn("transition-opacity", pending && "pointer-events-none opacity-45 delay-100", className)}>
      {children}
    </div>
  );
}

export function PendingLine() {
  const { pending } = useResults();
  return (
    <div aria-hidden className={cn("pointer-events-none fixed inset-x-0 top-0 z-50 h-[3px] overflow-hidden opacity-0 transition-opacity", pending && "opacity-100 delay-150")}>
      {pending && <span className="block h-full w-1/4 animate-slide bg-accent-ink motion-reduce:w-full motion-reduce:animate-none" />}
    </div>
  );
}
