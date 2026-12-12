import type { ReactNode } from "react";
import { cn } from "@marketone/ui";

/** One question on the page. The heading is the question or its answer, never a label for a box. */
export function Section({ title, id, aside, note, children, className }: { title: ReactNode; id: string; aside?: ReactNode; note?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section aria-labelledby={`${id}-title`} id={id} className={cn("flex min-w-0 flex-col gap-5", className)}>
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h2 id={`${id}-title`} className="type-heading">{title}</h2>
          {note && <p className="mt-1.5 max-w-reading text-ink-2">{note}</p>}
        </div>
        {aside}
      </header>
      {children}
    </section>
  );
}
