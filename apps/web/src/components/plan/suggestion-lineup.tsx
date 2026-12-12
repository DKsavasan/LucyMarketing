import type { AspectRatio } from "@marketone/core";
import { cn, FRAME_SHAPES } from "@marketone/ui";
import type { NewCampaign } from "@/server/plan/screen.ts";

export type Suggestion = NewCampaign["suggestions"][number];

/** Photos can take the tall shapes; words on their own sit better in the squarer ones. */
const WITH_PHOTO: AspectRatio[] = ["4:5", "9:16", "1:1", "4:5", "1:1", "9:16"];
const WITHOUT: AspectRatio[] = ["1:1", "4:5", "1:1", "4:5", "1:1", "4:5"];
const LOOK: Record<Suggestion["kind"], string> = {
  offer: "bg-accent text-on-accent", product: "bg-accent-line text-ink", season: "bg-accent-soft text-accent-ink",
  gap: "bg-ink text-ground", lesson: "bg-raised text-ink",
};
/** As large as the words allow: short titles shout, and the longest word always fits across the frame. */
const size = (title: string): React.CSSProperties => {
  const usual = title.length <= 16 ? 25 : title.length <= 30 ? 20 : title.length <= 56 ? 17 : 15, longest = Math.max(...title.split(/\s+/).map((w) => w.length));
  const px = Math.max(12, Math.min(usual, Math.floor(126 / (longest * 0.66))));
  return { fontSize: px, lineHeight: px > 20 ? 1.03 : 1.1 };
};

/** Ideas from this brand, already standing in ad shapes. Tapping one writes its sentence. */
export function SuggestionLineup({ suggestions, chosen, onChoose, disabled }: { suggestions: Suggestion[]; chosen: string | null; onChoose: (s: Suggestion) => void; disabled?: boolean }) {
  let photos = 0, posters = 0;
  const aspects = suggestions.map((s) => (s.imageUrl ? WITH_PHOTO[photos++ % WITH_PHOTO.length]! : WITHOUT[posters++ % WITHOUT.length]!)), tallest = Math.max(...aspects.map((a) => FRAME_SHAPES[a].t));
  return (
    <ul className="scrollbar-none -mx-4 flex snap-x snap-proximity overflow-x-auto px-4 md:mx-0 md:px-0" style={{ "--H": "clamp(190px, 29dvh, 264px)" } as React.CSSProperties}>
      {suggestions.map((s, i) => {
        const shape = FRAME_SHAPES[aspects[i]!], on = chosen === s.key;
        return (
          <li key={s.key} className="w-[164px] shrink-0 snap-start scroll-ml-4 md:w-auto md:max-w-[216px] md:flex-1 md:shrink">
            <button type="button" disabled={disabled} aria-pressed={on} aria-label={`${s.title}. ${s.why}`} onClick={() => onChoose(s)} className="group flex h-full w-full flex-col text-left outline-none">
              <span className="flex w-full items-end border-b-2 border-ink pr-3" style={{ height: `calc(var(--H) * ${tallest} + 2px)` }}>
                <span
                  className={cn("lineup-frame lineup-settle relative block max-w-full overflow-hidden rounded-media rounded-b-[3px]", s.imageUrl ? "bg-sunken" : LOOK[s.kind])}
                  style={{ "--w": shape.w, "--t": shape.t, "--i": i } as React.CSSProperties}
                >
                  {s.imageUrl ? (
                    <span className="absolute inset-0 flex flex-col">
                      <img src={s.imageUrl} alt="" className="min-h-0 w-full flex-1 object-cover" />
                      <span className="type-heading block bg-accent px-3 pb-3 pt-2.5 tracking-[-0.025em] text-on-accent" style={size(s.title)}><span className="line-clamp-4">{s.title}</span></span>
                    </span>
                  ) : (
                    <span className="type-heading absolute inset-0 flex flex-col justify-end p-3 tracking-[-0.025em]" style={size(s.title)}><span className="line-clamp-6">{s.title}</span></span>
                  )}
                  <span aria-hidden className={cn("absolute inset-0 rounded-media rounded-b-[3px] transition-shadow", on ? "shadow-[inset_0_0_0_3px_var(--accent-ink),inset_0_0_0_6px_var(--surface)]" : "shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--ink)_14%,transparent)] group-hover:shadow-[inset_0_0_0_3px_var(--accent-ink)] group-focus-visible:shadow-[inset_0_0_0_3px_var(--accent-ink),inset_0_0_0_6px_var(--surface)]")} />
                </span>
              </span>
              <span className="type-note block pr-5 pt-2.5 text-ink-2 group-hover:text-ink">{s.why}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
