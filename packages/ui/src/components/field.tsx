"use client";
import { createContext, useContext, useEffect, useId, useRef, useState, type InputHTMLAttributes, type ReactNode, type Ref, type TextareaHTMLAttributes } from "react";
import { cn } from "../lib/cn.ts";
import { clamp, currencySymbol } from "../lib/format.ts";

interface FieldState { id: string; describedBy?: string; invalid: boolean; required?: boolean }
const FieldContext = createContext<FieldState | null>(null);

/** Props a control inside a Field needs. Explicit props on the control win. */
export function useFieldProps(props: { id?: string; "aria-describedby"?: string; "aria-invalid"?: unknown; required?: boolean }) {
  const field = useContext(FieldContext);
  return {
    id: props.id ?? field?.id,
    "aria-describedby": props["aria-describedby"] ?? field?.describedBy,
    "aria-invalid": (props["aria-invalid"] as boolean | undefined) ?? (field?.invalid || undefined),
    required: props.required ?? field?.required,
  };
}

export interface FieldProps {
  label: ReactNode;
  hint?: ReactNode;
  /** Says what is wrong and how to fix it. Replaces the hint. */
  error?: ReactNode;
  optional?: boolean;
  required?: boolean;
  /** Sits at the right end of the label line, for example a character count. */
  aside?: ReactNode;
  /** Keeps the label for screen readers only. */
  hideLabel?: boolean;
  id?: string;
  className?: string;
  children: ReactNode;
}

export function Field({ label, hint, error, optional, required, aside, hideLabel, id, className, children }: FieldProps) {
  const auto = useId();
  const fieldId = id ?? auto;
  const noteId = `${fieldId}-note`;
  const note = error ?? hint;
  return (
    <FieldContext value={{ id: fieldId, describedBy: note ? noteId : undefined, invalid: Boolean(error), required }}>
      <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
        <div className={cn("flex items-baseline justify-between gap-3", hideLabel && "sr-only")}>
          <label id={`${fieldId}-label`} htmlFor={fieldId} className="type-label text-ink">
            {label}
            {optional && <span className="font-[430] text-ink-3"> (optional)</span>}
          </label>
          {aside && <span className="type-dense text-ink-3">{aside}</span>}
        </div>
        {children}
        {note && (
          <p id={noteId} role={error ? "alert" : undefined} className={cn("type-note", error ? "flex gap-1.5 text-bad-ink" : "text-ink-2")}>
            {error && (
              <svg aria-hidden viewBox="0 0 12 12" className="mt-[3px] size-3 shrink-0">
                <path d="M6 .8 11.6 11H.4Z" fill="currentColor" />
                <path d="M6 4.4v3M6 9.1v.1" stroke="var(--surface)" strokeWidth="1.3" strokeLinecap="round" />
              </svg>
            )}
            <span>{note}</span>
          </p>
        )}
      </div>
    </FieldContext>
  );
}

/** The edge, fill and focus of everything you type into. */
export const controlLook =
  "w-full min-w-0 rounded-control bg-raised text-ink shadow-[inset_0_0_0_1px_var(--edge)] transition-[box-shadow,background-color] duration-140 hover:shadow-[inset_0_0_0_1px_var(--ink-2)] " +
  "focus-within:shadow-[inset_0_0_0_2px_var(--accent-ink)] focus-within:hover:shadow-[inset_0_0_0_2px_var(--accent-ink)] focus-visible:outline-none " +
  "has-[[aria-invalid=true]]:shadow-[inset_0_0_0_1.5px_var(--bad)] aria-[invalid=true]:shadow-[inset_0_0_0_1.5px_var(--bad)] " +
  "has-[:disabled]:bg-sunken has-[:disabled]:text-ink-3 has-[:disabled]:shadow-[inset_0_0_0_1px_var(--line)] disabled:cursor-not-allowed disabled:bg-sunken disabled:text-ink-3 disabled:shadow-[inset_0_0_0_1px_var(--line)]";

export type ControlSize = "sm" | "md" | "lg";
export const controlHeights: Record<ControlSize, string> = { sm: "h-8 text-sm", md: "h-10 text-base", lg: "h-12 text-lg" };

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "size" | "prefix"> {
  size?: ControlSize;
  /** Text or an icon inside the box, before the value. */
  before?: ReactNode;
  after?: ReactNode;
  ref?: Ref<HTMLInputElement>;
}

