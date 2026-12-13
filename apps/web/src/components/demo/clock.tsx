"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ChartLineUpIcon } from "@phosphor-icons/react/dist/ssr/ChartLineUp";
import { PauseIcon } from "@phosphor-icons/react/dist/ssr/Pause";
import { PlayIcon } from "@phosphor-icons/react/dist/ssr/Play";
import { addDays, Button, cn, Select, useDates, WorkingMark } from "@marketone/ui";
import { routes } from "@/lib/routes.ts";
import { pauseDemoClock, resumeDemoClock, setDemoClockSpeed, startDemoClock } from "@/server/demo/actions.ts";
import type { ClockView, DemoView } from "@/server/demo/load.ts";
import type { Demo } from "./use-demo.ts";
import { dayCount, duration, LONG_DAY, timeLeft } from "./words.ts";

const DAYS = [3, 7, 14, 21, 30, 45, 60], SECONDS = [30, 60, 90, 120, 180, 300, 600];
const choices = (list: number[], extra: number, say: (n: number) => string) => [...new Set([...list, extra])].filter((n) => n > 0).sort((a, b) => a - b).map((n) => ({ value: String(n), label: say(n) }));

/** Simulated today, the days ahead standing on one line, and the control that plays them. */
export function Clock({ view, today, lastDay, demo }: { view: DemoView; today: string; lastDay: string; demo: Demo }) {
  const { clock } = view, { state, busy, act } = demo;
  const [days, setDays] = useState(14);
  const [seconds, setSeconds] = useState(120);
  const [pace, setPace] = useState(clock.realSeconds);
  const [again, setAgain] = useState(false);
  const left = useCountdown(clock), dates = useDates();
  useEffect(() => setPace(clock.realSeconds), [clock.realSeconds]);
  useEffect(() => { if (state === "playing" || state === "starting") setAgain(false); }, [state]);

  const playing = state === "playing", starting = state === "starting", stopped = (state === "paused" || state === "failed") && clock.canResume && !again;
  const running = playing || starting || stopped;
  const total = starting ? demo.days || days : running || (state === "done" && !again) ? clock.days : days;
  const passed = starting || (!running && (state !== "done" || again)) ? 0 : state === "done" ? total : demo.day;
  const end = starting || again || state === "idle" ? addDays(today, total) : lastDay;
  const results = view.campaigns.length === 1 && view.campaigns[0] ? routes.campaignResults(view.campaigns[0].id) : routes.results;

  return (
    <section aria-label="Demo clock">
      <h1 className="type-display">{dates.day(today, LONG_DAY)}</h1>
      <p className="mt-3 max-w-reading text-lg text-ink-2">This is today in the demo. Play the days ahead and results come in as they pass.</p>

      <DayLine days={total} passed={passed} moving={playing} waiting={starting} from={addDays(end, -total)} to={end} />

      <div className="mt-7 flex flex-col gap-x-10 gap-y-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 lg:min-h-24">
          <div role="status" className="type-heading flex flex-wrap items-baseline gap-x-3 gap-y-1">
            {starting && <><span className="flex items-center gap-2.5"><WorkingMark className="text-accent-ink" />Starting the clock</span>{demo.days > 0 && <span className="type-body text-ink-2">{dayCount(demo.days)} to play</span>}</>}
            {playing && <><span className="tabular">Day {Math.max(1, demo.day)} of {clock.days}</span>{left !== null && <span aria-hidden className="type-body tabular text-ink-2">{timeLeft(left)}</span>}</>}
            {stopped && <><span className={state === "failed" ? "text-bad-ink" : undefined}>{state === "failed" ? "The clock stopped" : "Paused"} on day {Math.max(1, demo.day)} of {clock.days}</span><span className="type-body text-ink-2">{dayCount(clock.daysLeft)} left</span></>}
            {!running && state === "done" && !again && <span>{dayCount(clock.days)} played</span>}
            {!running && state === "failed" && <span className="text-bad-ink">The clock stopped</span>}
          </div>
          {playing ? (
            <p className="mt-1 flex flex-wrap items-center text-ink-2">
              <span>The whole run takes</span>
              <Select look="quiet" aria-label="Speed of the run" value={String(pace)} options={choices(SECONDS, pace, duration)} disabled={busy === "speed"} onChange={(v) => { setPace(Number(v)); void act("speed", () => setDemoClockSpeed({ realSeconds: Number(v) })).then((ok) => { if (!ok) setPace(clock.realSeconds); }); }} />
            </p>
          ) : !running ? (
            <p className={cn("flex flex-wrap items-center", state === "idle" || again ? "text-lg" : "mt-1 text-ink-2")}>
              <span>Play</span>
              <Select look="quiet" aria-label="Simulated days" value={String(days)} options={choices(DAYS, days, dayCount)} onChange={(v) => { setDays(Number(v)); setAgain(true); }} />
              <span>in</span>
              <Select look="quiet" aria-label="Real time it takes" value={String(seconds)} options={choices(SECONDS, seconds, duration)} onChange={(v) => setSeconds(Number(v))} />
            </p>
          ) : null}
          {demo.slow && <p role="alert" className="mt-1 max-w-reading text-warn-ink">This is taking longer than it should. Check that the background jobs are running, then press play again.</p>}
          {!demo.slow && !view.campaigns.length && !starting && <p className="mt-1 max-w-reading text-ink-2">No campaign has been launched yet, so days pass without results. <Link href={routes.campaigns} className="underline decoration-line-strong underline-offset-4 hover:text-ink">Open campaigns</Link></p>}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 max-sm:flex-col-reverse max-sm:[&>*]:w-full">
          <Button asChild size="lg"><Link href={results}><ChartLineUpIcon />Open results</Link></Button>
          {stopped && <Button size="lg" onClick={() => setAgain(true)}>New run</Button>}
          {playing
            ? <Button variant="primary" size="lg" icon={<PauseIcon weight="fill" />} loading={busy === "pause"} loadingLabel="Pausing" className="sm:min-w-52" onClick={() => void act("pause", () => pauseDemoClock({}))}>Pause</Button>
            : stopped
              ? <Button variant="primary" size="lg" icon={<PlayIcon weight="fill" />} className="sm:min-w-52" onClick={() => void act("resume", () => resumeDemoClock({}))}>Play the other {dayCount(clock.daysLeft)}</Button>
              : <Button variant="primary" size="lg" icon={<PlayIcon weight="fill" />} loading={starting && !demo.slow} loadingLabel="Starting the clock" className="sm:min-w-52" onClick={() => void act("start", () => startDemoClock({ days, realSeconds: seconds }))}>Play {dayCount(days)}</Button>}
        </div>
      </div>
    </section>
  );
}

