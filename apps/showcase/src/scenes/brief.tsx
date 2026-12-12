import { useRef, useState, type CSSProperties } from "react";
import { Button, cn, FRAME_SHAPES } from "@marketone/ui";
import { ideas, sentence } from "../data/show.ts";
import { AppFrame } from "../shell.tsx";
import { useAutoClick, useBeats, useStage, useTyping } from "../stage.tsx";
import { Photo, room } from "./setup-parts.tsx";
import "./opening/opening.css";

const SHAPES = ["4:5", "9:16", "9:16", "1:1", "4:5"] as const;
/** Keeps the product in view where the frame is narrower than the picture. */
const AT: Record<string, string> = { "kallax-desk": "78% 60%", "kallax-unit": "55% 100%", billy: "72% 50%", alex: "90% 80%" };
/** What Lucy takes from the sentence, in the sentence's own words. */
const NOTED = ["Students in London", "Desks and storage", "Before term starts"];

export default function Brief() {
  const { next, auto } = useStage(), go = useRef<HTMLButtonElement>(null), field = useRef<HTMLTextAreaElement>(null);
  // Once a person types or picks an idea, their words win
  const [own, setOwn] = useState<string | null>(null);
  const started = useBeats([350]) > 0, { typed, done } = useTyping(sentence, started && own === null, 31);
  const text = own ?? typed, // Hands-free the sentence is the only thing to read, so nothing else moves while it stands there
    understood = !auto && own === null && done, noted = useBeats([500, 1000, 1500, 2000], understood);
  useAutoClick(go, own === null && done, 3400);
  return (
    <AppFrame>
      <div className="flex min-h-[calc(100dvh-72px)] flex-col">
        <form onSubmit={(e) => { e.preventDefault(); next(); }}>
          <h1 className="type-subheading text-ink-2"><label htmlFor="request">What do you want to advertise?</label></h1>
          <div className="mt-4 border-b-2 border-ink pb-5 transition-colors focus-within:border-accent-ink">
            <div className="relative">
              <p aria-hidden className={cn(BIG, "pointer-events-none", !text && "text-ink-3 opacity-60")}>
                {text || (started ? "" : ideas[0]!.sentence)}<span className={cn("ml-[0.06em] inline-block h-[0.82em] w-[3px] translate-y-[0.08em] rounded-full bg-accent-ink", !text && "hidden")} />
              </p>
              <textarea
                ref={field} id="request" value={text} maxLength={200} autoComplete="off" spellCheck={false}
                onChange={(e) => setOwn(e.target.value.replace(/\n/g, " "))} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); next(); } }}
                className={cn(BIG, "absolute inset-0 size-full resize-none overflow-hidden bg-transparent text-transparent caret-transparent outline-none")}
              />
            </div>
          </div>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
            <p aria-live="polite" className="flex min-h-10 min-w-0 flex-1 basis-64 flex-wrap items-center gap-1.5">
              {noted > 0 ? <><span className="mr-1 text-ink-2">Noted:</span>{NOTED.slice(0, noted).map((h) => <span key={h} className="op-rise rounded-chip bg-accent-soft px-2.5 py-1 font-[560]">{h}</span>)}</> : <span className="text-lg text-ink-2">{auto ? "One sentence is enough." : "Add a budget or dates if you have them. Leave them out and Lucy suggests both."}</span>}
            </p>
            <Button ref={go} type="submit" variant="primary" size="lg" className="max-sm:w-full">Make a plan</Button>
          </div>
        </form>

        <section aria-labelledby="ideas" className="mt-auto pt-10">
          <h2 id="ideas" className="type-subheading mb-3">{understood ? "Products that fit your sentence" : "Or start from one of these"}</h2>
          <ul className="scrollbar-none -mx-4 flex overflow-x-auto px-4 md:mx-0 md:px-0" style={{ "--H": "clamp(200px, 38dvh, 344px)" } as CSSProperties}>
            {ideas.map((idea, i) => {
              const shape = FRAME_SHAPES[SHAPES[i]!], out = understood && !idea.fits, on = understood && idea.fits && noted > 1;
              return (
                <li key={idea.id} className="w-[190px] shrink-0 md:w-auto md:flex-1">
                  <button type="button" onClick={() => { setOwn(idea.sentence); go.current?.focus({ preventScroll: true }); }} className={cn("group flex w-full flex-col text-left outline-none transition-[opacity,filter] duration-[420ms]", out && "opacity-40 saturate-[.2]")}>
                    <span className="flex w-full items-end border-b-2 border-ink" style={{ height: "calc(var(--H) + 2px)" }}>
                      <span className="lineup-frame lineup-settle relative flex max-w-[calc(100%-14px)] flex-col overflow-hidden rounded-media rounded-b-[3px]" style={{ "--w": shape.w, "--t": shape.t, "--i": i } as CSSProperties}>
                        <Photo src={idea.id === "valevag" ? "media/products/valevag.webp" : room(idea.id)} at={AT[idea.id]} className="min-h-0 flex-1" />
                        <span className="type-heading block bg-accent px-3.5 pb-3.5 pt-3 text-[18px] leading-[1.08] text-on-accent">{idea.title}</span>
                        <span aria-hidden className={cn("absolute inset-0 rounded-media rounded-b-[3px] transition-shadow duration-220", on ? "shadow-[inset_0_0_0_3px_var(--accent-ink)]" : "shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--ink)_14%,transparent)] group-hover:shadow-[inset_0_0_0_3px_var(--accent-ink)] group-focus-visible:shadow-[inset_0_0_0_3px_var(--accent-ink)]")} />
                      </span>
                    </span>
                    {!auto && <span className="type-note block pr-5 pt-2.5 text-[14px] text-ink-2">{idea.why}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </AppFrame>
  );
}
const BIG = "type-verdict block min-h-[3.21em] w-full whitespace-pre-wrap break-words text-[clamp(28px,3.9vw,56px)] [text-wrap:wrap]";
