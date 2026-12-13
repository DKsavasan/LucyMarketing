"use client";
import { useEffect, useId, useRef, useState } from "react";
import { cn } from "../lib/cn.ts";
import { ArrowCounterClockwiseIcon, PencilSimpleIcon } from "../lib/icons.ts";

export interface EditableTextProps {
  value: string;
  /** Runs on blur or Enter when the text changed. Throw (or reject) to put the old text back and show the message. */
  onSave: (next: string) => void | Promise<void>;
  /** Says what this text is, for example "Headline". */
  label: string;
  placeholder?: string;
  multiline?: boolean;
  maxLength?: number;
  /** Shows "24 of 40" while editing and warns past this length without blocking. */
  softLimit?: number;
  required?: boolean;
  disabled?: boolean;
  /** Type styles for the text itself; the editor takes the same ones, so nothing moves. */
  className?: string;
}

/** Text that is edited where it stands. Saves on blur, Escape puts it back, Undo stays for a few seconds after a save. */
export function EditableText({ value, onSave, label, placeholder = "Add text", multiline = false, maxLength, softLimit, required, disabled, className }: EditableTextProps) {
  const [text, setText] = useState(value);
  const [editing, setEditing] = useState(false);
  const [previous, setPrevious] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const skipSave = useRef(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const noteId = useId();

  useEffect(() => {
    if (!editing) setText(value);
  }, [value]);
  useEffect(() => {
    if (previous === null) return;
    const timer = setTimeout(() => setPrevious(null), 6000);
    return () => clearTimeout(timer);
  }, [previous]);

  const save = async (next: string, undoTo: string | null) => {
    setError(null);
    try {
      await onSave(next);
      setPrevious(undoTo);
    } catch (e) {
      setText(value);
      setPrevious(null);
      setError(e instanceof Error && e.message ? e.message : "That change wasn't saved. Try again.");
    }
  };
  const finish = () => {
    setEditing(false);
    if (skipSave.current) {
      skipSave.current = false;
      setText(value);
      return;
    }
    const next = text.trim();
    if (next === value.trim()) return setText(value);
    if (required && !next) {
      setText(value);
      return setError(`${label} can't be empty.`);
    }
    setText(next);
    void save(next, value);
  };

  const over = softLimit !== undefined && text.length > softLimit;
  return (
    <span className="relative block min-w-0">
      <span className={cn("group relative -mx-1.5 grid grid-cols-[minmax(0,1fr)] rounded-chip px-1.5 transition-[background-color,box-shadow] duration-140", !disabled && "hover:bg-[color-mix(in_oklab,var(--ink)_5%,transparent)] focus-within:bg-raised focus-within:shadow-[0_0_0_2px_var(--accent-ink)] focus-within:hover:bg-raised", className)}>
        {/* The hidden copy sizes the box, so the editor is always exactly as tall as its text. */}
        <span aria-hidden className={cn("invisible col-start-1 row-start-1 break-words", multiline ? "whitespace-pre-wrap" : "whitespace-pre-wrap", !disabled && "pr-6")}>{(text || placeholder) + " "}</span>
        <textarea
          ref={field}
          rows={1}
          value={text}
          aria-label={label}
          aria-describedby={error || softLimit ? noteId : undefined}
          aria-invalid={Boolean(error) || undefined}
          placeholder={placeholder}
          maxLength={maxLength}
          disabled={disabled}
          onFocus={() => { setEditing(true); setError(null); }}
          onChange={(e) => setText(multiline ? e.target.value : e.target.value.replace(/\n/g, " "))}
          onBlur={finish}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              skipSave.current = true;
              field.current?.blur();
            }
            if (e.key === "Enter" && (!multiline || e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              field.current?.blur();
            }
          }}
          className={cn("col-start-1 row-start-1 block h-full w-full resize-none overflow-hidden break-words bg-transparent [font:inherit] [letter-spacing:inherit] [text-wrap:inherit] text-inherit outline-none", !disabled && "cursor-text pr-6")}
        />
        {!disabled && !editing && <PencilSimpleIcon aria-hidden className="pointer-events-none absolute right-1.5 top-[0.3em] size-[15px] text-ink-3 opacity-0 transition-opacity group-hover:opacity-100" />}
      </span>
      {(error || (editing && softLimit !== undefined) || (previous !== null && !editing)) && (
        <span id={noteId} className="type-note mt-1 flex items-center gap-2">
          {error ? (
            <span role="alert" className="text-bad-ink">{error}</span>
          ) : editing ? (
            <span className={over ? "text-warn-ink" : "text-ink-3"}>{over ? `${text.length - softLimit!} over the ${softLimit} that fit` : `${text.length} of ${softLimit}`}</span>
          ) : (
            <button type="button" onClick={() => { const back = previous!; setText(back); void save(back, null); }} className="inline-flex items-center gap-1 rounded-chip font-[560] text-accent-ink hover:underline">
              <ArrowCounterClockwiseIcon weight="bold" className="size-3.5" /> Undo change
            </button>
          )}
        </span>
      )}
    </span>
  );
}
