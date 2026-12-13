"use client";
import { useEffect, useState, type ReactNode } from "react";
import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/ssr/ArrowCounterClockwise";
import type { Platform } from "@marketone/core";
import { Button, Checkbox, Dialog, PlatformMark, Segmented, Select, Switch, type Option } from "@marketone/ui";
import { addHistory, resetDemo, setAccountProfile, setRejectPlatform, setReplayMode, setShowApiRequests } from "@/server/demo/actions.ts";
import type { DemoView } from "@/server/demo/load.ts";
import { Seed } from "./seed.tsx";
import type { Demo } from "./use-demo.ts";
import { count, dayCount } from "./words.ts";

/** What the sample accounts are like. Every choice is saved as soon as it is made. */
export function Scene({ view, demo }: { view: DemoView; demo: Demo }) {
  const { act, busy } = demo, { profile, history } = view, { writing, media, studies } = view.replay.recorded, recorded = writing + media + studies;
  const [age, setAge] = useShown(view, profile.age), [reject, setReject] = useShown(view, view.rejectPlatform), [requests, setRequests] = useShown(view, view.showApiRequests), [replay, setReplay] = useShown(view, view.replay.on);
  const platforms: Option<Platform | "none">[] = [
    { value: "none", label: "None" },
    ...view.platforms.map((p) => ({ value: p.key, label: p.name, icon: <PlatformMark platform={p.key} size={18} decorative />, description: p.connected ? undefined : "Not connected yet" })),
  ];
  const past = {
    none: view.brand?.ready ? (history.canAdd ? "Campaigns that ran before Lucy, so Results and Learning start with something to show." : "Connect a sample account first.") : "Set up your brand first. Past campaigns are made from your own products.",
    adding: history.label ?? "Adding past campaigns",
    added: `${count(history.campaigns, "past campaign")} in this account.`,
    failed: history.label ?? "Past campaigns could not be added. Try again.",
    new_account: "A new account has no past. Choose the established account to add some.",
  }[history.state];

  return (
    <section aria-labelledby="scene">
      <h2 id="scene" className="type-heading pb-4">Set up the demo</h2>
      <Line title="Sample account" hint="Counts for campaigns you launch from now on.">
        <Segmented aria-label="Sample account" value={age} options={[{ value: "new", label: "New" }, { value: "established", label: "Established" }]} onChange={(v) => { setAge(v); void act("profile", () => setAccountProfile({ ...profile, age: v })).then((ok) => { if (!ok) setAge(profile.age); }); }} />
      </Line>
      <Line title="Seed" hint="The same seed plays the same results again. Counts for campaigns you launch from now on.">
        <Seed seed={view.seed} demo={demo} />
      </Line>
      <Line title="Past campaigns" hint={past} tone={history.state === "failed" ? "bad" : undefined}>
        {history.state !== "added" && history.state !== "new_account" && <Button disabled={!history.canAdd && history.state !== "adding"} loading={history.state === "adding" || busy === "history"} loadingLabel="Adding past campaigns" onClick={() => void act("history", () => addHistory({}))}>{history.state === "failed" ? "Try again" : "Add past campaigns"}</Button>}
      </Line>
      <Line title="Reject an ad" hint="One ad on this platform comes back rejected in its next review.">
        <Select aria-label="Platform that rejects an ad" className="w-44" options={platforms} value={reject ?? "none"} onChange={(v) => { const platform = v === "none" ? null : v; setReject(platform); void act("reject", () => setRejectPlatform({ platform })).then((ok) => { if (!ok) setReject(view.rejectPlatform); }); }} />
      </Line>
      <Line title="Show API requests" hint="Shows what is sent to each platform while ads are published.">
        <Switch aria-label="Show API requests" checked={requests} onChange={(show) => { setRequests(show); void act("requests", () => setShowApiRequests({ show })).then((ok) => { if (!ok) setRequests(view.showApiRequests); }); }} />
      </Line>
      <Line title="Replay" hint={recorded ? `Plays back the writing, pictures and audience tests that were made here before. ${recorded} ${recorded === 1 ? "answer is" : "answers are"} kept so far.` : "Plays back the writing, pictures and audience tests that were made here before. Nothing is kept yet."}>
        <Switch aria-label="Replay" checked={replay} onChange={(on) => { setReplay(on); void act("replay", () => setReplayMode({ on })).then((ok) => { if (!ok) setReplay(view.replay.on); }); }} />
      </Line>
      <Line title="Start over" hint="Clears campaigns and results. Your account and website scan stay.">
        <Reset view={view} demo={demo} />
      </Line>
    </section>
  );
}

/** Shows a choice at once and goes back to the saved one whenever the page is read again. */
function useShown<T>(view: DemoView, saved: T) {
  const [shown, setShown] = useState(saved);
  useEffect(() => setShown(saved), [view, saved]);
  return [shown, setShown] as const;
}

function Line({ title, hint, tone, children }: { title: string; hint: string; tone?: "bad"; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-x-8 gap-y-3 border-t border-line py-4 sm:min-h-[76px] sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="font-[580]">{title}</p>
        <p className={`type-note text-pretty ${tone === "bad" ? "text-bad-ink" : "text-ink-2"}`}>{hint}</p>
      </div>
      <div className="flex shrink-0">{children}</div>
    </div>
  );
}

function Reset({ view, demo }: { view: DemoView; demo: Demo }) {
  const [open, setOpen] = useState(false);
  const [disconnect, setDisconnect] = useState(false);
  const { campaigns, ads, lessons, daysOfResults } = view.contents;
  const gone = [campaigns && count(campaigns, "campaign"), ads && count(ads, "ad"), daysOfResults && `${dayCount(daysOfResults)} of results`, lessons && count(lessons, "lesson")].filter((x): x is string => Boolean(x));
  const list = gone.length > 1 ? `${gone.slice(0, -1).join(", ")} and ${gone.at(-1)}` : gone[0];
  const reset = async () => { if (await demo.act("reset", () => resetDemo({ keepScan: true, keepConnections: !disconnect }), "The demo is back at the start")) setOpen(false); };
  return (
    <>
      <Button variant="danger" icon={<ArrowCounterClockwiseIcon />} onClick={() => { setDisconnect(false); setOpen(true); }}>Reset the demo</Button>
      <Dialog
        open={open} onOpenChange={setOpen} title="Reset the demo?" size="sm"
        description={list ? `This removes ${list}, and the date goes back to the real one. It cannot be undone.` : "There are no campaigns to remove. The date goes back to the real one."}
        footer={<><Button onClick={() => setOpen(false)}>Cancel</Button><Button variant="danger" loading={demo.busy === "reset"} loadingLabel="Resetting" onClick={() => void reset()}>Reset the demo</Button></>}
      >
        <div className="flex flex-col gap-4 py-1">
          <p className="text-ink-2">Your account, your website scan and these settings stay as they are.</p>
          <Checkbox checked={disconnect} onChange={(on) => setDisconnect(on === true)} label="Disconnect the sample ad accounts too" hint="Choose this to show connecting an account again." />
        </div>
      </Dialog>
    </>
  );
}
