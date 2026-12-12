import { cn, ToneShape, WorkingMark } from "@marketone/ui";
import type { ProgressLine } from "@/server/brand/view.ts";

const SHOWN_LATE = new Set(["scan", "market"]);
const started = (lines: ProgressLine[], prefix: string) => lines.filter((l) => l.step === prefix || l.step.startsWith(`${prefix}-`));
const finished = (l: ProgressLine) => l.status !== "running";

/** Share of the parts of a job that are finished. Parts that have not started count as open, so it never jumps back. */
export function shareDone(lines: ProgressLine[], job: "scan" | "market"): number {
  const whole = lines.find((l) => l.step === job);
  if (whole && finished(whole)) return 1;
  const parts = job === "scan" ? ["home", "look", "logo", "pages", "card", "positioning", "offers", "facts", "photos"] : ["find-competitors", "competitor", "voices", "market-map", "personas"];
  const done = parts.filter((p) => { const mine = started(lines, p); return mine.length > 0 && mine.every(finished); }).length;
  return Math.max(0.04, Math.min(0.96, done / parts.length));
}
export const nowDoing = (lines: ProgressLine[]): string | null => lines.filter((l) => l.status === "running" && !SHOWN_LATE.has(l.step)).at(-1)?.label ?? lines.find((l) => l.status === "running")?.label ?? null;

/** What has been found so far, newest last, in the words the job reported. */
export function Found({ lines, working, className }: { lines: ProgressLine[]; working: boolean; className?: string }) {
  const done = lines.filter((l) => finished(l) && !SHOWN_LATE.has(l.step)).sort((a, b) => a.at.localeCompare(b.at));
  const busy = working ? lines.filter((l) => l.status === "running" && !SHOWN_LATE.has(l.step)) : [];
  return (
    <ul aria-live="polite" aria-label="Progress" className={cn("flex flex-col gap-1.5", className)}>
      {done.map((l) => <li key={l.step} className="flex items-baseline gap-2.5 text-ink-2 animate-fade-in"><ToneShape tone={l.status === "failed" ? "warn" : "good"} className="size-2.5 translate-y-[0.5px]" /><span className="min-w-0">{l.label}</span></li>)}
      {busy.map((l) => <li key={l.step} className="flex items-baseline gap-2.5"><WorkingMark className="w-2.5 translate-y-[1px] text-[10px] text-accent-ink" /><span className="min-w-0 font-[540]">{l.label}</span></li>)}
    </ul>
  );
}

/** The job has run at least once and stopped, whatever it found. */
export const hasRun = (lines: ProgressLine[], job: "scan" | "market"): boolean => { const whole = lines.find((l) => l.step === job); return whole !== undefined && finished(whole); };
