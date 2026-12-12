"use client";
import { useState } from "react";
import { Button, DataTable, Dialog } from "@marketone/ui";
import { rebuildWorkspaceMemory, retryMemory } from "@/server/admin/actions.ts";
import type { OutboxView } from "@/server/admin/monitor.ts";
import { StatusLine } from "./status-line.tsx";
import { at, count, label } from "./words.ts";
import { useSave } from "./use-admin.ts";

type Space = OutboxView["workspaces"][number];
export function Memory({ outbox }: { outbox: OutboxView }) {
  const { busy, save } = useSave(), [asked, setAsked] = useState<Space | null>(null), waiting = outbox.workspaces.reduce((n, w) => n + w.pending, 0), failed = outbox.workspaces.reduce((n, w) => n + w.failed, 0);
  return (
    <div className="flex flex-col gap-10">
      <div>
        <h1 className="type-title">Memory</h1>
        <ul className="mt-6 border-b border-line">
          <StatusLine ok={outbox.service.ok} title={outbox.service.ok ? "The memory service is answering" : "The memory service is not answering"} detail={outbox.service.ok ? undefined : `${outbox.service.detail}. Campaigns keep working, and facts wait here until it is back.`} />
          <StatusLine ok={failed === 0} title={failed ? `${count(failed, "fact")} gave up` : "Nothing gave up"} detail={`${count(waiting, "fact")} waiting`} />
        </ul>
      </div>
      <DataTable label="Memory by workspace" rows={outbox.workspaces} rowKey={(w) => w.workspaceId} defaultSort={{ key: "failed", dir: "desc" }} empty={<p className="py-6 text-ink-2">No workspace has sent anything yet.</p>} columns={[
        { key: "workspace", header: "Workspace", value: (w) => w.workspace || "Deleted" }, { key: "failed", header: "Gave up", value: (w) => w.failed, render: (w) => <span className={w.failed ? "font-[620] text-bad-ink" : undefined}>{w.failed}</span> }, { key: "pending", header: "Waiting", value: (w) => w.pending }, { key: "done", header: "Saved", value: (w) => w.done },
        { key: "last", header: "Last saved", value: (w) => w.lastSent, render: (w) => at(w.lastSent) }, { key: "error", header: "Last problem", align: "left", value: (w) => w.lastError, render: (w) => <span className="block max-w-64 truncate" title={w.lastError ?? undefined}>{w.lastError ?? ""}</span> },
        { key: "do", header: "", name: "Actions", sortable: false, required: true, render: (w) => <span className="flex justify-end gap-1.5"><Button size="sm" disabled={busy || w.pending + w.failed === 0} onClick={() => void save(() => retryMemory({ workspaceId: w.workspaceId })).then((r) => r.ok)}>Try again now</Button><Button size="sm" variant="ghost" disabled={busy} onClick={() => setAsked(w)}>Rebuild</Button></span> },
      ]} />
      {outbox.failed.length > 0 && <section><h2 className="type-heading mb-3">Facts that gave up</h2><DataTable label="Facts that gave up" rows={outbox.failed} rowKey={(f) => f.id} maxHeight={480} columns={[{ key: "kind", header: "Kind", value: (f) => label(f.kind) }, { key: "workspace", header: "Workspace", align: "left", value: (f) => f.workspace }, { key: "attempts", header: "Tries", value: (f) => f.attempts }, { key: "at", header: "Since", value: (f) => f.at, render: (f) => at(f.at) }, { key: "error", header: "Problem", align: "left", value: (f) => f.error, render: (f) => <span className="block max-w-[420px] truncate" title={f.error ?? undefined}>{f.error}</span> }]} /></section>}
      <Dialog open={asked !== null} onOpenChange={(o) => !o && setAsked(null)} size="sm" title={`Rebuild the memory of ${asked?.workspace ?? ""}?`} description="Sample memory is emptied and every saved fact is sent again. Real results are never emptied, only missing facts are added." footer={<><Button onClick={() => setAsked(null)}>Cancel</Button><Button variant="primary" loading={busy} loadingLabel="Rebuilding" onClick={() => asked && void save(() => rebuildWorkspaceMemory({ workspaceId: asked.workspaceId }), { done: "Every fact is on its way again" }).then((r) => r.ok && setAsked(null))}>Rebuild</Button></>} />
    </div>
  );
}
