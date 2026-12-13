"use client";
import { Badge, cn, PlatformMark, Switch, useDates } from "@marketone/ui";
import type { Platform } from "@marketone/core";
import type { LessonCard } from "@/server/learning/loaders.ts";
import { ProofLine } from "./proof.tsx";
import { claim, count } from "./words.ts";

interface Props { lesson: LessonCard; on: boolean; canEdit: boolean; onChange: (on: boolean) => void }
const Use = ({ lesson, on, canEdit, onChange }: Props) => <Switch checked={on} disabled={!canEdit} onChange={onChange} aria-label={`Use this lesson: ${lesson.text}`} />;

function Standing({ lesson }: { lesson: LessonCard }) {
  return <>{lesson.campaign?.isExample && <Badge>Example</Badge>}{lesson.mayChange ? <Badge tone="learning" shape>Still settling</Badge> : lesson.confidence === "early" ? <Badge tone="learning" shape>Early sign</Badge> : null}</>;
}

/** The lesson worth reading first, with its proof at full size. */
export function LeadLesson(p: Props) {
  const { lesson: l, on } = p;
  return (
    <article aria-label={l.text}>
      <div className="flex items-start justify-between gap-6">
        <h2 className={cn("type-title max-w-[26ch] text-pretty transition-colors duration-140", !on && "text-ink-3")}>{claim(l.text)}</h2>
        <div className="pt-2"><Use {...p} /></div>
      </div>
      <div className="mt-8"><ProofLine lesson={l} size="lead" off={!on} /></div>
      {l.evidence && <p className="mt-4 max-w-reading text-ink-2">{l.evidence}</p>}
      <p className="type-note mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-ink-2"><Standing lesson={l} />{l.campaign?.name && <span>{l.campaign.isExample ? `Learned from ${l.campaign.name}, an example campaign and not your own ads` : `Learned from ${l.campaign.name}`}</span>}</p>
    </article>
  );
}

/** Every other lesson: the sentence, its proof in small, and the switch. */
export function LessonRow(p: Props) {
  const { lesson: l, on } = p, ads = new Set(l.proof.map((x) => x.adId)).size, dates = useDates();
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-4 border-t border-line py-6 md:grid-cols-[minmax(0,1fr)_minmax(0,auto)_auto] md:items-end md:gap-x-10">
      <div className="min-w-0 self-center">
        <h3 className={cn("type-subheading max-w-[46ch] text-pretty transition-colors duration-140", !on && "text-ink-3")}>{claim(l.text)}</h3>
        <p className="type-note mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-ink-2">
          {!l.stopped && <Standing lesson={l} />}
          {l.stopped ? <span>Stopped {dates.day(l.stopped.at.slice(0, 10))}{l.stopped.reason && `. ${l.stopped.reason}`}</span> : <span>{count(ads, "ad")}{l.campaign?.name && ` in ${l.campaign.name}`}{l.campaign?.isExample && ", an example campaign"}</span>}
          {l.platformName && !l.about.startsWith("Platform") && l.proof[0] && <span className="flex items-center gap-1.5">{l.proof.every((x) => x.platform === l.proof[0]!.platform) && <PlatformMark platform={l.proof[0].platform as Platform} size={14} decorative />}Only on {l.platformName}</span>}
        </p>
      </div>
      <div className="max-md:order-3 max-md:col-span-2"><ProofLine lesson={l} size="row" off={!on} /></div>
      <div className="self-start md:self-center"><Use {...p} /></div>
    </li>
  );
}
