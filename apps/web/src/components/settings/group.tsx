import type { ReactNode } from "react";

/** One subject of the page. Its id is where the list of links on the left goes. */
export function Group({ id, title, note, aside, children }: { id: string; title: string; note?: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-20 border-t border-line pt-7 first:border-0 first:pt-0 lg:scroll-mt-10">
      <div className="flex items-start justify-between gap-6">
        <div className="min-w-0">
          <h2 id={`${id}-title`} className="type-heading">{title}</h2>
          {note && <p className="mt-1.5 max-w-[60ch] text-ink-2">{note}</p>}
        </div>
        {aside}
      </div>
      <div className="mt-5">{children}</div>
    </section>
  );
}
