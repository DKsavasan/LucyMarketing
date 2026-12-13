"use client";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "../lib/cn.ts";
import { addDays, daysBetween, previousRange, RANGE_PRESETS, resolvePreset, type DateRange, type DateRangeValue, type RangePreset } from "../lib/dates.ts";
import { useDates } from "../lib/use-dates.tsx";
import { CalendarBlankIcon, CaretDownIcon, CaretLeftIcon, CaretRightIcon, CheckIcon } from "../lib/icons.ts";
import { Button, IconButton } from "./button.tsx";
import { Switch } from "./choice.tsx";
import { Popover } from "./overlay.tsx";

export interface DateRangePickerProps {
  value: DateRangeValue;
  onChange: (value: DateRangeValue) => void;
  /** Today as YYYY-MM-DD. Pass the workspace's clock, which can differ from the browser's on demo data. */
  today: string;
  compare?: boolean;
  onCompareChange?: (compare: boolean) => void;
  presets?: RangePreset[];
  /** Earliest day with data. */
  min?: string;
  size?: "sm" | "md";
  align?: "start" | "end";
  className?: string;
}

export function DateRangePicker({ value, onChange, today, compare, onCompareChange, presets, min, size = "md", align = "start", className }: DateRangePickerProps) {
  const [open, setOpen] = useState(false), dates = useDates();
  const [custom, setCustom] = useState(value.preset === null);
  const list = RANGE_PRESETS.filter((p) => !presets || presets.includes(p.key));
  const label = list.find((p) => p.key === value.preset)?.label ?? dates.range(value);
  useEffect(() => {
    if (open) setCustom(value.preset === null);
  }, [open]);

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      align={align}
      aria-label="Dates"
      className="w-auto p-0"
      trigger={
        <Button size={size} className={className} icon={<CalendarBlankIcon aria-hidden className="size-[18px] text-ink-2" />} iconAfter={<CaretDownIcon aria-hidden weight="bold" className="size-3.5 text-ink-3" />}>
          <span>{label}</span>
          {compare && <span className="font-[430] text-ink-2 max-sm:hidden">vs {dates.range(previousRange(value))}</span>}
        </Button>
      }
    >
      <div className="flex max-sm:flex-col">
        <div className="w-full p-1.5 sm:w-52">
          <ul role="listbox" aria-label="Date range">
            {list.map((p) => {
              const on = value.preset === p.key;
              return (
                <li key={p.key} role="option" aria-selected={on}>
                  <button type="button" onClick={() => { onChange(resolvePreset(p.key, today)); setOpen(false); }} className="flex w-full items-center justify-between gap-3 rounded-control px-2.5 py-2 text-left hover:bg-sunken">
                    {p.label}
                    {on && <CheckIcon weight="bold" className="size-4 text-accent-ink" />}
                  </button>
                </li>
              );
            })}
            <li role="option" aria-selected={value.preset === null}>
              <button type="button" aria-expanded={custom} onClick={() => setCustom(!custom)} className={cn("flex w-full items-center justify-between rounded-control px-2.5 py-2 text-left hover:bg-sunken", custom && "bg-sunken")}>
                Pick dates
                {value.preset === null ? <CheckIcon weight="bold" className="size-4 text-accent-ink" /> : <CaretRightIcon weight="bold" className="size-3.5 text-ink-3" />}
              </button>
            </li>
          </ul>
          {onCompareChange && (
            <div className="mx-1 mt-1.5 border-t border-line px-1.5 pb-2 pt-3">
              <Switch side="end" checked={compare ?? false} onChange={onCompareChange} label="Compare" hint="With the days just before" />
            </div>
          )}
        </div>
        {custom && <Calendar value={value} today={today} min={min} onApply={(range) => { onChange({ ...range, preset: null }); setOpen(false); }} />}
      </div>
    </Popover>
  );
}

