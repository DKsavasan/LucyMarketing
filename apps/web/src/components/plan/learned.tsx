import type { CampaignPlan, PlanWarning } from "@marketone/core";
import { cn } from "@marketone/ui";

const stop = (s: string) => (/[.!?]$/.test(s.trim()) ? s : `${s.trim()}.`);

/** What past results changed in this plan, with the numbers that say so. When they changed nothing, why not. */
export function Learned({ items, notes }: { items: CampaignPlan["learned"]; notes: readonly PlanWarning[] }) {
  const early = notes.find((n) => n.code === "too_early");
  if (!items.length) return early ? (
    <section aria-labelledby="learned" className="mt-8 rounded-panel bg-surface px-5 py-4">
      <h2 id="learned" className="type-subheading">What last time says so far</h2>
      <p className="mt-1 max-w-reading text-ink-2">{early.message}</p>
    </section>
  ) : null;
  // Each line says so itself when it comes from an example, also after the brand has results of its own
  const made = items.every((l) => /\bexample campaigns?\b/i.test(`${l.lesson} ${l.evidence}`));
  return (
    <section aria-labelledby="learned" className="mt-8 rounded-panel bg-accent-soft px-5 py-4">
      <h2 id="learned" className="type-subheading text-accent-ink">{made ? "Different because of the example campaigns" : "Different because of last time"}</h2>
      <ul className={cn("mt-2 grid gap-x-10 gap-y-3.5", items.length === 2 && "md:grid-cols-2", items.length > 2 && "md:grid-cols-3")}>
        {items.map((l, i) => (
          <li key={i} className="max-w-reading">
            <p className="font-[600]">{l.change}</p>
            <p className="type-note mt-0.5 text-ink-2">{stop(l.lesson)} {l.evidence !== l.lesson && stop(l.evidence)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
