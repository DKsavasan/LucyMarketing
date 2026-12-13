"use client";
import { Command } from "cmdk";
import { Popover as P, Select as S } from "radix-ui";
import { useId, useState, type ReactNode } from "react";
import { cn } from "../lib/cn.ts";
import { CaretDownIcon, CaretUpDownIcon, CheckIcon, MagnifyingGlassIcon, PlusIcon, XIcon } from "../lib/icons.ts";
import { controlHeights, controlLook, useFieldProps, type ControlSize } from "./field.tsx";
import { WorkingMark } from "./button.tsx";

export interface Option<V extends string = string> {
  value: V;
  label: string;
  description?: ReactNode;
  icon?: ReactNode;
  disabled?: boolean;
  /** Options with the same group sit under one heading. */
  group?: string;
  /** Extra words the search should match. */
  keywords?: string[];
}

export const floatingPanel =
  "z-50 rounded-panel bg-raised text-ink shadow-lift outline-none data-[state=open]:animate-panel-in data-[state=closed]:animate-panel-out";
export const listItem =
  "relative flex cursor-pointer select-none items-center gap-2.5 rounded-control px-2.5 py-2 outline-none data-[disabled=true]:pointer-events-none data-[disabled]:data-[disabled=true]:text-ink-3";

function byGroup<V extends string>(options: Option<V>[]): [string, Option<V>[]][] {
  const groups = new Map<string, Option<V>[]>();
  for (const o of options) groups.set(o.group ?? "", [...(groups.get(o.group ?? "") ?? []), o]);
  return [...groups];
}

export interface SelectProps<V extends string = string> {
  options: Option<V>[];
  value?: V;
  onChange: (value: V) => void;
  placeholder?: string;
  size?: ControlSize;
  disabled?: boolean;
  /** "quiet" drops the box, for use inside a sentence or a toolbar. */
  look?: "box" | "quiet";
  align?: "start" | "end";
  id?: string;
  name?: string;
  className?: string;
  "aria-label"?: string;
}

export function Select<V extends string = string>({ options, value, onChange, placeholder = "Choose one", size = "md", disabled, look = "box", align = "start", id, name, className, "aria-label": ariaLabel }: SelectProps<V>) {
  const { required: _required, ...field } = useFieldProps({ id });
  const current = options.find((o) => o.value === value);
  return (
    <S.Root value={current?.value ?? ""} onValueChange={(v) => onChange(v as V)} disabled={disabled} name={name}>
      <S.Trigger
        {...field}
        aria-label={ariaLabel}
        className={cn(
          "group flex items-center justify-between gap-2 text-left",
          look === "box"
            ? [controlLook, "data-[state=open]:shadow-[inset_0_0_0_2px_var(--accent-ink)] focus-visible:shadow-[inset_0_0_0_2px_var(--accent-ink)]", controlHeights[size], "px-3"]
            : "rounded-chip px-1.5 py-1 font-[580] hover:bg-[color-mix(in_oklab,var(--ink)_7%,transparent)]",
          className,
        )}
      >
        <span className={cn("flex min-w-0 items-center gap-2", !current && "text-ink-3")}>
          {current?.icon && <span className="flex shrink-0">{current.icon}</span>}
          <span className="truncate"><S.Value placeholder={placeholder}>{current?.label}</S.Value></span>
        </span>
        <CaretDownIcon aria-hidden weight="bold" className="size-3.5 shrink-0 text-ink-3 transition-transform group-data-[state=open]:rotate-180" />
      </S.Trigger>
      <S.Portal>
        <S.Content position="popper" align={align} sideOffset={6} collisionPadding={12} className={cn(floatingPanel, "max-h-[min(380px,var(--radix-select-content-available-height))] min-w-[max(var(--radix-select-trigger-width),180px)] max-w-[min(420px,calc(100vw-24px))]")}>
          <S.Viewport className="p-1.5">
            {byGroup(options).map(([group, items]) => (
              <S.Group key={group}>
                {group && <S.Label className="type-note px-2.5 pb-1 pt-2 text-ink-3">{group}</S.Label>}
                {items.map((o) => (
                  <S.Item key={o.value} value={o.value} disabled={o.disabled} className={cn(listItem, "pr-9 data-[highlighted]:bg-sunken data-[disabled]:pointer-events-none data-[disabled]:text-ink-3")}>
                    {o.icon && <span className="flex shrink-0">{o.icon}</span>}
                    <span className="min-w-0">
                      <S.ItemText>{o.label}</S.ItemText>
                      {o.description && <span className="type-note block text-ink-2">{o.description}</span>}
                    </span>
                    <S.ItemIndicator className="absolute right-2.5"><CheckIcon weight="bold" className="size-4 text-accent-ink" /></S.ItemIndicator>
                  </S.Item>
                ))}
              </S.Group>
            ))}
          </S.Viewport>
        </S.Content>
      </S.Portal>
    </S.Root>
  );
}

interface ComboboxBase<V extends string> {
  options: Option<V>[];
  placeholder?: string;
  searchPlaceholder?: string;
  /** Shown when nothing matches. */
  emptyText?: string;
  loading?: boolean;
  /** Set it to search on the server: the list then shows `options` as they come. */
  onSearch?: (query: string) => void;
  /** Offers to add what was typed. */
  onCreate?: (text: string) => void;
  size?: ControlSize;
  disabled?: boolean;
  id?: string;
  className?: string;
  "aria-label"?: string;
}
export type ComboboxProps<V extends string = string> = ComboboxBase<V> &
  ({ multiple?: false; value: V | null; onChange: (value: V | null) => void } | { multiple: true; value: V[]; onChange: (value: V[]) => void });