const monthStart = (day: string) => `${day.slice(0, 7)}-01`;
const shiftMonth = (first: string, by: number) => {
  const [y, m] = first.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 10);
};

function Calendar({ value, today, min, onApply }: { value: DateRange; today: string; min?: string; onApply: (range: DateRange) => void }) {
  const dates = useDates(), [month, setMonth] = useState(monthStart(value.to));
  const [from, setFrom] = useState(value.from);
  const [to, setTo] = useState<string | null>(value.to);
  const [focus, setFocus] = useState(value.to);
  const grid = useRef<HTMLDivElement>(null);
  const moved = useRef(false);

  useEffect(() => {
    if (moved.current) grid.current?.querySelector<HTMLButtonElement>(`[data-day="${focus}"]`)?.focus();
  }, [focus, month]);

  // Weeks start on Monday.
  const offset = (new Date(`${month}T00:00:00Z`).getUTCDay() + 6) % 7;
  const days = Array.from({ length: daysBetween(month, shiftMonth(month, 1)) }, (_, i) => addDays(month, i));
  const out = (day: string) => day > today || (min !== undefined && day < min);
  const pick = (day: string) => {
    if (to !== null || day < from) {
      setFrom(day);
      setTo(null);
    } else setTo(day);
  };
  const move = (e: KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (by === undefined) return;
    e.preventDefault();
    const next = addDays(focus, by);
    if (out(next)) return;
    moved.current = true;
    setFocus(next);
    if (monthStart(next) !== month) setMonth(monthStart(next));
  };
  const tabStop = days.includes(focus) ? focus : days.find((d) => !out(d));
  const end = to ?? from;

  return (
    <div className="w-full border-line p-3 max-sm:border-t sm:w-[292px] sm:border-l">
      <div className="mb-2 flex items-center justify-between">
        <IconButton size="sm" label="Month before" disabled={min !== undefined && month <= min} onClick={() => setMonth(shiftMonth(month, -1))}><CaretLeftIcon weight="bold" className="size-4" /></IconButton>
        <span aria-live="polite" className="font-[600]">{dates.day(month, { month: "long", year: "numeric" })}</span>
        <IconButton size="sm" label="Month after" disabled={shiftMonth(month, 1) > today} onClick={() => setMonth(shiftMonth(month, 1))}><CaretRightIcon weight="bold" className="size-4" /></IconButton>
      </div>
      <div ref={grid} onKeyDown={move} className="grid grid-cols-7 gap-y-0.5">
        {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => <span key={d} aria-hidden className="type-dense pb-1 text-center text-ink-3">{d}</span>)}
        {days.map((day, i) => {
          const edge = day === from || day === end;
          const inside = day > from && day < end;
          return (
            <button
              key={day}
              type="button"
              data-day={day}
              disabled={out(day)}
              tabIndex={day === tabStop ? 0 : -1}
              aria-pressed={edge || inside}
              aria-label={dates.day(day, { weekday: "long", day: "numeric", month: "long" })}
              onClick={() => { moved.current = false; setFocus(day); pick(day); }}
              style={i === 0 ? { gridColumnStart: offset + 1 } : undefined}
              className={cn("type-dense relative flex h-9 items-center justify-center text-[14px] disabled:text-ink-3 disabled:opacity-45", edge ? "rounded-chip bg-accent font-[640] text-on-accent" : inside ? "bg-accent-soft" : "rounded-chip enabled:hover:bg-sunken")}
            >
              {Number(day.slice(8))}
              {day === today && !edge && <span aria-hidden className="absolute bottom-1 h-[3px] w-3 rounded-full bg-accent-ink" />}
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex items-center justify-between gap-3">
        <span className="type-note text-ink-2">{to ? dates.range({ from, to }) : "Now pick the last day"}</span>
        <Button size="sm" variant="primary" disabled={!to} onClick={() => to && onApply({ from, to })}>Show</Button>
      </div>
    </div>
  );
}
