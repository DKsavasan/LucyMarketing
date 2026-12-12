"use client";
import { useEffect, useRef, useState } from "react";
import { cn, currencySymbol } from "@marketone/ui";

const read = (text: string): number | null => { const n = Number.parseFloat(text.replace(/[^\d.]/g, "")); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null; };
const show = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

/** An amount typed straight into a sentence. Saved when you leave it or press Enter; Escape puts it back. */
export function InlineMoney({ value, currency, label, disabled, onSave }: { value: number; currency: string; label: string; disabled?: boolean; onSave: (n: number) => void }) {
  const [text, setText] = useState(show(value)), editing = useRef(false), dropped = useRef(false), symbol = currencySymbol(currency);
  useEffect(() => { if (!editing.current) setText(show(value)); }, [value]);
  if (disabled) return <b className="font-[inherit]">{symbol}{show(value)}</b>;
  const done = () => {
    editing.current = false;
    const n = read(text);
    if (dropped.current || !n || n === value) { dropped.current = false; setText(show(value)); return; }
    setText(show(n)); onSave(n);
  };
  return (
    <span className="inline-grid max-w-full rounded-[5px] align-baseline underline decoration-accent-line decoration-[0.07em] underline-offset-[0.16em] transition-colors duration-140 focus-within:bg-accent-soft focus-within:shadow-[0_0_0_2px_var(--accent-ink)] hover:bg-accent-soft hover:decoration-accent-ink">
      <span aria-hidden className="invisible col-start-1 row-start-1 whitespace-pre">{symbol}{text || "0"}</span>
      <label className="col-start-1 row-start-1 flex cursor-text">
        <span aria-hidden className="underline [text-decoration:inherit]">{symbol}</span>
        <input
          value={text} inputMode="decimal" autoComplete="off" aria-label={label} size={1} onFocus={(e) => { editing.current = true; e.currentTarget.select(); }} onChange={(e) => setText(e.target.value)} onBlur={done}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") { dropped.current = true; e.currentTarget.blur(); }
            if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
            e.preventDefault();
            const step = e.shiftKey ? 10 : 1;
            setText(show(Math.max(1, (read(text) ?? 0) + (e.key === "ArrowUp" ? step : -step))));
          }}
          className={cn("w-0 min-w-0 flex-1 bg-transparent p-0 text-inherit underline outline-none [font:inherit] [letter-spacing:inherit] [text-decoration:inherit]")}
        />
      </label>
    </span>
  );
}