export function Combobox<V extends string = string>(props: ComboboxProps<V>) {
  const { options, placeholder = "Choose", searchPlaceholder = "Search", emptyText = "Nothing matches", loading, onSearch, onCreate, size = "md", disabled, id, className, "aria-label": ariaLabel } = props;
  const { required: _required, ...field } = useFieldProps({ id });
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const chosen: V[] = props.multiple ? props.value : props.value ? [props.value] : [];
  const labelOf = (v: V) => options.find((o) => o.value === v)?.label ?? v;

  const pick = (v: V) => {
    if (props.multiple) props.onChange(props.value.includes(v) ? props.value.filter((x) => x !== v) : [...props.value, v]);
    else {
      props.onChange(v);
      setOpen(false);
    }
  };
  const search = (text: string) => {
    setQuery(text);
    onSearch?.(text);
  };
  const canCreate = onCreate && query.trim() && !options.some((o) => o.label.toLowerCase() === query.trim().toLowerCase());

  return (
    <P.Root open={open} onOpenChange={(next) => { setOpen(next); if (!next) search(""); }}>
      <div className={cn(controlLook, "relative flex items-center gap-1.5", props.multiple ? "min-h-10 flex-wrap p-1.5" : controlHeights[size], open && "shadow-[inset_0_0_0_2px_var(--accent-ink)]", className)}>
        {props.multiple &&
          props.value.map((v) => (
            <span key={v} className="relative z-10 flex h-7 max-w-full items-center gap-1 rounded-chip bg-accent-soft pl-2 pr-1 text-sm font-[540]">
              <span className="truncate">{labelOf(v)}</span>
              <button type="button" disabled={disabled} aria-label={`Remove ${labelOf(v)}`} onClick={() => pick(v)} className="rounded-[4px] p-0.5 text-ink-2 hover:bg-accent-line hover:text-ink">
                <XIcon weight="bold" className="size-3" />
              </button>
            </span>
          ))}
        <P.Trigger
          {...field}
          role="combobox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-label={ariaLabel}
          disabled={disabled}
          className={cn("flex min-w-24 flex-1 items-center justify-between gap-2 self-stretch text-left outline-none after:absolute after:inset-0 after:rounded-control", props.multiple ? "min-h-7 px-1.5" : "px-3")}
        >
          <span className={cn("truncate", (props.multiple || !chosen.length) && "text-ink-3")}>
            {props.multiple ? (chosen.length ? "Add another" : placeholder) : chosen[0] ? labelOf(chosen[0]) : placeholder}
          </span>
          <CaretUpDownIcon aria-hidden weight="bold" className="size-4 shrink-0 text-ink-3" />
        </P.Trigger>
      </div>
      <P.Portal>
        <P.Content align="start" sideOffset={6} collisionPadding={12} className={cn(floatingPanel, "w-[max(var(--radix-popover-trigger-width),260px)] max-w-[calc(100vw-24px)] overflow-hidden")}>
          <Command shouldFilter={!onSearch} label={ariaLabel ?? placeholder} loop>
            <div className="flex items-center gap-2 border-b border-line px-3.5">
              <MagnifyingGlassIcon aria-hidden className="size-4 shrink-0 text-ink-3" />
              <Command.Input value={query} onValueChange={search} placeholder={searchPlaceholder} className="h-11 w-full bg-transparent text-base outline-none" />
              {loading && <WorkingMark className="text-[11px] text-ink-3" />}
            </div>
            <Command.List id={listId} className="max-h-72 overflow-y-auto p-1.5">
              {!loading && <Command.Empty className="type-note px-2.5 py-5 text-center text-ink-2">{emptyText}</Command.Empty>}
              {byGroup(options).map(([group, items]) => (
                <Command.Group key={group} heading={group || undefined} className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:text-sm [&_[cmdk-group-heading]]:text-ink-3">
                  {items.map((o) => (
                    <Command.Item key={o.value} value={`${o.label} ${o.value}`} keywords={o.keywords} disabled={o.disabled} onSelect={() => pick(o.value)} className={cn(listItem, "data-[selected=true]:bg-sunken")}>
                      {o.icon && <span className="flex shrink-0">{o.icon}</span>}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{o.label}</span>
                        {o.description && <span className="type-note block text-ink-2">{o.description}</span>}
                      </span>
                      {chosen.includes(o.value) && <CheckIcon weight="bold" className="size-4 shrink-0 text-accent-ink" />}
                    </Command.Item>
                  ))}
                </Command.Group>
              ))}
              {canCreate && (
                <Command.Item forceMount value={`create ${query}`} onSelect={() => { onCreate(query.trim()); search(""); if (!props.multiple) setOpen(false); }} className={cn(listItem, "data-[selected=true]:bg-sunken")}>
                  <PlusIcon aria-hidden weight="bold" className="size-4 text-ink-3" />
                  <span className="truncate">Add “{query.trim()}”</span>
                </Command.Item>
              )}
            </Command.List>
          </Command>
        </P.Content>
      </P.Portal>
    </P.Root>
  );
}
