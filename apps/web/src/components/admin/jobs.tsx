"use client";
import Link from "next/link";
import { useState } from "react";
import { DataTable, Segmented } from "@marketone/ui";
import type { PipelineRun } from "@/server/admin/monitor.ts";
import { adminRoutes, at, label, span } from "./words.ts";

export function Jobs({ runs }: { runs: PipelineRun[] }) {
  const [only, setOnly] = useState<"all" | "failed">("all"), shown = only === "failed" ? runs.filter((r) => r.failed > 0) : runs;
  return (
    <div className="flex flex-col gap-6">
      <div><h1 className="type-title">Jobs</h1><p className="mt-1.5 text-ink-2">Everything that ran in the last 14 days. Open one to see each step and what it cost. Times are UTC.</p></div>
      <DataTable label="Jobs" rows={shown} rowKey={(r) => `${r.type}:${r.id}`} rowHref={(r) => adminRoutes.job(r.type, r.id)} Link={Link} defaultSort={{ key: "last", dir: "desc" }}
        toolbar={<Segmented aria-label="Show" size="sm" value={only} onChange={setOnly} options={[{ value: "all", label: "All" }, { value: "failed", label: "With a failure" }]} />}
        empty={<p className="py-6 text-ink-2">{only === "failed" ? "Nothing failed." : "Nothing ran yet."}</p>}
        columns={[
          { key: "name", header: "What", value: (r) => r.name }, { key: "type", header: "Kind", align: "left", value: (r) => label(r.type) }, { key: "workspace", header: "Workspace", align: "left", value: (r) => r.workspace },
          { key: "events", header: "Notes", value: (r) => r.events }, { key: "failed", header: "Failed", value: (r) => r.failed, render: (r) => <span className={r.failed ? "font-[620] text-bad-ink" : undefined}>{r.failed}</span> },
          { key: "took", header: "From first to last", value: (r) => (Date.parse(r.lastAt) - Date.parse(r.startedAt)) / 1000, render: (r) => span((Date.parse(r.lastAt) - Date.parse(r.startedAt)) / 1000) }, { key: "last", header: "Last note", value: (r) => r.lastAt, render: (r) => at(r.lastAt) },
        ]} />
    </div>
  );
}
