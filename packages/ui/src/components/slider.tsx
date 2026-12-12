"use client";
import { Slider as S } from "radix-ui";
import type { ReactNode } from "react";
import { cn } from "../lib/cn.ts";
import { useFieldProps } from "./field.tsx";

export interface SliderMark { value: number; label?: ReactNode }
interface SliderBase {
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  marks?: SliderMark[];
  /** Turns the value into words for screen readers and the label over the handle. */
  format?: (value: number) => string;
  /** Shows the value above the handle. */
  showValue?: boolean;
  id?: string;
  className?: string;
  "aria-label"?: string;
}
export interface SliderProps extends SliderBase { value: number; onChange: (value: number) => void; onCommit?: (value: number) => void }
export interface RangeSliderProps extends SliderBase { value: [number, number]; onChange: (value: [number, number]) => void; onCommit?: (value: [number, number]) => void; minGap?: number }

function Track({ values, onValues, onCommit, min = 0, max = 100, step = 1, disabled, marks, format = String, showValue, id, className, "aria-label": ariaLabel, minGap }: SliderBase & { values: number[]; onValues: (v: number[]) => void; onCommit?: (v: number[]) => void; minGap?: number }) {
  const field = useFieldProps({ id });
  const at = (v: number) => `${((v - min) / (max - min)) * 100}%`;
  const names = values.length === 2 ? ["lowest", "highest"] : [""];
  return (
    <div className={cn("w-full px-[7px]", showValue && "pt-6", className)}>
      <S.Root min={min} max={max} step={step} value={values} onValueChange={onValues} onValueCommit={onCommit} disabled={disabled} minStepsBetweenThumbs={minGap ? Math.round(minGap / step) : values.length > 1 ? 1 : 0} className="relative flex h-7 w-full touch-none select-none items-center data-[disabled]:opacity-50">
        <S.Track className="relative h-1.5 w-full grow rounded-full bg-line-strong">
          <S.Range className="brand-fill absolute h-full rounded-full" />
          {marks?.map((m) => <span key={m.value} aria-hidden className="absolute -top-[3px] h-3 w-px -translate-x-1/2 bg-line-strong" style={{ left: at(m.value) }} />)}
        </S.Track>
        {values.map((v, i) => (
          <S.Thumb key={i} id={i === 0 ? field.id : undefined} aria-label={[ariaLabel, names[i]].filter(Boolean).join(", ") || undefined} aria-describedby={field["aria-describedby"]} aria-valuetext={format(v)} className="frame-grip relative block h-[22px] w-3.5 cursor-grab outline-offset-4 active:cursor-grabbing">
            {showValue && <span aria-hidden className="type-dense absolute bottom-full left-1/2 mb-1 -translate-x-1/2 whitespace-nowrap font-[600]">{format(v)}</span>}
          </S.Thumb>
        ))}
      </S.Root>
      {marks?.some((m) => m.label) && (
        <div aria-hidden className="relative h-4">
          {marks.map((m) => (
            <span key={m.value} className={cn("type-dense absolute whitespace-nowrap text-ink-3", m.value === min ? "-translate-x-[7px]" : m.value === max ? "-translate-x-[calc(100%-7px)]" : "-translate-x-1/2")} style={{ left: at(m.value) }}>{m.label}</span>
          ))}
        </div>
      )}
    </div>
  );
}

export function Slider({ value, onChange, onCommit, ...rest }: SliderProps) {
  return <Track {...rest} values={[value]} onValues={([v]) => v !== undefined && onChange(v)} onCommit={onCommit && (([v]) => v !== undefined && onCommit(v))} />;
}

export function RangeSlider({ value, onChange, onCommit, ...rest }: RangeSliderProps) {
  return <Track {...rest} values={value} onValues={(v) => onChange([v[0]!, v[1]!])} onCommit={onCommit && ((v) => onCommit([v[0]!, v[1]!]))} />;
}
