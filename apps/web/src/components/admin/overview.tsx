"use client";
import Link from "next/link";
import { StatusLine } from "./status-line.tsx";
import type { AdminHome } from "@/server/admin/loaders.ts";
import { adminRoutes, at, count, label, usd } from "./words.ts";
import { ADMIN_LABELS } from "./history.tsx";

const link = "font-[580] underline decoration-line-strong underline-offset-4 hover:decoration-accent-ink";
/** What needs a look first, then the ways in. */
export function Overview({ home }: { home: AdminHome }) {
  const { outbox, usage, runs, tables, changes } = home, stuck = outbox.workspaces.reduce((n, w) => n + w.failed, 0), waiting = outbox.workspaces.reduce((n, w) => n + w.pending, 0), bad = runs.filter((r) => r.failed > 0);
  return (
    <div className="flex flex-col gap-12">
      <div>
        <h1 className="type-title">Admin</h1>
        <ul className="mt-6 border-b border-line">
          <StatusLine ok={outbox.service.ok} title={outbox.service.ok ? "Memory is answering" : "Memory is not answering"} detail={outbox.service.ok ? `${count(waiting, "fact")} waiting to be saved` : outbox.service.detail} href={adminRoutes.memory} />
          {stuck > 0 && <StatusLine ok={false} title={`${count(stuck, "fact")} could not be saved to memory`} detail="Try them again from the memory page" href={adminRoutes.memory} />}
          <StatusLine ok={!bad.length} title={bad.length ? `${count(bad.length, "recent job")} had a step that failed` : "No recent job failed"} detail={bad.length ? bad.slice(0, 3).map((b) => b.name).join(", ") : "Last 7 days"} href={adminRoutes.jobs} />
          <StatusLine ok={!outbox.missingKeys.length} title={outbox.missingKeys.length ? `${count(outbox.missingKeys.length, "key")} not set` : "Every service has its key"} detail={outbox.missingKeys.join(", ")} />
          <StatusLine ok={null} title={`${usd(usage.totalUsd)} spent in 30 days`} detail={`${count(usage.calls, "call")}, ${usage.failed.toLocaleString("en-US")} failed`} href={adminRoutes.costs} />
        </ul>
      </div>
      <section aria-labelledby="edit">
        <h2 id="edit" className="type-heading">What you can edit</h2>
        <ul className="mt-4 grid gap-x-12 border-b border-line md:grid-cols-2">
          {tables.map((t) => <li key={t.name} className="flex items-baseline justify-between gap-6 border-t border-line py-2.5"><div className="min-w-0"><Link href={adminRoutes.table(t.name)} className={link}>{t.label}</Link><p className="type-note text-ink-2">{t.about}</p></div><span className="type-dense shrink-0 text-ink-2">{t.rows.toLocaleString("en-US")}</span></li>)}
          <li className="flex items-baseline justify-between gap-6 border-t border-line py-2.5"><div><Link href={adminRoutes.prompts} className={link}>Prompts</Link><p className="type-note text-ink-2">What each model is told, with every earlier version.</p></div><span className="type-dense text-ink-2">{home.prompts}</span></li>
        </ul>
      </section>
      {changes.length > 0 && (
        <section aria-labelledby="changes">
          <h2 id="changes" className="type-heading">Latest edits</h2>
          <ul className="mt-4 border-b border-line">{changes.map((c) => <li key={c.id} className="flex flex-wrap items-baseline justify-between gap-x-6 border-t border-line py-2.5"><span className="min-w-0">{c.by} {c.kind} <Link href={adminRoutes.table(c.table)} className={link}>{ADMIN_LABELS[c.table] ?? label(c.table)}</Link>{c.fields.length > 0 && <span className="text-ink-2">, {c.fields.map((f) => label(f).toLowerCase()).join(", ")}</span>}</span><span className="type-dense text-ink-2">{at(c.at)}</span></li>)}</ul>
        </section>
      )}
    </div>
  );
}
