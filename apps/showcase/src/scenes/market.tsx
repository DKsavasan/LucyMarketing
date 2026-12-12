import { useRef, type CSSProperties } from "react";
import { Button, cn, ToneShape, WorkingMark } from "@marketone/ui";
import { competitors, personas, phrases } from "../data/show.ts";
import { OnboardingFrame } from "../shell.tsx";
import { useAutoClick, useBeats, useStage } from "../stage.tsx";
import { Foot, Photo, room } from "./setup-parts.tsx";

// Three sentences people wrote themselves: the price, the worry and the small room. The ads are built on these
const heard = [phrases[2]!, phrases[1]!, phrases[0]!];
/** Time to read a sentence in peace: the fade in, a moment to find it, then about three words a second. */
const toRead = (text: string) => 450 + 1500 + text.split(" ").length * 300;
const HEARD = heard.map((_, i) => 250 + heard.slice(0, i).reduce((n, p) => n + toRead(p.text), 0));
const GAP = HEARD.at(-1)! + toRead(heard.at(-1)!.text), RIVALS = GAP + 3200, GROUPS = RIVALS + 6500, OTHERS = GROUPS + 5500;
/** How tall each group stands on the line, next to the one worth starting with. */
const STAND = [1, 0.5, 0.42, 0.46];
/** The words worth hearing, in the brand's colour. */
const KEY = /(small spaces|doesn't feel flimsy|cheap furniture|very easy to build|nice tidy manner)/;

export default function Market() {
  const { next } = useStage(), button = useRef<HTMLButtonElement>(null);
  const beat = useBeats([...HEARD, GAP, RIVALS, GROUPS, OTHERS]);
  const n = heard.length, said = Math.min(beat, n), gap = beat > n, rivals = beat > n + 1, groups = beat > n + 2, all = beat > n + 3;
  const now = heard[said - 1];
  useAutoClick(button, all, 7500);
  return (
    <OnboardingFrame step={1}>
      <p aria-live="polite" className="mt-3 flex items-center gap-2.5 text-lg text-ink-2 md:mt-7">
        {gap ? <ToneShape tone="good" /> : <WorkingMark className="text-[13px] text-accent-ink" />}
        {gap ? "Read buyers, then compared three competitors" : "Listening to people who buy furniture"}
      </p>

      {!gap ? (
        <>
          <div className="mt-5 min-h-[260px] md:min-h-[296px]">
            {now && (
              <figure key={said} className="animate-settle">
                <blockquote className="type-display max-w-[24ch] text-[clamp(30px,4.9vw,66px)] leading-[1.03]">“{now.text.split(KEY).map((part, i) => (i % 2 ? <span key={i} className="text-accent-ink">{part}</span> : part))}”</blockquote>
                <figcaption className="mt-4 text-lg text-ink-2">{now.from}</figcaption>
              </figure>
            )}
          </div>
          <ol className="mt-4 border-t-2 border-ink">
            {heard.slice(0, Math.max(0, said - 1)).reverse().map((p) => (
              <li key={p.text} className="grid animate-fade-in gap-x-8 gap-y-0.5 border-b border-line py-3.5 md:grid-cols-[minmax(0,1fr)_auto] md:items-baseline">
                <span className="text-lg">{p.text}</span><span className="type-note text-[14px] text-ink-2">{p.from}</span>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <>
          <div className="mt-5 grid gap-x-16 gap-y-6 md:min-h-[186px] md:grid-cols-[minmax(0,1fr)_348px]">
            <h1 className="type-display animate-settle text-[clamp(38px,min(5.6vw,8.6dvh),76px)]">{competitors[0]!.gap}</h1>
            {rivals && (
              <dl className="self-start border-t border-line md:mt-2">
                {competitors.map((c, i) => (
                  <div key={c.name} className="animate-fade-in border-b border-line py-2.5" style={{ animationDelay: `${i * 140}ms`, animationFillMode: "backwards" }}>
                    <dt className="font-[600]">{c.name}</dt><dd className="type-note text-[14px] text-ink-2">{c.says}</dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
          {groups && (
            <section aria-labelledby="groups" className="mt-8 md:mt-[4dvh]">
              <h2 id="groups" className="type-subheading animate-fade-in">Four kinds of buyers. Start with the first.</h2>
              <ul className="mt-4 grid gap-y-6 md:mt-3 md:grid-cols-[2.5fr_1fr_1fr_1fr]" style={{ "--H": "clamp(150px, calc(49dvh - 195px), 248px)" } as CSSProperties}>
                {personas.map((p, i) => (
                  <li key={p.id} className="flex flex-col">
                    <div className="flex border-b-2 border-ink md:h-[calc(var(--H)+2px)] md:items-end md:pr-4">
                      <div className={cn("animate-settle relative flex w-full flex-col justify-end overflow-hidden rounded-media rounded-b-[3px] p-4", p.chosen ? "bg-accent text-on-accent md:p-5" : "min-h-[92px] bg-accent-soft text-accent-ink")} style={{ height: `calc(var(--H) * ${STAND[i]})`, animationDelay: `${i * 130}ms`, animationFillMode: "backwards" }}>
                        {p.chosen && <Photo src={room("kallax-desk")} at="88% 60%" className="!absolute inset-y-0 right-0 w-[46%]" />}
                        <p className={cn(p.chosen ? "type-title max-w-[50%] text-[clamp(24px,2.3vw,33px)] leading-[1.06]" : "type-heading text-[17px]")}>{p.name}</p>
                      </div>
                    </div>
                    <p className={cn("pr-6 pt-3", p.chosen ? "max-w-[44ch]" : "type-note text-ink-2")}>{p.why}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      <Foot action={<Button ref={button} variant="primary" size="lg" onClick={next}>Connect your ad accounts</Button>} />
    </OnboardingFrame>
  );
}
