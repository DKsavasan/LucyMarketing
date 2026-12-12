"use client";
import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { cn } from "../lib/cn.ts";
import { useControllable } from "../lib/hooks.ts";
import { ArrowDownIcon, ArrowUpIcon, ColumnsIcon } from "../lib/icons.ts";
import { PlainLink, type LinkComponent } from "../lib/link.tsx";
import { Button } from "./button.tsx";
import { Checkbox } from "./choice.tsx";
import { Popover } from "./overlay.tsx";

export interface Column<Row> {
  key: string;
  header: ReactNode;
  /** The header as plain text, for the column picker and screen readers, when `header` isn't text. */
  name?: string;
  /** What to sort by, and what to show when there is no `render`. Empty values always sort last. */
  value?: (row: Row) => string | number | null | undefined;
  render?: (row: Row) => ReactNode;
  /** Numbers go right, in condensed tabular figures. The first column is left by default, the rest right. */
  align?: "left" | "right";
  sortable?: boolean;
  /** Which way the first click sorts. Numbers default to highest first. */
  firstSort?: "asc" | "desc";
  /** Explains the metric on hover. */
  help?: string;
  width?: number | string;
  /** Can't be turned off in the column picker. The first column never can. */
  required?: boolean;
}
export interface SortState { key: string; dir: "asc" | "desc" }

export interface DataTableProps<Row> {
  columns: Column<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
  /** Names the table for screen readers. */
  label: string;
  sort?: SortState | null;
  defaultSort?: SortState | null;
  onSortChange?: (sort: SortState | null) => void;
  /** Opens a row. The first cell becomes the button or link for keyboards. */
  onRowClick?: (row: Row) => void;
  rowHref?: (row: Row) => string;
  Link?: LinkComponent;
  hiddenColumns?: string[];
  defaultHiddenColumns?: string[];
  onHiddenColumnsChange?: (keys: string[]) => void;
  /** Shows the Columns button above the table. */
  columnPicker?: boolean;
  /** Filters or a title, left of the Columns button. */
  toolbar?: ReactNode;
  /** A last row that adds the others up: column key to content. */
  totals?: Record<string, ReactNode>;
  /** Keeps the old rows on screen, dimmed, while new ones load. */
  loading?: boolean;
  empty?: ReactNode;
  selectedKey?: string;
  /** Limits the height and scrolls inside. Without it the header sticks to the page. */
  maxHeight?: number | string;
  /** Distance from the top of the page where the header sticks. */
  stickyTop?: number;
  className?: string;
}

const cellText = "type-dense text-[14px]";

