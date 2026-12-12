"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { DataTable, Segmented, Select, TrendChart, type Column } from "@marketone/ui";
import type { CostLine, UsageView } from "@/server/admin/monitor.ts";
import { adminRoutes, count, label, usd } from "./words.ts";

type By = "byVendor" | "byTask" | "byModel" | "byCampaign";
export function Costs({ usage }: { usage: UsageView }) {
  const router = useRouter(), [by, setBy] = useState<By>("byTask"), rows: CostLine[] = usage[by];
  const columns: Column<CostLine>[] = [
    { key: "label", header: { byVendor: "Service", byTask: "Job", byModel: "Model", byCampaign: "Campaign" }[by], value: (r) => r.label, render: (r) => (by === "byTask" || by === "byVendor" ? label(r.label) : by === "byCampaign" ? `${r.label}${"workspace" in r && r.workspace ? `, ${String(r.workspace)}` : ""}` : r.label) },
    { key: "cost", header: "Cost", value: (r) => r.costUsd, render: (r) => usd(r.costUsd) }, { key: "calls", header: "Calls", value: (r) => r.calls }, { key: "cached", header: "From cache", value: (r) => r.cached }, { key: "failed", header: "Failed", value: (r) => r.failed, render: (r) => <span className={r.failed ? "text-bad-ink" : undefined}>{r.failed}</span> }, { key: "ms", header: "Average time", value: (r) => r.avgMs, render: (r) => (r.avgMs === null ? "–" : `${(r.avgMs / 1000).toFixed(1)} s`) },
  ];
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><h1 className="type-title">{usd(usage.totalUsd)} in {usage.days} days</h1><p className="mt-1.5 text-ink-2">{count(usage.calls, "call")}, {usage.failed.toLocaleString("en-US")} failed</p></div>
        <Select aria-label="How far back" className="w-40" value={String(usage.days)} onChange={(d) => router.push(`${adminRoutes.costs}?days=${d}`)} options={[...new Set([1, 7, 30, 90, usage.days])].sort((a, b) => a - b).map((d) => ({ value: String(d), label: d === 1 ? "Last day" : `Last ${d} days` }))} />
      </div>
      {usage.byDay.length > 1 && <TrendChart label="Cost by day" height={200} series={[{ key: "cost", label: "Cost" }]} format={usd} data={usage.byDay.map((d) => ({ x: d.date, values: { cost: d.costUsd } }))} />}
      <DataTable key={by} label="Costs" rows={rows} rowKey={(r) => r.key} maxHeight={720} columns={columns} defaultSort={{ key: "cost", dir: "desc" }} empty={<p className="py-6 text-ink-2">Nothing was used in this time.</p>}
        toolbar={<Segmented aria-label="Split by" size="sm" value={by} onChange={setBy} options={[{ value: "byTask", label: "Job" }, { value: "byModel", label: "Model" }, { value: "byVendor", label: "Service" }, { value: "byCampaign", label: "Campaign" }]} />} />
    </div>
  );
}
