import type { ReactNode } from "react";
import { cn } from "../lib/cn.ts";
import { BookOpenTextIcon, ChartBarIcon, GavelIcon, ImageSquareIcon, MegaphoneIcon, PushPinIcon, QuotesIcon, SparkleIcon, TextTIcon } from "../lib/icons.ts";
import { PlainLink, type LinkComponent } from "../lib/link.tsx";

export type RecipeKind = "facts" | "phrases" | "references" | "framework" | "concept" | "prompt" | "model" | "scores" | "results";
export interface RecipeItem { id?: string; text: ReactNode; /** Where it comes from or what it did. */ detail?: ReactNode; href?: string; /** A score or a count at the right end. */ value?: ReactNode }
export interface RecipeStep {
  kind: RecipeKind;
  /** Replaces the plain name of this kind. */
  title?: string;
  items: RecipeItem[];
  /** A long text kept folded, such as the prompt. */
  full?: string;
  note?: ReactNode;
  badge?: ReactNode;
}
export interface RecipeTrailProps { steps: RecipeStep[]; Link?: LinkComponent; className?: string }

export const RECIPE_TITLES: Record<RecipeKind, string> = {
  facts: "Facts from your website", phrases: "Words your buyers use", references: "Ads we learned from", framework: "How the message is built", concept: "The idea",
  prompt: "What we asked for", model: "What made the picture", scores: "What the judges said", results: "What really happened",
};
const GLYPHS: Record<RecipeKind, typeof PushPinIcon> = {
  facts: PushPinIcon, phrases: QuotesIcon, references: BookOpenTextIcon, framework: TextTIcon, concept: MegaphoneIcon, prompt: SparkleIcon, model: ImageSquareIcon, scores: GavelIcon, results: ChartBarIcon,
};

/** "How was this made?": every ingredient in the order it was used, from the first fact to the real result. */
export function RecipeTrail({ steps, Link = PlainLink, className }: RecipeTrailProps) {
  return (
    <ol className={className}>
      {steps.map((step, i) => {
        const Glyph = GLYPHS[step.kind];
        const last = i === steps.length - 1;
        const outcome = step.kind === "results";
        return (
          <li key={`${step.kind}-${i}`} className="relative grid grid-cols-[30px_1fr] gap-x-4">
            {!last && <span aria-hidden className="absolute bottom-0 left-[14px] top-10 w-[2px] bg-line" />}
            <span aria-hidden className={cn("relative flex h-10 w-[30px] items-center justify-center rounded-media rounded-b-[3px] text-[17px]", outcome ? "bg-accent text-on-accent" : "bg-accent-soft text-accent-ink")}><Glyph weight={outcome ? "fill" : "regular"} /></span>
            <div className={cn("min-w-0 pt-2", !last && "pb-7")}>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-[620]">{step.title ?? RECIPE_TITLES[step.kind]}</h3>
                {step.badge}
              </div>
              {step.note && <p className="type-note mt-0.5 max-w-reading text-ink-2">{step.note}</p>}
              {step.items.length > 0 && (
                <ul className="mt-2 flex flex-col gap-2">
                  {step.items.map((item, j) => (
                    <li key={item.id ?? j} className="flex items-baseline justify-between gap-5">
                      <span className="min-w-0 max-w-[62ch]">
                        {item.href ? <Link href={item.href} className="underline decoration-line-strong underline-offset-3 hover:decoration-ink">{item.text}</Link> : item.text}
                        {item.detail && <span className="type-note block text-ink-2">{item.detail}</span>}
                      </span>
                      {item.value !== undefined && <span className="type-dense shrink-0 text-[14px] font-[620]">{item.value}</span>}
                    </li>
                  ))}
                </ul>
              )}
              {step.full && (
                <details className="group mt-2">
                  <summary className="type-label w-fit list-none rounded-chip text-accent-ink hover:underline [&::-webkit-details-marker]:hidden"><span className="group-open:hidden">Read it in full</span><span className="hidden group-open:inline">Hide the full text</span></summary>
                  <p className="type-note mt-2 max-h-72 max-w-reading overflow-auto whitespace-pre-wrap rounded-control bg-sunken p-3.5 text-ink-2">{step.full}</p>
                </details>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
