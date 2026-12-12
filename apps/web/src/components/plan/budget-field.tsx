"use client";
import { useEffect, useRef, useState } from "react";
import { cn, currencySymbol, money } from "@marketone/ui";
import { blankLook } from "./blank.tsx";
import { moneyStep } from "./words.ts";

const read = (text: string): number | null => { const n = Number.parseFloat(text.replace(/[^\d.]/g, "")); return Number.isFinite(n) && n > 0 ? n : null; };
const show = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

/** The total, typed straight into the sentence. The whole plan follows while you type and is saved when you leave it. */
export function BudgetField({ value, currency, onPreview, onSave }: { value: number; currency: string; onPreview: (n: number | null) => void; onSave: (n: number) => void }) {
  const [text, setText] = useState(show(value));
  const [editing, setEditing] = useState(false);
  const start = useRef(value), input = useRef<HTMLInputElement>(null), dropped = useRef(false);
  useEffect(() => { if (!editing) setText(show(value)); }, [value, editing]);

  const change = (next: string) => { setText(next); const n = read(next); if (n) onPreview(n); };
  const done = () => {
    setEditing(false);
    const n = read(text);
    if (dropped.current || !n || n === start.current) { dropped.current = false; setText(show(start.current)); onPreview(null); return; }
    onSave(n);
  };
  return (
    <span className={cn("relative inline-grid max-w-full align-baseline", blankLook, "focus-within:bg-accent-soft focus-within:decoration-accent-ink focus-within:shadow-[0_0_0_2px_var(--accent-ink)]")}>
      <span aria-hidden className="invisible col-start-1 row-start-1 whitespace-pre">{currencySymbol(currency)}{text || "0"}</span>
      <span className="col-start-1 row-start-1 flex">
        <span aria-hidden className="underline [text-decoration:inherit]" onClick={() => input.current?.focus()}>{currencySymbol(currency)}</span>
        <input
          ref={input} value={text} inputMode="decimal" autoComplete="off" aria-label={`Total budget, ${money(value, currency)}`} title="Change the budget" size={1}
          onFocus={(e) => { start.current = value; setEditing(true); e.currentTarget.select(); }}
          onChange={(e) => change(e.target.value)} onBlur={done}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") { dropped.current = true; e.currentTarget.blur(); }
            if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
            e.preventDefault();
            const step = moneyStep(start.current) * 5 * (e.shiftKey ? 10 : 1);
            change(show(Math.max(step, (read(text) ?? 0) + (e.key === "ArrowUp" ? step : -step))));
          }}
          className="w-0 min-w-0 flex-1 bg-transparent p-0 text-inherit underline outline-none [font:inherit] [letter-spacing:inherit] [text-decoration:inherit]"
        />
      </span>
    </span>
  );
}