export function DataTable<Row>(props: DataTableProps<Row>) {
  const { columns, rows, rowKey, label, onRowClick, rowHref, Link = PlainLink, columnPicker, toolbar, totals, loading, empty, selectedKey, maxHeight, stickyTop = 0, className } = props;
  const [sort, setSort] = useControllable<SortState | null>(props.sort, props.defaultSort ?? null, props.onSortChange);
  const [hidden, setHidden] = useControllable(props.hiddenColumns, props.defaultHiddenColumns ?? [], props.onHiddenColumnsChange);
  const box = useRef<HTMLDivElement>(null);
  const [overflows, setOverflows] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  const shown = columns.filter((c, i) => i === 0 || c.required || !hidden.includes(c.key));
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const check = () => setOverflows((el.firstElementChild?.scrollWidth ?? 0) > el.clientWidth + 1);
    const observer = new ResizeObserver(check);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, [shown.length]);

  const sorted = useMemo(() => {
    const column = sort && columns.find((c) => c.key === sort.key);
    if (!column?.value) return rows;
    const flip = sort!.dir === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => {
      const [x, y] = [column.value!(a), column.value!(b)];
      if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;
      return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })) * flip;
    });
  }, [rows, columns, sort]);

  const alignOf = (c: Column<Row>, i: number) => c.align ?? (i === 0 ? "left" : "right");
  const nameOf = (c: Column<Row>) => c.name ?? (typeof c.header === "string" ? c.header : c.key);
  const toggleSort = (c: Column<Row>) => {
    const first = c.firstSort ?? (typeof (rows[0] && c.value?.(rows[0])) === "string" ? "asc" : "desc");
    if (sort?.key !== c.key) setSort({ key: c.key, dir: first });
    else setSort({ key: c.key, dir: sort.dir === "asc" ? "desc" : "asc" });
  };
  const rowClick = (row: Row) => (e: MouseEvent<HTMLTableRowElement>) => {
    if ((e.target as HTMLElement).closest("a,button,input,label,[role=menuitem]")) return;
    if (window.getSelection()?.toString()) return;
    if (onRowClick) onRowClick(row);
    else e.currentTarget.querySelector<HTMLAnchorElement>("a[data-row-link]")?.click();
  };
  const pinned = cn("sticky left-0 z-10 bg-inherit", scrolled && "shadow-[1px_0_0_var(--line),12px_0_16px_-14px_color-mix(in_oklab,var(--shadow-color)_40%,transparent)]");
  const scrolls = overflows || maxHeight !== undefined;
  const opens = Boolean(onRowClick || rowHref);

  return (
    <div className={cn("min-w-0", className)}>
      {(toolbar || columnPicker) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">{toolbar}</div>
          {columnPicker && (
            <Popover align="end" aria-label="Choose columns" className="w-64 p-2" trigger={<Button size="sm" variant="ghost" icon={<ColumnsIcon className="size-4" />}>Columns</Button>}>
              <ul className="flex flex-col">
                {columns.map((c, i) => (
                  <li key={c.key} className="rounded-control px-2 py-1.5 hover:bg-sunken">
                    <Checkbox
                      checked={i === 0 || c.required || !hidden.includes(c.key)}
                      disabled={i === 0 || c.required}
                      label={nameOf(c)}
                      onChange={(on) => setHidden(on ? hidden.filter((k) => k !== c.key) : [...hidden, c.key])}
                    />
                  </li>
                ))}
              </ul>
            </Popover>
          )}
        </div>
      )}
      <div
        ref={box}
        onScroll={(e) => setScrolled(e.currentTarget.scrollLeft > 2)}
        tabIndex={scrolls ? 0 : undefined}
        role={scrolls ? "region" : undefined}
        aria-label={scrolls ? `${label}, scrollable` : undefined}
        className={cn("rounded-panel bg-surface shadow-[0_0_0_1px_var(--line)]", scrolls ? "overflow-auto overscroll-x-contain" : "overflow-clip [overflow-clip-margin:0px]")}
        style={{ maxHeight, ...(scrolls ? {} : { overflow: "visible" }) }}
      >
        <table aria-label={label} aria-busy={loading || undefined} className="w-full border-separate border-spacing-0">
          <thead>
            <tr className="bg-surface">
              {shown.map((c, i) => {
                const active = sort?.key === c.key;
                const right = alignOf(c, i) === "right";
                const canSort = c.sortable !== false && Boolean(c.value);
                return (
                  <th
                    key={c.key}
                    scope="col"
                    aria-sort={active ? (sort!.dir === "asc" ? "ascending" : "descending") : undefined}
                    title={c.help}
                    style={{ width: c.width, top: scrolls && maxHeight === undefined ? undefined : scrolls ? 0 : stickyTop }}
                    className={cn("z-20 h-10 whitespace-nowrap border-b border-line-strong bg-surface px-3 text-left first:rounded-tl-panel first:pl-4 last:rounded-tr-panel last:pr-4", !(scrolls && maxHeight === undefined) && "sticky", right && "text-right", i === 0 && overflows && "sticky left-0 z-30", i === 0 && scrolled && "shadow-[1px_0_0_var(--line)]")}
                  >
                    {canSort ? (
                      <button type="button" onClick={() => toggleSort(c)} className={cn("group type-dense inline-flex items-center gap-1 rounded-[4px] py-1 hover:text-ink", right && "flex-row-reverse", active ? "font-[620] text-ink" : "text-ink-2")}>
                        {c.header}
                        {active ? sort!.dir === "asc" ? <ArrowUpIcon aria-hidden weight="bold" className="size-3" /> : <ArrowDownIcon aria-hidden weight="bold" className="size-3" /> : <ArrowDownIcon aria-hidden weight="bold" className="size-3 opacity-0 group-hover:opacity-40 group-focus-visible:opacity-40" />}
                      </button>
                    ) : (
                      <span className="type-dense inline-flex py-1 text-ink-2">{c.header}</span>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className={cn("transition-opacity", loading && "opacity-50")}>
            {sorted.map((row) => {
              const key = rowKey(row);
              return (
                <tr key={key} onClick={opens ? rowClick(row) : undefined} aria-selected={selectedKey === key || undefined} className={cn("group/row bg-surface transition-colors", opens && "cursor-pointer hover:bg-ground", selectedKey === key && "bg-accent-soft hover:bg-accent-soft")}>
                  {shown.map((c, i) => {
                    const right = alignOf(c, i) === "right";
                    const content = c.render ? c.render(row) : (c.value?.(row) ?? "–");
                    return (
                      <td key={c.key} className={cn("h-12 border-b border-line px-3 py-2 first:pl-4 last:pr-4 ", !totals && "group-last/row:border-b-0 group-last/row:first:rounded-bl-panel group-last/row:last:rounded-br-panel", right ? [cellText, "whitespace-nowrap text-right"] : i === 0 ? "font-[540]" : cellText, i === 0 && overflows && [pinned, "max-w-[46vw] min-w-32"])}>
                        {i === 0 && rowHref ? (
                          <Link href={rowHref(row)} data-row-link className="rounded-[4px] group-hover/row:underline">{content}</Link>
                        ) : i === 0 && onRowClick ? (
                          <button type="button" onClick={() => onRowClick(row)} className="max-w-full rounded-[4px] text-left">{content}</button>
                        ) : (
                          content
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            {!rows.length && (
              <tr>
                <td colSpan={shown.length} className="px-4 py-10 text-center text-ink-2">{empty ?? (loading ? "Loading" : "Nothing to show for this choice.")}</td>
              </tr>
            )}
          </tbody>
          {totals && rows.length > 0 && (
            <tfoot>
              <tr className="bg-surface">
                {shown.map((c, i) => (
                  <td key={c.key} className={cn("h-12 px-3 py-2 first:rounded-bl-panel first:pl-4 last:rounded-br-panel last:pr-4", alignOf(c, i) === "right" ? [cellText, "whitespace-nowrap text-right"] : "", "font-[640]", i === 0 && overflows && pinned)}>{totals[c.key]}</td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
