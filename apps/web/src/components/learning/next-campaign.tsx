"use client";
import Link from "next/link";
import { Button, cn } from "@marketone/ui";
import { routes } from "@/lib/routes.ts";
import type { LearningScreen, LessonCard, PlanChange } from "@/server/learning/loaders.ts";
import { instruction } from "./words.ts";

/** What the next plan will do because of the lessons that are switched on. It changes as the switches do. */
export function NextCampaign({ lessons, isOn, toTest, draft }: { lessons: LessonCard[]; isOn: (l: LessonCard) => boolean; toTest: string | null; draft: string | null }) {
  // Two campaigns can teach the same thing. It is said once, and stays while either lesson is on
  const told: { text: string; on: boolean; fewer: boolean }[] = [];
  for (const l of lessons) {
    if (!l.nextTime) continue;
    const text = instruction(l.nextTime), same = told.find((t) => t.text === text);
    if (same) same.on ||= isOn(l); else told.push({ text, on: isOn(l), fewer: l.better === false });
  }
  return (
    <section aria-labelledby="next" className="rounded-sheet bg-surface p-6 shadow-lift xl:sticky xl:top-8">
      <h2 id="next" className="type-heading">Your next campaign</h2>
      <ul className="mt-4 flex flex-col">
        {told.slice(0, 6).map((l) => (
          <li key={l.text} className={cn("grid transition-[grid-template-rows,opacity] duration-220", l.on ? "grid-rows-[1fr]" : "grid-rows-[0fr] opacity-0")} aria-hidden={!l.on}>
            <div className="overflow-hidden"><p className="flex gap-3 py-2"><span aria-hidden className={cn("mt-[5px] h-3 w-2 shrink-0 rounded-[2px]", l.fewer ? "border-[1.5px] border-edge" : "brand-fill")} />{l.text}</p></div>
          </li>
        ))}
        {!told.some((t) => t.on) && <li className="py-2 text-ink-2">Every lesson is switched off, so the next plan starts from your brand and published averages.</li>}
        {toTest && <li className="flex gap-3 py-2"><span aria-hidden className="mt-[5px] h-3 w-2 shrink-0 rounded-[2px] border-[1.5px] border-dashed border-edge" /><span>Try something new: {toTest}</span></li>}
      </ul>
      <Button asChild variant="primary" size="lg" block className="mt-5"><Link href={draft ?? routes.newCampaign}>{draft ? "Open the drafted campaign" : "Plan the next campaign"}</Link></Button>
    </section>
  );
}

/** A plan that already changed, next to the one before it. */
export function Changed({ change }: { change: PlanChange }) {
  const rows = change.compared?.rows.filter((r) => r.changed) ?? [];
  return (
    <section aria-labelledby="changed">
      <h2 id="changed" className="type-heading">What changed in <Link href={change.href} className="underline decoration-line-strong decoration-2 underline-offset-4 hover:decoration-accent-ink">{change.name}</Link></h2>
      <div className="mt-5 grid gap-x-14 gap-y-8 lg:grid-cols-2">
        <ul className="flex flex-col gap-4">
          {change.changes.map((c, n) => (
            <li key={n}><p className="font-[600]">{c.change}</p><p className="type-note mt-0.5 max-w-reading text-ink-2">{[c.lesson, ...(c.evidence !== c.lesson ? [c.evidence] : [])].filter(Boolean).map((x) => (/[.!?]$/.test(x) ? x : `${x}.`)).join(" ")}</p></li>
          ))}
        </ul>
        {change.compared && rows.length > 0 && (
          <table className="w-full self-start text-left">
            <thead><tr className="type-note text-ink-2"><th className="sr-only">Part of the plan</th><th className="w-[38%] pb-2 pr-4 font-[430]">{change.compared.name}</th><th className="w-[38%] pb-2 font-[430]">{change.name}</th></tr></thead>
            <tbody>
              {rows.map((r) => <tr key={r.label} className="border-t border-line align-top"><th scope="row" className="type-note py-2.5 pr-4 font-[430] text-ink-2">{r.label}</th><td className="py-2.5 pr-4 text-ink-2 first-letter:uppercase">{r.before || "None"}</td><td className="py-2.5 font-[600] first-letter:uppercase">{r.after || "None"}</td></tr>)}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}

export const draftOf = (view: LearningScreen): string | null => view.digests[0]?.draft?.href ?? null;
