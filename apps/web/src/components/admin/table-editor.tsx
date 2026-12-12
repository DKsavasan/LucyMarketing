"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { PlusIcon } from "@phosphor-icons/react/dist/ssr/Plus";
import type { Platform } from "@marketone/core";
import { Button, cn, DataTable, Input, percent, PLATFORM_NAMES, type Column } from "@marketone/ui";
import type { adminTable } from "@/server/admin/loaders.ts";
import { ADMIN_LABELS, History } from "./history.tsx";
import { RowForm } from "./row-form.tsx";
import { brief, fieldsOf } from "./schema.ts";
import { adminRoutes, count, label } from "./words.ts";

type View = NonNullable<Awaited<ReturnType<typeof adminTable>>>;
type Row = View["rows"][number];
/** The columns worth reading first in each table; the rest are one click away in the column picker. */
const FIRST: Record<string, string[]> = {
  platform_rules: ["platform", "rule_key", "level", "params", "severity", "fix", "enabled"], model_registry: ["task", "provider", "model_id", "fallback_model_id", "price", "enabled"], frameworks: ["name", "when_to_use", "best_goals", "best_platforms", "enabled"], playbooks: ["label", "match", "enabled"],
  banned_phrases: ["phrase", "scope", "kind", "reason"], benchmarks: ["platform", "metric", "industry", "country", "goal", "mid", "low", "high", "unit"], insight_rules: ["label", "params", "enabled"], metric_map: ["platform", "target_field", "source_field", "api_version", "goal", "divisor"], learning_rules: ["label", "params"],
};
const PAGE = 100, keyOf = (r: Row) => Object.values(r.id).join(":");

export function TableEditor({ view }: { view: View }) {
  const [find, setFind] = useState(""), [limit, setLimit] = useState(PAGE), [open, setOpen] = useState<Row | "new" | null>(null);
  const fields = useMemo(() => fieldsOf(view.schema), [view.schema]), first = FIRST[view.name] ?? fields.slice(0, 6).map((f) => f.key);
  const keys = useMemo(() => [...first, ...fields.map((f) => f.key).filter((k) => !first.includes(k))], [first, fields]);
  const titleOf = (r: Row) => brief(r.values.name ?? r.values.label ?? r.values.phrase ?? r.values.task ?? r.values.rule_key ?? r.values.metric ?? r.values.target_field) || keyOf(r);
  const columns = useMemo((): Column<Row>[] => keys.map((k) => {
    const f = fields.find((x) => x.key === k), number = f?.control === "number";
    return { key: k, header: label(k), align: number ? "right" : "left", value: (r) => (number ? (r.values[k] as number | null) : brief(r.values[k])), ...(number ? {} : { render: (r: Row) => <span className="block max-w-[340px] truncate" title={brief(r.values[k])}>{k === "platform" ? (PLATFORM_NAMES[r.values[k] as Platform] ?? brief(r.values[k])) : ["level", "severity", "fix", "goal", "kind", "scope"].includes(k) ? label(brief(r.values[k])) : brief(r.values[k])}</span> }) };
  }), [keys, fields]);
  const words = find.trim().toLowerCase(), rows = useMemo(() => (words ? view.rows.filter((r) => JSON.stringify(r.values).toLowerCase().includes(words)) : view.rows), [view.rows, words]);
  const rates = view.rates ? (view.rates.live.some((r) => r.ads) ? view.rates.live : view.rates.demo).filter((r) => r.ads > 0) : [];
  return (
    <div className="flex flex-col gap-6">
      <ul className="flex flex-wrap gap-x-1 gap-y-1">{Object.entries(ADMIN_LABELS).map(([name, text]) => <li key={name}><Link href={adminRoutes.table(name)} aria-current={name === view.name ? "page" : undefined} className={cn("block rounded-chip px-2.5 py-1.5", name === view.name ? "bg-accent-soft font-[600] text-accent-ink" : "text-ink-2 hover:bg-sunken hover:text-ink")}>{text}</Link></li>)}</ul>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3"><div><h1 className="type-title">{view.label}</h1><p className="mt-1.5 text-ink-2">{view.about}</p></div>{view.canAdd && <Button variant="primary" icon={<PlusIcon />} onClick={() => setOpen("new")}>Add a row</Button>}</div>
      <DataTable
        label={view.label} columns={columns} rows={rows.slice(0, limit)} rowKey={keyOf} onRowClick={setOpen} columnPicker defaultHiddenColumns={keys.filter((k) => !first.includes(k))} selectedKey={open && open !== "new" ? keyOf(open) : undefined}
        toolbar={<div className="flex items-center gap-3"><Input size="sm" type="search" aria-label={`Find in ${view.label}`} placeholder="Find" className="w-56" value={find} onChange={(e) => { setFind(e.target.value); setLimit(PAGE); }} /><span className="type-dense text-ink-2">{count(rows.length, "row")}</span></div>}
        empty={<p className="py-6 text-ink-2">{words ? `Nothing matches “${find}”.` : "There are no rows yet."}</p>}
      />
      {rows.length > limit && <Button className="self-start" onClick={() => setLimit(limit + 400)}>Show {Math.min(400, rows.length - limit)} more</Button>}
      {rates.length > 0 && <section><h2 className="type-heading mb-3">How often each one won</h2><ul className="grid gap-x-12 border-b border-line md:grid-cols-2">{rates.map((r) => <li key={r.key} className="flex justify-between gap-4 border-t border-line py-2"><span className="truncate">{r.name}</span><span className="type-dense text-ink-2">{r.rate === null ? "not judged" : percent(r.rate)} of {count(r.ads, "ad")}</span></li>)}</ul></section>}
      <section><h2 className="type-heading mb-3">Edits to this table</h2><History changes={view.changes.slice(0, 12)} nameOf={(c) => { const r = view.rows.find((x) => keyOf(x) === c.row); return r ? titleOf(r) : c.kind === "removed" ? "Removed row" : c.row.slice(0, 24); }} /></section>
      {open && <RowForm key={open === "new" ? "new" : keyOf(open)} view={view} row={open === "new" ? null : open} title={open === "new" ? `Add to ${view.label.toLowerCase()}` : titleOf(open)} changes={open === "new" ? [] : view.changes.filter((c) => c.row === keyOf(open))} onClose={() => setOpen(null)} />}
    </div>
  );
}