export function Input({ size = "md", before, after, className, id, required, "aria-describedby": describedBy, "aria-invalid": invalid, ...rest }: InputProps) {
  const field = useFieldProps({ id, required, "aria-describedby": describedBy, "aria-invalid": invalid });
  return (
    <div className={cn(controlLook, controlHeights[size], "flex items-center gap-2 px-3", className)}>
      {before && <span className="flex shrink-0 items-center text-ink-3">{before}</span>}
      <input className="h-full w-full min-w-0 bg-transparent outline-none disabled:cursor-not-allowed" {...rest} {...field} />
      {after && <span className="flex shrink-0 items-center text-ink-3">{after}</span>}
    </div>
  );
}

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  /** Grows with the text up to this many lines. */
  maxRows?: number;
  /** A row under the text, inside the same box: attachments, a send button. */
  footer?: ReactNode;
  ref?: Ref<HTMLTextAreaElement>;
}

export function Textarea({ rows = 3, maxRows = 12, footer, className, id, required, "aria-describedby": describedBy, "aria-invalid": invalid, ...rest }: TextareaProps) {
  const field = useFieldProps({ id, required, "aria-describedby": describedBy, "aria-invalid": invalid });
  return (
    <div className={cn(controlLook, "flex flex-col", className)}>
      <textarea
        rows={rows}
        className="field-sizing-content w-full resize-none bg-transparent px-3 py-2.5 outline-none disabled:cursor-not-allowed"
        style={{ minHeight: `calc(${rows}lh + 20px)`, maxHeight: `calc(${maxRows}lh + 20px)` }}
        {...rest}
        {...field}
      />
      {footer && <div className="flex items-center gap-2 px-2 pb-2">{footer}</div>}
    </div>
  );
}

export interface MoneyInputProps {
  value: number | null;
  onChange: (value: number | null) => void;
  /** ISO 4217 code. */
  currency: string;
  /** For example "a day". */
  per?: string;
  min?: number;
  max?: number;
  /** Arrow keys move by this much; with Shift, ten times as much. */
  step?: number;
  size?: ControlSize;
  placeholder?: string;
  disabled?: boolean;
  locale?: string;
  id?: string;
  name?: string;
  className?: string;
  "aria-label"?: string;
}

export function MoneyInput({ value, onChange, currency, per, min = 0, max, step = 1, size = "md", placeholder = "0", disabled, locale = "en-US", id, name, className, "aria-label": ariaLabel }: MoneyInputProps) {
  const field = useFieldProps({ id });
  const show = (v: number | null) => (v == null ? "" : v.toLocaleString(locale, { maximumFractionDigits: 2 }));
  const [text, setText] = useState(show(value));
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setText(show(value));
  }, [value, locale]);

  const read = (raw: string): number | null => {
    const n = Number.parseFloat(raw.replace(/[^\d.-]/g, ""));
    return Number.isFinite(n) ? n : null;
  };
  const fit = (n: number) => clamp(Math.round(n * 100) / 100, min, max ?? Infinity);

  return (
    <div className={cn(controlLook, controlHeights[size], "flex items-center gap-1.5 px-3", className)}>
      <span aria-hidden className="text-ink-3">{currencySymbol(currency, locale)}</span>
      <input
        {...field}
        name={name}
        aria-label={ariaLabel}
        inputMode="decimal"
        autoComplete="off"
        disabled={disabled}
        placeholder={placeholder}
        value={text}
        onFocus={(e) => {
          editing.current = true;
          e.currentTarget.select();
        }}
        onChange={(e) => {
          setText(e.target.value);
          onChange(read(e.target.value));
        }}
        onBlur={() => {
          editing.current = false;
          const n = read(text);
          const next = n == null ? null : fit(n);
          setText(show(next));
          if (next !== value) onChange(next);
        }}
        onKeyDown={(e) => {
          if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
          e.preventDefault();
          const next = fit((read(text) ?? 0) + (e.key === "ArrowUp" ? 1 : -1) * step * (e.shiftKey ? 10 : 1));
          setText(show(next));
          onChange(next);
        }}
        className="tabular h-full w-full min-w-0 bg-transparent font-[560] outline-none"
      />
      {per && <span className="shrink-0 text-ink-3">{per}</span>}
    </div>
  );
}
