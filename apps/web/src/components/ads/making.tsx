"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Row } from "@marketone/core/db";
import { Breadcrumb, cn, FrameWords, Lineup, ToneShape, TwinQuote, WorkingMark, type LineupFrame } from "@marketone/ui";
import { routes } from "@/lib/routes.ts";
import type { GalleryGroup, GalleryView } from "@/server/generation/loaders.ts";
import type { AdCard } from "@/server/generation/views.ts";
import { Crowd, SimulatedBadge, wouldStop } from "./crowd.tsx";
import type { Audience } from "./load.ts";
import { isDrawn, isPicked, phaseOf, slotsOf, totalsOf, type Phase, type Slot, type Totals } from "./slots.ts";
import { FORMAT_SHAPE, plural, stillOf } from "./words.ts";

/** How long an idea that was turned down stays in the row, pale, before it leaves. */
const FAREWELL = 3200;
const WAITING = ["4:5", "9:16", "1:1", "4:5", "1:1", "9:16", "4:5"] as const;

function headline(t: Totals): string {
  if (t.phase === "writing") return t.ideas ? `${plural(t.ideas, "idea")} so far` : "Writing ideas";
  if (t.phase === "testing") return `Testing ${plural(t.ideas, "idea")}`;
  if (t.ads && !t.drawn) return `Making ${plural(t.ads, "picture")}`;
  if (t.drawn < t.ads) return `${t.drawn} of ${plural(t.ads, "picture")} ready`;
  if (t.phase === "making") return "Putting the ads together";
  return t.films ? `Filming ${plural(t.films, "video")}` : "Picking the best ads";
}
const NEXT: Record<Phase, string> = {
  writing: "Next, a test audience reads every idea.", testing: "A test audience reads each one. The weak ones go, the rest become ads.",
  making: "Next, the finished ads are tested once more.", picking: "The audience is comparing the finished ads.",
};

/** True from the start of another round until its finished ads are compared. Until then the last round's comparison says nothing about this one. */
function isAddingTo(events: Row<"progress_events">[]): boolean {
  const start = events.findLastIndex((e) => e.step === "generate" && e.status === "running");
  return start >= 0 && !events.slice(start).some((e) => e.step.startsWith("test:2:"));
}

/** The ads coming to life: ideas in their frames, people judging them, and pictures taking the place of the words. */
export function Making({ view, events, audience }: { view: GalleryView; events: Row<"progress_events">[]; audience: Audience }) {
  const slots = useMemo(() => view.groups.map((g) => slotsOf(g, audience)), [view, audience]);
  // Before the first idea, the real photos of the product are looked up
  const photos = events.findLast((e) => e.step === "photos"), looking = photos && (photos.status === "running" || (photos.detail as { found?: number } | null)?.found === 0) ? photos.label : null;
  const totals = totalsOf(view.groups, slots), more = isAddingTo(events) && totals.phase === "picking" && totals.drawn === totals.ads && !totals.films, title = more ? "Looking for more ideas" : headline(totals), slow = useSlow(view, events), tall = view.groups.length === 1;
  return (
    <div className="flex flex-col">
      <Breadcrumb Link={Link} items={[{ label: "Campaigns", href: routes.campaigns }, { label: view.campaign.name, href: routes.plan(view.campaign.id) }, { label: "Ads" }]} />
      <h1 className="type-display tabular mt-5">{title}</h1>
      <p role="status" className="sr-only">{title}</p>
      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-lg text-ink-2">
        <p className="flex items-baseline gap-3"><WorkingMark className="shrink-0 text-[15px] text-accent-ink" />{more ? "The ads you have stay as they are." : (totals.phase === "writing" && looking) || NEXT[totals.phase]}</p>
        <p className="type-note w-full md:ml-auto md:w-auto">{slow ? "This is taking longer than usual. You can leave this page, Lucy tells you when it ends." : "You can leave this page. Lucy tells you when the ads are ready."}</p>
      </div>
      <div className="mt-10 flex flex-col gap-16 pb-10">
        {view.groups.map((g, i) => <GroupStage key={g.id} group={g} slots={slots[i]!} events={events} height={tall ? 380 : 300} mind={audience.minds[g.id] ?? []} />)}
      </div>
    </div>
  );
}

