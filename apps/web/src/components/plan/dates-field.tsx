"use client";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { CaretLeftIcon } from "@phosphor-icons/react/dist/ssr/CaretLeft";
import { CaretRightIcon } from "@phosphor-icons/react/dist/ssr/CaretRight";
import { addDays, Button, cn, daysBetween, IconButton, Popover, useDates } from "@marketone/ui";
import { Blank } from "./blank.tsx";
import type { Saved } from "./use-plan.ts";
import { plural } from "./words.ts";

const LENGTHS = [7, 14, 30];
const monthStart = (day: string) => `${day.slice(0, 7)}-01`;
const shiftMonth = (first: string, by: number) => { const [y, m] = first.split("-").map(Number) as [number, number]; return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 10); };

/** When it runs. Only days from today on can be picked; a campaign that already started keeps its first day. */
export function DatesField({ from, to, today, onSave }: { from: string; to: string; today: string; onSave: (from: string, to: string) => Promise<Saved> }) {
  const [open, setOpen] = useState(false), dates = useDates();
  return (
    <Popover open={open} onOpenChange={setOpen} aria-label="Dates" className="w-[312px] p-0" trigger={<Blank label="dates">{dates.range({ from, to })}</Blank>}>
      {open && <Calendar from={from} to={to} today={today} onSave={async (a, b) => { const r = await onSave(a, b); if (r.ok) setOpen(false); return r; }} />}
    </Popover>
  );
}

function Calendar({ from: firstFrom, to: firstTo, today, onSave }: { from: string; to: string; today: string; onSave: (from: string, to: string) => Promise<Saved> }) {
  const [from, setFrom] = useState(firstFrom);
  const [to, setTo] = useState<string | null>(firstTo);
  const [month, setMonth] = useState(monthStart(firstFrom < today ? today : firstFrom));
  const [focus, setFocus] = useState(firstFrom < today ? today : firstFrom);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const grid = useRef<HTMLDivElement>(null), moved = useRef(false);
  useEffect(() => { if (moved.current) grid.current?.querySelector<HTMLButtonElement>(`[data-day="${focus}"]`)?.focus(); }, [focus, month]);

  const offset = (new Date(`${month}T00:00:00Z`).getUTCDay() + 6) % 7, end = to ?? from, length = daysBetween(from, end) + 1;
  const days = Array.from({ length: daysBetween(month, shiftMonth(month, 1)) }, (_, i) => addDays(month, i));
  const pick = (day: string) => { setError(null); if (to !== null || day < from) { setFrom(day); setTo(null); } else setTo(day); };
  const lasts = (n: number) => { const start = from < today ? today : from; setFrom(start); setTo(addDays(start, n - 1)); setError(null); };
  const move = (e: KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (by === undefined) return;
    e.preventDefault();
    const next = addDays(focus, by);
    if (next < today) return;
    moved.current = true; setFocus(next);
    if (monthStart(next) !== month) setMonth(monthStart(next));
  };
  const save = async () => { if (!to) return; setBusy(true); const r = await onSave(from, to); setBusy(false); if (!r.ok) setError(r.message); };
  const dates = useDates(), stop = days.includes(focus) ? focus : days.find((d) => d >= today);

  return (
    <div className="type-body tracking-normal">
      <div className="flex gap-1.5 p-3 pb-2" role="group" aria-label="How long">
        {LENGTHS.map((n) => (
          <button key={n} type="button" aria-pressed={to !== null && length === n} onClick={() => lasts(n)} className={cn("h-8 flex-1 rounded-[8px] text-sm font-[560]", to !== null && length === n ? "bg-accent-soft shadow-[inset_0_0_0_1.5px_var(--accent-ink)]" : "shadow-[inset_0_0_0_1px_var(--line-strong)] hover:shadow-[inset_0_0_0_1px_var(--ink-2)]")}>{n === 7 ? "1 week" : n === 14 ? "2 weeks" : `${n} days`}</button>
        ))}
      </div>
      <div className="px-3 pb-3">
        <div className="mb-1 flex items-center justify-between">
          <IconButton size="sm" label="Month before" disabled={month <= monthStart(today)} onClick={() => setMonth(shiftMonth(month, -1))}><CaretLeftIcon weight="bold" className="size-4" /></IconButton>
          <span aria-live="polite" className="font-[600]">{dates.day(month, { month: "long", year: "numeric" })}</span>
          <IconButton size="sm" label="Month after" onClick={() => setMonth(shiftMonth(month, 1))}><CaretRightIcon weight="bold" className="size-4" /></IconButton>
        </div>
        <div ref={grid} onKeyDown={move} className="grid min-h-[254px] grid-cols-7 content-start gap-y-0.5">
          {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => <span key={d} aria-hidden className="type-dense pb-1 text-center text-ink-3">{d}</span>)}
          {days.map((day, i) => {
            const edge = day === from || day === end, inside = day > from && day < end;
            return (
              <button
                key={day} type="button" data-day={day} disabled={day < today} tabIndex={day === stop ? 0 : -1} aria-pressed={edge || inside}
                aria-label={dates.day(day, { weekday: "long", day: "numeric", month: "long" })} style={i === 0 ? { gridColumnStart: offset + 1 } : undefined}
                onClick={() => { moved.current = false; setFocus(day); pick(day); }}
                className={cn("type-dense relative flex h-9 items-center justify-center text-[14px] disabled:text-ink-3 disabled:opacity-45", edge ? "rounded-chip bg-accent font-[640] text-on-accent" : inside ? "bg-accent-soft" : "rounded-chip enabled:hover:bg-sunken")}
              >
                {Number(day.slice(8))}
                {day === today && !edge && <span aria-hidden className="absolute bottom-1 h-[3px] w-3 rounded-full bg-accent-ink" />}
              </button>
            );
          })}
        </div>
        <div className="mt-3 flex items-center justify-between gap-3">
          <span className={cn("type-note min-w-0", error ? "text-bad-ink" : "text-ink-2")} role={error ? "alert" : undefined}>{error ?? (to ? `${dates.range({ from, to })}, ${plural(length, "day")}` : "Now pick the last day")}</span>
          <Button size="sm" variant="primary" disabled={!to} loading={busy} onClick={() => void save()}>Use these</Button>
        </div>
      </div>
    </div>
  );
}
