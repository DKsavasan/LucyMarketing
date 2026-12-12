"use client";
import { useEffect, useMemo, useState } from "react";
import { CaretDownIcon } from "@phosphor-icons/react/dist/ssr/CaretDown";
import { DownloadSimpleIcon } from "@phosphor-icons/react/dist/ssr/DownloadSimple";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/ssr/MagnifyingGlass";
import { Button, cn, DataTable, Input, PlatformMark, PlatformMarks, Segmented, ToneShape, Unsettled, useIsMobile, type Column as TableColumn, type SortState } from "@marketone/ui";
import { PLATFORMS, type Platform } from "@marketone/core";
import { resultsHref } from "@/lib/results-params.ts";
import type { ResultsView, TableRow } from "@/server/results/types.ts";
import { useResults, ZoomLink } from "./nav.tsx";
import { LABEL_TONE, metricText, numberOf, TABLE_WORDS } from "./words.ts";

const MOVES = new Set(["results", "cost_per_result", "roas", "conversion_value", "conversion_rate"]);

/** Closed until somebody asks. Every number there is, for people who want them. */
export function AllNumbers({ view }: { view: Pick<ResultsView, "table" | "catalogue" | "currency" | "state" | "goal" | "billed" | "level"> }) {
  const phone = useIsMobile(), { state, set } = useResults(), open = state.all;
  const { table } = view;
  const [q, setQ] = useState(state.q ?? "");
  useEffect(() => setQ(state.q ?? ""), [state.q]);
  useEffect(() => {
    if (q === (state.q ?? "")) return;
    const t = setTimeout(() => set({ q: q.trim() || null }, { replace: true }), 300);
    return () => clearTimeout(t);
  }, [q, state.q, set]);

  const sort = useMemo<SortState | null>(() => (state.sort ? { key: state.sort.replace(/^-/, ""), dir: state.sort.startsWith("-") ? "desc" : "asc" } : null), [state.sort]);
  const visible = new Set(table.columns.map((c) => c.key));
  const columns = useMemo<TableColumn<TableRow>[]>(() => {
    const name: TableColumn<TableRow> = {
      key: "name", header: TABLE_WORDS[table.kind].replace(/s$/, ""), value: (r) => r.name, firstSort: "asc",
      render: (r) => (
        <span className="flex min-w-0 max-w-[34ch] items-center gap-2.5">
          {table.kind === "platforms" && <PlatformMark platform={r.id as Platform} size={20} decorative />}
          <span className="min-w-0"><span className="block truncate" title={r.name}>{r.name}</span>{r.context && <span className="type-note block truncate text-ink-2">{r.context}</span>}</span>
        </span>
      ),
    };
    const status: TableColumn<TableRow> = {
      key: "status", header: "Status", align: "left", required: true, value: (r) => r.label?.label ?? r.statusWord, firstSort: "asc",
      render: (r) => <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title={r.reason ?? r.label?.why}>{r.label && <ToneShape tone={LABEL_TONE[r.label.label] ?? "neutral"} className="size-2.5" />}{r.label?.label ?? r.platformWord ?? (r.statusWord || "–")}</span>,
    };
    const numbers = [...(!phone && (table.kind === "ads" || table.kind === "groups") ? [{ key: "platforms", header: "Runs on", required: true, align: "left" as const, sortable: false, render: (r: TableRow) => <PlatformMarks platforms={[...r.platforms].sort((a, b) => PLATFORMS.indexOf(a) - PLATFORMS.indexOf(b))} size={16} /> }] : []),
    ...view.catalogue.map((c): TableColumn<TableRow> => ({
      key: c.key, header: c.label, help: c.meaning, value: (r) => { const v = r.numbers[c.key]; return v === undefined ? null : v; }, firstSort: c.better === "lower" ? "asc" : "desc",
      render: (r) => { const v = r.numbers[c.key]; return typeof v === "string" ? v : <>{metricText(numberOf(r.numbers, c.key), c, view.currency)}{!r.isFinal && MOVES.has(c.key) && numberOf(r.numbers, c.key) !== null && <Unsettled />}</>; },
    }))];
    // On a phone the numbers come right after the name
    return phone ? [name, ...numbers, status] : [name, status, ...numbers];
  }, [table.kind, view.catalogue, view.currency, phone]);
  const fixed = ["name", "status", "platforms"], hidden = view.catalogue.filter((c) => !visible.has(c.key)).map((c) => c.key);
  const totals = table.kind === "platforms" && view.state.platform ? undefined : { name: "All together", ...Object.fromEntries(view.catalogue.map((c) => [c.key, typeof table.total[c.key] === "string" ? String(table.total[c.key]) : metricText(numberOf(table.total, c.key), c, view.currency)])) };

  return (
    <section id="all-numbers" aria-labelledby="all-numbers-title" className="scroll-mt-4 border-t border-line-strong">
      <h2 id="all-numbers-title">
        <button type="button" aria-expanded={open} aria-controls="all-numbers-body" onClick={() => set({ all: !open, ...(open ? { table: state.table === "platforms" ? null : state.table, q: null } : {}) }, { replace: true })} className="type-subheading group flex w-full items-center justify-between gap-4 py-4 text-left">
          <span className="group-hover:underline">{open ? "Hide all numbers" : "Show all numbers"}</span>
          <CaretDownIcon aria-hidden weight="bold" className={cn("size-4 text-ink-2 transition-transform duration-220", open && "rotate-180")} />
        </button>
      </h2>
      {open && (
        <div id="all-numbers-body" className="animate-fade-in pb-2">
          <DataTable
            label={`Every number by ${TABLE_WORDS[table.kind].toLowerCase()}`} columns={columns} rows={table.rows} rowKey={(r) => r.id} rowHref={(r) => r.href} Link={ZoomLink}
            sort={sort} onSortChange={(s) => set({ sort: s ? `${s.dir === "desc" ? "-" : ""}${s.key}` : null }, { replace: true })}
            columnPicker hiddenColumns={hidden} onHiddenColumnsChange={(keys) => set({ cols: view.catalogue.filter((c) => !keys.includes(c.key) && !fixed.includes(c.key)).map((c) => c.key) }, { replace: true })}
            totals={totals} empty={state.q ? `Nothing is called "${state.q}".` : "Nothing here yet."}
            toolbar={
              <div className="flex flex-wrap items-center gap-2">
                {table.kinds.length > 1 && <Segmented size="sm" aria-label="One row per" value={table.kind} onChange={(kind) => set({ table: kind, sort: null })} options={table.kinds.map((k) => ({ value: k, label: TABLE_WORDS[k] }))} />}
                {table.kind !== "platforms" && <Input size="sm" type="search" aria-label="Find by name" placeholder="Find by name" value={q} onChange={(e) => setQ(e.target.value)} before={<MagnifyingGlassIcon aria-hidden className="size-4" />} className="w-44" />}
                <Button asChild size="sm" variant="ghost"><a href={resultsHref({ ...state, table: table.kind }, {}, "/api/results/export")} download><DownloadSimpleIcon aria-hidden className="size-4" />Download as CSV</a></Button>
              </div>
            }
          />
          {table.hidden > 0 && <p className="type-note mt-3 text-ink-2">{table.hidden} more rows are in the CSV file.</p>}
          {view.billed && <p className="type-note mt-3 text-ink-2">Your ad account is billed in {view.billed.currency}: {metricText(view.billed.spend, { format: "money" }, view.billed.currency)} for these days. Everything here is shown in {view.currency}.</p>}
        </div>
      )}
    </section>
  );
}