/** Seconds until the last day. The server says how many are left each time a day passes, and this counts between. */
function useCountdown(clock: ClockView): number | null {
  const { secondsLeft, state, day } = clock;
  const [left, setLeft] = useState(secondsLeft);
  useEffect(() => {
    setLeft(secondsLeft);
    if (secondsLeft === null || state !== "playing") return;
    const end = Date.now() + secondsLeft * 1000;
    const t = setInterval(() => setLeft(Math.max(0, (end - Date.now()) / 1000)), 1000);
    return () => clearInterval(t);
  }, [secondsLeft, state, day]);
  return left;
}

/** One frame for each day, on the shared baseline. A day fills in when it has passed. */
function DayLine({ days, passed, moving, waiting, from, to }: { days: number; passed: number; moving: boolean; waiting: boolean; from: string; to: string }) {
  const dates = useDates();
  return (
    <div className="mt-7 md:mt-9" role="img" aria-label={`${passed} of ${dayCount(days)} played, ${dates.day(from)} to ${dates.day(to)}`}>
      <div className={cn("flex h-20 items-end border-b-2 border-ink md:h-28", days > 30 ? "gap-0.5 sm:gap-1" : "gap-1 sm:gap-1.5")}>
        {Array.from({ length: days }, (_, i) => {
          const done = i < passed, current = moving && i === passed - 1;
          return (
            <span
              key={i} style={waiting ? { animationDelay: `${(i % 12) * 90}ms` } : undefined}
              className={cn("min-w-0 flex-1 rounded-t-chip transition-[height,background-color] duration-420 ease-settle", done ? "brand-fill" : "bg-ink/10", current ? "h-full" : done ? "h-[78%]" : "h-[56%]", waiting && "animate-breathe")}
            />
          );
        })}
      </div>
      <div className="type-note mt-2 flex justify-between text-ink-2"><span>{dates.day(from)}</span><span>{dates.day(to)}</span></div>
    </div>
  );
}
