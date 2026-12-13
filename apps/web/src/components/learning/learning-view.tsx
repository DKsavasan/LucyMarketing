"use client";
import Link from "next/link";
import { useState } from "react";
import { Button, EmptyState, PageHeader } from "@marketone/ui";
import { routes } from "@/lib/routes.ts";
import type { LearningScreen } from "@/server/learning/loaders.ts";
import { AudienceTest } from "./audience-test.tsx";
import { LeadLesson, LessonRow } from "./lesson.tsx";
import { Changed, draftOf, NextCampaign } from "./next-campaign.tsx";
import { Summaries } from "./summaries.tsx";
import { Untried } from "./untried.tsx";
import { useLessons } from "./use-lessons.ts";
import { count } from "./words.ts";

const SHOWN = 5;

export function LearningView({ view, brandName }: { view: LearningScreen; brandName: string }) {
  const { all, isOn, set } = useLessons(view), [more, setMore] = useState(false);
  const toTest = [...new Map(view.reviews.flatMap((r) => r.toTest).map((t) => [t.idea.toLowerCase(), t])).values()], [lead, ...rest] = all, shown = more ? rest : rest.slice(0, SHOWN);
  const props = (l: (typeof all)[number]) => ({ lesson: l, on: isOn(l), canEdit: view.canEdit, onChange: (on: boolean) => void set(l, on) });

  if (!lead) {
    return (
      <div className="flex flex-col gap-16">
        <h1 className="sr-only">Learning</h1>
        <EmptyState title={view.ranAds ? `Nothing certain about ${brandName} yet` : `Lucy is ready to get to know ${brandName}`} action={<Button asChild variant="primary" size="lg"><Link href={view.judgedAds ? routes.results : routes.newCampaign}>{view.judgedAds ? "Open results" : view.ranAds ? "Plan another campaign" : "Plan your first campaign"}</Link></Button>}>
          {view.judgedAds ? `${count(view.judgedAds, "ad")} ran long enough to judge, but no difference between them is big enough to trust. Lessons show up here when one is.`
            : view.ranAds ? `${count(view.ranAds, "ad")} ${view.ranAds === 1 ? "has" : "have"} run, but none spent enough to tell a good ad from a lucky one. Fewer ads at once, a longer run or an easier goal, such as visits, gets there sooner.`
            : "When your first ads have run for a few days, this page says what works for you, shows the ads that prove it, and what the next campaign will do differently."}
        </EmptyState>
        <Untried groups={view.tried} toTest={toTest} />
        <Summaries digests={view.digests} canEdit={view.canEdit} weekly={view.weeklyDigest} hasAds={view.judgedAds > 0} />
      </div>
    );
  }
  const examples = all.every((l) => l.campaign?.isExample);
  return (
    <div className="flex flex-col gap-16 md:gap-20">
      <div>
        <PageHeader title={examples ? "What the example campaigns show" : `What works for ${brandName}`} description={examples ? `These lessons come from made-up campaigns, not from ads ${brandName} ran. Your own results come first as soon as you have some.` : `Learned from ${count(view.judgedAds, "ad")} that ran long enough to judge. Switch off anything you disagree with.`} />
        <div className="mt-10 grid gap-x-14 gap-y-12 xl:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0">
            <LeadLesson {...props(lead)} />
            {rest.length > 0 && <ul className="mt-10 border-b border-line">{shown.map((l) => <LessonRow key={l.id} {...props(l)} />)}</ul>}
            {rest.length > SHOWN && <Button variant="ghost" className="mt-3" onClick={() => setMore(!more)}>{more ? "Show fewer" : `Show ${count(rest.length - SHOWN, "more lesson")}`}</Button>}
          </div>
          <div><NextCampaign lessons={all} isOn={isOn} toTest={toTest[0]?.idea ?? null} draft={draftOf(view)} /></div>
        </div>
      </div>
      {view.planChanges[0] && <Changed change={view.planChanges[0]} />}
      <Untried groups={view.tried} toTest={toTest} />
      <AudienceTest panel={view.panel} simulated={view.source === "demo"} />
      <Summaries digests={view.digests} canEdit={view.canEdit} weekly={view.weeklyDigest} hasAds={view.judgedAds > 0} />
      {view.voice.length > 0 && (
        <section aria-labelledby="voice">
          <h2 id="voice" className="type-heading">How you like it written</h2>
          <ul className="mt-4">{view.voice.map((v) => <li key={v.rule} className="border-t border-line py-3"><p>{v.rule}</p><p className="type-note text-ink-2">{v.learnedFrom}</p></li>)}</ul>
        </section>
      )}
    </div>
  );
}