const QUIET = 4 * 60_000;
/** True when nothing has moved for a few minutes, so the page can say so instead of pretending. */
function useSlow(view: GalleryView, events: Row<"progress_events">[]): boolean {
  const moved = Math.max(0, Date.parse(events.at(-1)?.created_at ?? "") || 0, ...view.groups.flatMap((g) => g.inProgress.map((a) => Date.parse(a.updatedAt)))), [slow, setSlow] = useState(false);
  useEffect(() => {
    const look = () => setSlow(moved > 0 && Date.now() - moved > QUIET);
    look();
    const timer = setInterval(look, 15_000);
    return () => clearInterval(timer);
  }, [moved]);
  return slow;
}

/** Ideas that were just turned down stay for a moment, so people see what went and why. */
function useFarewell(slots: Slot[]): Slot[] {
  const before = useRef<Set<string> | null>(null), [leaving, setLeaving] = useState<Set<string>>(new Set());
  const gone = slots.filter((s) => s.dropped).map((s) => s.id).join();
  useEffect(() => {
    const now = new Set(gone ? gone.split(",") : []), seen = before.current;
    before.current = now;
    if (!seen) return;
    const fresh = [...now].filter((id) => !seen.has(id));
    if (!fresh.length) return;
    setLeaving((l) => new Set([...l, ...fresh]));
    const timer = setTimeout(() => setLeaving((l) => new Set([...l].filter((id) => !fresh.includes(id)))), FAREWELL);
    return () => clearTimeout(timer);
  }, [gone]);
  // The first render after a choice still shows them all; the effect then decides how long they stay
  return slots.filter((s) => !s.dropped || leaving.has(s.id) || (before.current !== null && !before.current.has(s.id)));
}

const STAGE: Record<NonNullable<AdCard["stage"]>, { share: number; word: string }> = { writing: { share: 0.18, word: "Writing" }, picture: { share: 0.45, word: "Picture" }, video: { share: 0.75, word: "Filming" }, testing: { share: 0.92, word: "Testing" } };

function frameOf(slot: Slot, o: { progress: number | null; tested: boolean; best: boolean }): LineupFrame {
  const { ad, reaction } = slot, aspect = FORMAT_SHAPE[slot.format], score = reaction ? reaction.score.toFixed(1) : undefined;
  const base = { id: slot.id, alt: slot.words, dim: slot.dropped };
  if (ad && isDrawn(ad)) {
    const films = ad.media.filter((m) => m.kind === "video"), film = films.find((m) => m.aspect === aspect) ?? films[0], still = stillOf(ad), stage = ad.stage ? STAGE[ad.stage] : null, filming = ad.format === "video" && !film;
    if (film) return { ...base, aspect: film.aspect, src: film.url, kind: "video", poster: film.posterUrl, caption: "Video ready" };
    if (still) return { ...base, aspect: still.aspect, element: <Arrive src={still.src} aspect={still.aspect} words={slot.words} />, line: stage ? { share: filming ? STAGE.video.share : stage.share } : undefined, caption: filming ? "Filming" : stage ? stage.word : "Ready" };
  }
  const stage = ad?.stage ? STAGE[ad.stage] : o.tested && !slot.dropped ? STAGE.writing : null, chosen = !slot.dropped && (ad !== null || o.tested);
  return {
    ...base, aspect, element: <FrameWords aspect={aspect} className={chosen || o.best ? "bg-accent text-on-accent" : undefined}>{slot.words}</FrameWords>,
    line: slot.dropped ? undefined : stage && o.tested ? { share: stage.share, color: "var(--on-accent)" } : o.progress !== null ? { share: o.progress } : undefined,
    caption: slot.dropped ? "Left out" : stage && o.tested ? stage.word : (score ?? (o.progress !== null ? "" : undefined)),
  };
}

/** The finished picture clears into view over its words. The words stay until the file is really here, and for good if it never comes. */
function Arrive({ src, aspect, words }: { src: string; aspect: LineupFrame["aspect"]; words: string }) {
  const [here, setHere] = useState(false);
  return (
    <span className="relative block size-full">
      <span className="absolute inset-0" aria-hidden><FrameWords aspect={aspect} className="bg-accent text-on-accent">{words}</FrameWords></span>
      <img ref={(img) => { if (img?.complete && img.naturalWidth) setHere(true); }} onLoad={() => setHere(true)} src={src} alt="" className={cn("absolute inset-0 size-full object-cover transition-[opacity,filter,scale] duration-420 ease-settle motion-reduce:transition-none", !here && "scale-105 opacity-0 blur-[16px]")} />
    </span>
  );
}

