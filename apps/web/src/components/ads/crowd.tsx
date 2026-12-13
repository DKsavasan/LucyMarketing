import type { CSSProperties } from "react";
import { cn, DemoBadge, ToneShape } from "@marketone/ui";
import type { Reaction } from "./load.ts";

export const wouldStop = (votes: number[]): number => votes.filter((v) => v >= 4).length;
const standing = (vote: number): string => (vote >= 4 ? "h-full brand-fill" : vote === 3 ? "h-[58%] bg-accent-line" : "h-[26%] bg-line-strong");

/** The test audience standing on a line, one small frame per person. Tall means they would stop for the ad, low means they would scroll past. */
export function Crowd({ votes, size, share = 1, className }: { votes: number[] | null; /** How many people take part, while their answers are still coming in. */ size?: number; share?: number; className?: string }) {
  const people = votes?.length ? votes : Array.from({ length: size ?? 40 }, () => null), answered = Math.round(people.length * share);
  const label = votes?.length ? `${wouldStop(votes)} of ${votes.length} people would stop scrolling for this` : `${answered} of ${people.length} people have answered`;
  return (
    <div role="img" aria-label={label} className={cn("flex h-9 w-full max-w-[380px] items-end gap-[2.5px] border-b-2 border-ink", className)}>
      {people.map((vote, i) => (
        <span key={i} className={cn("min-w-0 max-w-[14px] flex-1 rounded-t-[2.5px] transition-[height,background-color] duration-420 ease-settle motion-reduce:transition-none", vote === null ? (i < answered ? "h-[58%] bg-accent-line" : "h-[26%] bg-line") : standing(vote))} style={{ transitionDelay: `${i * 9}ms` } as CSSProperties} />
      ))}
    </div>
  );
}

/** The score in large type, with the crowd it came from. */
export function CrowdScore({ reaction, caveat, className }: { reaction: Reaction; /** Why to trust this test less, if there is a reason. */ caveat?: string; className?: string }) {
  const { votes, score, simulated } = reaction;
  return (
    <div className={className}>
      <div className="flex flex-wrap items-end gap-x-7 gap-y-4">
        <p className="shrink-0"><span className="type-figure tabular text-4xl">{score.toFixed(1)}</span><span className="type-note text-ink-2"> of 5</span></p>
        {votes.length > 0 && <div className="min-w-[200px] flex-1"><Crowd votes={votes} /></div>}
      </div>
      <p className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-ink-2">
        {votes.length > 0 ? `${wouldStop(votes)} of ${votes.length} people in the audience test would stop for it` : `Scored by ${reaction.people} people in the audience test`}
        {simulated && <SimulatedBadge />}
      </p>
      {caveat && <p className="type-note mt-1.5 flex max-w-reading items-baseline gap-2"><ToneShape tone="warn" />{caveat}</p>}
    </div>
  );
}

export const SimulatedBadge = ({ long }: { long?: boolean }) => <DemoBadge title="These people are invented. Treat their answers as an estimate.">{long ? "Simulated audience" : "Simulated"}</DemoBadge>;
