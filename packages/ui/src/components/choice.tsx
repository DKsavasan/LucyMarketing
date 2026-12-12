"use client";
import { Checkbox as C, RadioGroup as R, Switch as W } from "radix-ui";
import { useId, type ReactNode } from "react";
import { cn } from "../lib/cn.ts";
import { useFieldProps } from "./field.tsx";

/** The app's "chosen" mark: a small portrait frame that fills. */
function ChoiceFrame({ on, square, className }: { on: boolean; square?: boolean; className?: string }) {
  return (
    <span aria-hidden className={cn("flex shrink-0 items-center justify-center transition-[background-color,box-shadow] duration-140", square ? "size-5 rounded-chip" : "h-[22px] w-4 rounded-[5px]", on ? "bg-accent text-on-accent shadow-[inset_0_0_0_1.5px_color-mix(in_oklab,var(--accent-ink)_70%,transparent)]" : "bg-raised shadow-[inset_0_0_0_1.5px_var(--edge)] group-disabled:shadow-[inset_0_0_0_1.5px_var(--line-strong)]", className)}>
      <Tick on={on} />
    </span>
  );
}

function Tick({ on }: { on: boolean }) {
  return (
    <svg viewBox="0 0 12 12" className="size-3" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2.2 6.4 4.8 9 9.8 3.4" pathLength={1} strokeDasharray={1} strokeDashoffset={on ? 0 : 1} className="transition-[stroke-dashoffset] duration-220" opacity={on ? 1 : 0} />
    </svg>
  );
}

export interface Choice<V extends string = string> {
  value: V;
  title: ReactNode;
  /** One line: why someone would pick this. */
  reason?: ReactNode;
  icon?: ReactNode;
  /** A short tag next to the title, for example "Suggested". */
  tag?: ReactNode;
  /** Right-hand side: a price, a count, platform marks. */
  aside?: ReactNode;
  disabled?: boolean;
}

interface ChoiceCardsBase<V extends string> { options: Choice<V>[]; columns?: 1 | 2 | 3; disabled?: boolean; className?: string; "aria-label"?: string; "aria-labelledby"?: string }
export type ChoiceCardsProps<V extends string = string> = ChoiceCardsBase<V> &
  ({ multiple?: false; value: V | null; onChange: (value: V) => void } | { multiple: true; value: V[]; onChange: (value: V[]) => void });

const cardLook =
  "group relative flex min-h-14 w-full gap-3 rounded-panel px-4 py-3.5 text-left transition-[background-color,box-shadow] duration-140 data-[state=checked]:bg-accent-soft data-[state=checked]:shadow-[inset_0_0_0_2px_var(--accent-ink)] enabled:data-[state=unchecked]:bg-raised data-[state=unchecked]:shadow-[inset_0_0_0_1px_var(--line-strong)] enabled:data-[state=unchecked]:hover:shadow-[inset_0_0_0_1px_var(--ink-2)] disabled:cursor-not-allowed disabled:text-ink-3 disabled:data-[state=unchecked]:shadow-[inset_0_0_0_1px_var(--line)] [&:disabled_img,&:disabled_svg]:opacity-60";
const gridLook = { 1: "", 2: "sm:grid-cols-2", 3: "sm:grid-cols-2 lg:grid-cols-3" };

function ChoiceBody({ option, on, square }: { option: Choice; on: boolean; square?: boolean }) {
  return (
    <>
      <ChoiceFrame on={on} square={square} className={option.reason ? "mt-0.5" : undefined} />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-base leading-[1.45] font-[600]">
          {option.icon && <span className="flex shrink-0 text-[18px]">{option.icon}</span>}
          {option.title}
          {option.tag && <span className="rounded-chip bg-accent px-1.5 py-0.5 text-xs font-[600] leading-tight text-on-accent">{option.tag}</span>}
        </span>
        {option.reason && <span className={cn("type-note mt-0.5 block", option.disabled ? "text-ink-3" : "text-ink-2")}>{option.reason}</span>}
      </span>
      {option.aside && <span className="type-dense shrink-0 self-center text-ink-2">{option.aside}</span>}
    </>
  );
}

/** Tappable answers. One pick behaves as a radio group, several as checkboxes. */
export function ChoiceCards<V extends string = string>(props: ChoiceCardsProps<V>) {
  const { options, columns = 1, disabled, className } = props;
  const label = { "aria-label": props["aria-label"], "aria-labelledby": props["aria-labelledby"] };
  const grid = cn("grid gap-2", gridLook[columns], className);
  if (props.multiple) {
    return (
      <div role="group" {...label} className={grid}>
        {options.map((o) => {
          const on = props.value.includes(o.value);
          return (
            <C.Root key={o.value} checked={on} disabled={disabled || o.disabled} onCheckedChange={() => props.onChange(on ? props.value.filter((v) => v !== o.value) : [...props.value, o.value])} className={cn(cardLook, o.reason ? "items-start" : "items-center")}>
              <ChoiceBody option={o} on={on} square />
            </C.Root>
          );
        })}
      </div>
    );
  }
  return (
    <R.Root {...label} value={props.value ?? ""} onValueChange={(v) => props.onChange(v as V)} disabled={disabled} className={grid}>
      {options.map((o) => (
        <R.Item key={o.value} value={o.value} disabled={o.disabled} className={cn(cardLook, o.reason ? "items-start" : "items-center")}>
          <ChoiceBody option={o} on={props.value === o.value} />
        </R.Item>
      ))}
    </R.Root>
  );
}

