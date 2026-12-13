"use client";
import type { Platform } from "@marketone/core";
import { DemoBadge, percent, SplitBars } from "@marketone/ui";
import type { LearningScreen } from "@/server/learning/loaders.ts";

/** How often the test audience was right, drawn against a coin flip. */
export function AudienceTest({ panel, simulated }: { panel: LearningScreen["panel"]; /** The results it is measured against come from sample ad accounts. */ simulated: boolean }) {
  if (panel.rate === null) {
    return (
      <section aria-labelledby="panel">
        <h2 id="panel" className="type-heading">Is the test audience right?</h2>
        <p className="mt-1.5 max-w-reading text-ink-2">{panel.detail}</p>
        <Scale rate={null} />
      </section>
    );
  }
  return (
    <section aria-labelledby="panel">
      <h2 id="panel" className="type-heading">{panel.verdict.replace(/^It /, "The test audience ")}</h2>
      <div className="mt-6 grid gap-x-16 gap-y-8 lg:grid-cols-2">
        <div>
          <p className="flex items-baseline gap-3"><span className="type-figure text-4xl">{percent(panel.rate)}</span><span className="text-ink-2">of the time the test audience preferred the ad that then did better{simulated ? <> in the simulated results <DemoBadge className="ml-1 align-middle" /></> : " for real"}</span></p>
          <Scale rate={panel.rate} />
          <p className="type-note mt-4 max-w-reading text-ink-2">{panel.matches} of {panel.comparisons} comparisons. The better its record, the more its choice counts in your next campaign.</p>
        </div>
        {panel.platforms.length > 1 && <SplitBars label="How often it was right on each platform" format={(v) => percent(v)} average={{ value: 0.5, label: "Guessing" }} rows={panel.platforms.map((p, n) => ({ key: p.platform, platform: p.platform as Platform, label: panel.weights.find((w) => w.platform === p.platform)?.platformName ?? p.platform, value: p.rate, note: `${p.matches} of ${p.comparisons}`, highlight: n === 0 }))} />}
      </div>
    </section>
  );
}

function Scale({ rate }: { rate: number | null }) {
  return (
    <div className="mt-5 max-w-[560px]" aria-hidden>
      <div className="relative h-5 overflow-hidden rounded-chip bg-sunken">
        {rate === null ? <div className="hatch absolute inset-0 text-line-strong" /> : <div className="brand-fill absolute inset-y-0 left-0" style={{ width: `${rate * 100}%` }} />}
        <span className="absolute inset-y-0 left-1/2 w-0.5 bg-ink" />
      </div>
      <div className="type-note mt-1.5 flex justify-between text-ink-2"><span>Never</span><span>Guessing</span><span>Always</span></div>
    </div>
  );
}
