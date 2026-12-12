"use client";
import { cn, Tooltip } from "@marketone/ui";
import type { TriedGroup } from "@/server/learning/loaders.ts";
import { againstAverage, count, short } from "./words.ts";

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Everything this brand could run, with the parts nobody has tried left as empty outlines. */
export function Untried({ groups, toTest }: { groups: TriedGroup[]; toTest: { idea: string; why: string }[] }) {
  const rows = groups.filter((g) => g.tried.length + g.never.length > 0), left = rows.reduce((n, g) => n + g.never.length, 0);
  if (!rows.length) return null;
  return (
    <section aria-labelledby="untried">
      <h2 id="untried" className="type-heading">{left ? `${count(left, "thing")} you have never tried` : "You have tried a bit of everything"}</h2>
      <p className="mt-1.5 max-w-reading text-ink-2">{left ? "Every audience gets at least one ad that tries something new, so Lucy never only repeats what worked before." : "Lucy keeps testing new mixes of them in every campaign."}</p>
      <dl className="mt-6">
        {rows.map((g) => (
          <div key={g.key} className="grid gap-x-8 gap-y-2.5 border-t border-line py-4 md:grid-cols-[168px_minmax(0,1fr)]">
            <dt className="pt-1 font-[580]">{g.label}</dt>
            <dd className="flex flex-wrap gap-2">
              {g.never.map((n) => <span key={n.key} className="inline-flex h-8 items-center rounded-chip border-[1.5px] border-dashed border-edge px-2.5 text-ink">{short(n.label)}<span className="sr-only">, never tried</span></span>)}
              {g.tried.map((t) => {
                const good = t.index !== null && t.index >= 1.03;
                return (
                  <Tooltip key={t.key} content={t.index === null ? `${count(t.ads, "ad")} so far, not judged yet` : `${count(t.ads, "ad")} tried. ${againstAverage(t.index)}`}>
                    <span tabIndex={0} className={cn("inline-flex h-8 items-center gap-2 rounded-chip px-2.5", good ? "bg-accent-soft text-accent-ink" : "bg-sunken text-ink-2")}>
                      <span aria-hidden className="flex h-3.5 w-1.5 items-end"><span className={cn("w-full rounded-[1.5px]", t.index === null ? "hatch h-full" : good ? "bg-accent-ink" : "bg-ink-3")} style={t.index === null ? undefined : { height: `${Math.max(18, Math.min(100, t.index * 55))}%` }} /></span>
                      {short(t.label)}
                    </span>
                  </Tooltip>
                );
              })}
            </dd>
          </div>
        ))}
      </dl>
      {toTest.length > 0 && (
        <div className="border-t border-line pt-5">
          <h3 className="font-[580]">Worth testing first</h3>
          <ul className="mt-2 grid gap-x-12 gap-y-4 md:grid-cols-2">{toTest.slice(0, 4).map((t) => <li key={t.idea}><p>{t.idea}</p>{t.why && plain(t.why) !== plain(t.idea) && <p className="type-note mt-0.5 text-ink-2">{t.why}</p>}</li>)}</ul>
        </div>
      )}
    </section>
  );
}
