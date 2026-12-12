import Link from "next/link";
import { cn, ToneShape } from "@marketone/ui";

/** One thing that is fine or is not. `ok` null: only a fact. */
export function StatusLine({ ok, title, detail, href }: { ok: boolean | null; title: string; detail?: string; href?: string }) {
  const body = <><span className={cn("flex w-4 shrink-0 justify-center", ok === null ? "text-ink-3" : ok ? "text-good-ink" : "text-bad-ink")}>{ok !== null && <ToneShape tone={ok ? "good" : "bad"} />}</span><span className="font-[580]">{title}</span>{detail && <span className="type-note min-w-0 truncate text-ink-2">{detail}</span>}</>;
  return <li className="border-t border-line">{href ? <Link href={href} className="flex items-baseline gap-3 py-2.5 hover:bg-sunken">{body}</Link> : <div className="flex items-baseline gap-3 py-2.5">{body}</div>}</li>;
}