export interface CheckboxProps {
  checked: boolean | "indeterminate";
  onChange: (checked: boolean) => void;
  label?: ReactNode;
  hint?: ReactNode;
  disabled?: boolean;
  id?: string;
  name?: string;
  className?: string;
  "aria-label"?: string;
}

export function Checkbox({ checked, onChange, label, hint, disabled, id, name, className, "aria-label": ariaLabel }: CheckboxProps) {
  const auto = useId();
  const field = useFieldProps({ id });
  const boxId = field.id ?? auto;
  const on = checked !== false;
  const box = (
    <C.Root
      id={boxId}
      name={name}
      checked={checked}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-invalid={field["aria-invalid"]}
      aria-describedby={hint ? `${boxId}-hint` : field["aria-describedby"]}
      onCheckedChange={(v) => onChange(v === true)}
      className={cn(
        "flex size-5 shrink-0 items-center justify-center rounded-chip transition-[background-color,box-shadow] duration-140 disabled:cursor-not-allowed disabled:opacity-50",
        on ? "bg-accent text-on-accent shadow-[inset_0_0_0_1.5px_color-mix(in_oklab,var(--accent-ink)_70%,transparent)]" : "bg-raised shadow-[inset_0_0_0_1.5px_var(--edge)] hover:shadow-[inset_0_0_0_1.5px_var(--ink)]",
        field["aria-invalid"] && "shadow-[inset_0_0_0_1.5px_var(--bad)]",
        !label && className,
      )}
    >
      {checked === "indeterminate" ? <span className="h-[2.5px] w-2.5 rounded-full bg-current" /> : <Tick on={on} />}
    </C.Root>
  );
  if (!label) return box;
  return (
    <div className={cn("flex items-start gap-2.5", className)}>
      <span className="flex h-[1.5em] items-center">{box}</span>
      <label htmlFor={boxId} className={cn("min-w-0", disabled && "cursor-not-allowed text-ink-3")}>
        {label}
        {hint && <span id={`${boxId}-hint`} className="type-note block text-ink-2">{hint}</span>}
      </label>
    </div>
  );
}

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: ReactNode;
  hint?: ReactNode;
  disabled?: boolean;
  /** "end" puts the switch at the far right, for settings lists. */
  side?: "start" | "end";
  id?: string;
  name?: string;
  className?: string;
  "aria-label"?: string;
}

export function Switch({ checked, onChange, label, hint, disabled, side = "start", id, name, className, "aria-label": ariaLabel }: SwitchProps) {
  const auto = useId();
  const field = useFieldProps({ id });
  const switchId = field.id ?? auto;
  const control = (
    <W.Root
      id={switchId}
      name={name}
      checked={checked}
      disabled={disabled}
      onCheckedChange={onChange}
      aria-label={ariaLabel}
      aria-describedby={hint ? `${switchId}-hint` : undefined}
      className={cn(
        "group relative h-6 w-10 shrink-0 rounded-[8px] transition-[background-color,box-shadow] duration-140 disabled:cursor-not-allowed disabled:opacity-50",
        checked ? "bg-accent shadow-[inset_0_0_0_1.5px_color-mix(in_oklab,var(--accent-ink)_70%,transparent)] hover:bg-accent-hover" : "bg-raised shadow-[inset_0_0_0_1.5px_var(--edge)] hover:shadow-[inset_0_0_0_1.5px_var(--ink)]",
        !label && className,
      )}
    >
      <W.Thumb
        className={cn(
          "absolute left-[5px] top-[4.5px] block h-[15px] rounded-[4px] transition-[transform,width,background-color] duration-220",
          checked ? "w-[11px] translate-x-[19px] bg-on-accent" : "w-[11px] bg-edge group-hover:bg-ink",
        )}
      />
    </W.Root>
  );
  if (!label) return control;
  return (
    <div className={cn("flex items-start gap-3", side === "end" && "flex-row-reverse justify-between", className)}>
      <span className="flex h-[1.5em] items-center">{control}</span>
      <label htmlFor={switchId} className={cn("min-w-0", disabled && "cursor-not-allowed text-ink-3")}>
        <span className={cn(hint && "font-[560]")}>{label}</span>
        {hint && <span id={`${switchId}-hint`} className="type-note block text-ink-2">{hint}</span>}
      </label>
    </div>
  );
}