function GroupStage({ group, slots, events, height, mind }: { group: GalleryGroup; slots: Slot[]; events: Row<"progress_events">[]; height: number; mind: string[] }) {
  const shown = useFarewell(slots), phase = phaseOf(group), study = group.studies.findLast((s) => s.round === (phase === "picking" ? 2 : 1)), tested = isPicked(group);
  const ranked = [...slots].filter((s) => s.reaction).sort((a, b) => b.reaction!.score - a.reaction!.score), best = ranked.find((s) => !s.dropped) ?? ranked[0];
  const [chosen, choose] = useState<string | null>(null), focus = slots.find((s) => s.id === chosen && s.reaction) ?? best;
  const progress = !tested && study && study.status !== "complete" ? study.progress : null;
  const frames: LineupFrame[] = shown.map((s) => ({ ...frameOf(s, { progress, tested, best: !tested && ranked.indexOf(s) >= 0 && ranked.indexOf(s) < 3 }), ...(s.reaction ? { onSelect: () => choose(s.id), selected: focus?.id === s.id } : {}) }));
  for (let i = frames.length; i < (phase === "writing" ? 7 : 1); i++) frames.push({ id: `empty-${i}`, aspect: WAITING[i % WAITING.length]!, state: "waiting" });
  const last = events.findLast((e) => e.step.endsWith(`:${group.id}`)), out = slots.filter((s) => s.dropped && s.reaction).sort((a, b) => a.reaction!.score - b.reaction!.score);

  return (
    <section aria-label={group.name} className="min-w-0">
      <header className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-1">
        <h2 className="type-heading">{group.name}</h2>
        {phase === "writing" && last && last.status !== "running" && <p className="type-note text-ink-2">{last.label}</p>}
      </header>
      <Lineup frames={frames} height={height} minHeight={150} label={`Ads for ${group.name}`} className="mt-6 max-sm:-mr-4 [&_.lineup-frame]:transition-[width,height] [&_.lineup-frame]:duration-420 [&_.lineup-frame]:ease-settle motion-reduce:[&_.lineup-frame]:transition-none" />
      <div className="mt-7 grid min-h-[132px] gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        {focus?.reaction ? (
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <p className="tabular"><b className="font-[640]">{focus.reaction.votes.length ? `${wouldStop(focus.reaction.votes)} of ${focus.reaction.votes.length} would stop for this one` : `${focus.reaction.score.toFixed(1)} of 5 from ${focus.reaction.people} people`}</b></p>
              {focus.reaction.simulated && <SimulatedBadge long />}
            </div>
            {focus.reaction.votes.length > 0 && <Crowd votes={focus.reaction.votes} className="mt-3" />}
            {(focus.reaction.liked ?? focus.reaction.worry) && <TwinQuote key={focus.id} className="mt-5 animate-fade-in" person={`About “${focus.words}”`}>{(focus.reaction.liked ?? focus.reaction.worry)!.text}</TwinQuote>}
          </div>
        ) : study && phase === "testing" ? (
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2"><p className="font-[640] tabular">{Math.round(study.progress * 100)}% of the answers are in</p>{study.simulated && <SimulatedBadge long />}</div>
            <Crowd votes={null} size={study.panel?.matched} share={study.progress} className="mt-3" />
          </div>
        ) : phase === "writing" && mind.length > 0 ? (
          <div className="col-span-full min-w-0">
            <p className="text-ink-2">What is on their mind</p>
            <ul className="mt-2.5 grid gap-x-10 gap-y-3 sm:grid-cols-3">{mind.map((m) => <li key={m} className="type-subheading text-pretty">{m}</li>)}</ul>
          </div>
        ) : <span />}
        {!out.length && focus?.reaction?.worry && focus.reaction.worry.text !== focus.reaction.liked?.text && (
          <div className="min-w-0 animate-fade-in" key={focus.id}>
            <p className="font-[640]">Why others would scroll past</p>
            <TwinQuote className="mt-3" person={focus.reaction.worry.count > 1 ? `Said by ${focus.reaction.worry.count} people` : "One person"}>{focus.reaction.worry.text}</TwinQuote>
          </div>
        )}
        {out.length > 0 && (
          <div className="min-w-0">
            <p className="font-[640]">{plural(out.length, "idea")} left out</p>
            <ul className="mt-1">
              {out.slice(0, 3).map((s) => (
                <li key={s.id} className="flex items-baseline gap-3 border-t border-line py-2 first:border-t-0">
                  <ToneShape tone="neutral" className="size-2.5 translate-y-px" />
                  <p className="min-w-0 flex-1 truncate"><span className="text-ink-2 line-through decoration-ink-3">{s.words}</span></p>
                  {s.reaction!.worry && <p className={cn("type-note max-w-[46%] shrink-0 truncate text-ink-2")}>“{s.reaction!.worry.text}”</p>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
