import { useRef, type CSSProperties } from "react";
import { Button, cn, ToneShape, WorkingMark } from "@marketone/ui";
import { competitors, personas } from "../data/show.ts";
import { OnboardingFrame } from "../shell.tsx";
import { useAutoClick, useBeats, useStage } from "../stage.tsx";
import { Foot, Photo, room } from "./setup-parts.tsx";
import "./opening/opening.css";

// The last sentence of a real review, phrases[0] in show.ts. It leads to the gap that nobody else talks about
const FROM = "IKEA product review";
const GAP = 3500;
/** How tall each group stands on the line, next to the one worth starting with. */
const STAND = [1, 0.5, 0.42, 0.46];

export default function Market() {
  const { next, auto } = useStage(), button = useRef<HTMLButtonElement>(null);
  const gap = useBeats([GAP]) > 0;
  useAutoClick(button, gap, 4100);
  return (
    <OnboardingFrame step={1}>
      <p aria-live="polite" className="mt-3 flex items-center gap-2.5 text-[22px] text-ink-2 md:mt-7">
        {gap ? <ToneShape tone="good" /> : <WorkingMark className="text-[13px] text-accent-ink" />}
        {gap ? "What three competitors miss" : "Lucy reads what buyers say"}
      </p>

      {!gap ? (
        <figure className="mt-[8dvh] op-rise">
          <blockquote className="type-display max-w-[15ch] text-[clamp(44px,8.6vw,124px)] leading-[0.98]">“Works well for <span className="text-accent-ink">small spaces</span>.”</blockquote>
          <figcaption className="mt-7 text-xl text-ink-2">{FROM}</figcaption>
        </figure>
      ) : (
        <>
          <div className="mt-5 grid gap-x-16 gap-y-6 md:min-h-[186px] md:grid-cols-[minmax(0,1fr)_348px]">
            <h1 className="type-display op-rise text-[clamp(38px,min(5.6vw,8.6dvh),76px)]">{competitors[0]!.gap}</h1>
              <dl className="self-start border-t border-line md:mt-2">
                {competitors.map((c, i) => (
                  <div key={c.name} className="animate-fade-in border-b border-line py-2.5" style={{ animationDelay: `${i * 140}ms`, animationFillMode: "backwards" }}>
                    <dt className="font-[600]">{c.name}</dt>{!auto && <dd className="type-note text-[14px] text-ink-2">{c.says}</dd>}
                  </div>
                ))}
              </dl>
          </div>
            <section aria-labelledby="groups" className="mt-8 md:mt-[4dvh]">
              <h2 id="groups" className="type-subheading animate-fade-in">Four kinds of buyers. Start with the first.</h2>
              <ul className="mt-4 grid gap-y-6 md:mt-3 md:grid-cols-[2.5fr_1fr_1fr_1fr]" style={{ "--H": "clamp(150px, calc(49dvh - 195px), 248px)" } as CSSProperties}>
                {personas.map((p, i) => (
                  <li key={p.id} className="flex flex-col">
                    <div className="flex border-b-2 border-ink md:h-[calc(var(--H)+2px)] md:items-end md:pr-4">
                      <div className={cn("animate-fade-in relative flex w-full flex-col justify-end overflow-hidden rounded-media rounded-b-[3px] p-4", p.chosen ? "bg-accent text-on-accent md:p-5" : "min-h-[92px] bg-accent-soft text-accent-ink")} style={{ height: `calc(var(--H) * ${STAND[i]})`, animationDuration: "420ms", animationDelay: `${i * 130}ms`, animationFillMode: "backwards" }}>
                        {p.chosen && <Photo src={room("kallax-desk")} at="88% 60%" className="!absolute inset-y-0 right-0 w-[46%]" />}
                        <p className={cn(p.chosen ? "type-title max-w-[50%] text-[clamp(24px,2.3vw,33px)] leading-[1.06]" : "type-heading text-[17px]")}>{p.name}</p>
                      </div>
                    </div>
                    {!auto && <p className={cn("pr-6 pt-3", p.chosen ? "max-w-[44ch]" : "type-note text-ink-2")}>{p.why}</p>}
                  </li>
                ))}
              </ul>
            </section>
        </>
      )}
      <Foot action={<Button ref={button} variant="primary" size="lg" onClick={next}>Connect your ad accounts</Button>} />
    </OnboardingFrame>
  );
}
