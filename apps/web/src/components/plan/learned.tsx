import type { CampaignPlan } from "@marketone/core";
import { cn } from "@marketone/ui";

const stop = (s: string) => (/[.!?]$/.test(s.trim()) ? s : `${s.trim()}.`);

/** What past results changed in this plan, with the numbers that say so. */
export function Learned({ items }: { items: CampaignPlan["learned"] }) {
  if (!items.length) return null;
  return (
    <section aria-labelledby="learned" className="mt-8 rounded-panel bg-accent-soft px-5 py-4">
      <h2 id="learned" className="type-subheading text-accent-ink">Different because of last time</h2>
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
