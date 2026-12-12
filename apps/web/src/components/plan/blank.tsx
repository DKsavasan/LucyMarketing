"use client";
import type { HTMLAttributes, KeyboardEvent, Ref } from "react";
import { cn } from "@marketone/ui";

export const blankLook = "rounded-[5px] underline decoration-accent-line decoration-[0.07em] underline-offset-[0.16em] [box-decoration-break:clone] [-webkit-box-decoration-break:clone] transition-colors duration-140 hover:bg-accent-soft hover:decoration-accent-ink data-[state=open]:bg-accent-soft data-[state=open]:decoration-accent-ink";

/** A value inside a sentence that opens its own editor. A span, not a button element, so long values wrap like the words around them. */
export function Blank({ label, className, onKeyDown, ref, ...rest }: HTMLAttributes<HTMLSpanElement> & { /** What it changes, for example "Dates". */ label: string; ref?: Ref<HTMLSpanElement> }) {
  const key = (e: KeyboardEvent<HTMLSpanElement>) => {
    onKeyDown?.(e);
    if (!e.defaultPrevented && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); e.currentTarget.click(); }
  };
  return <span ref={ref} role="button" tabIndex={0} title={`Change ${label}`} {...rest} onKeyDown={key} className={cn("cursor-pointer", blankLook, className)} />;
}
