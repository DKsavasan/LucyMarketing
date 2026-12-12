"use client";
import { useState } from "react";
import { Button, Segmented, Sheet, StatusMark, toast } from "@marketone/ui";
import type { PlatformView, StepView } from "@/server/publish/types.ts";

const FORMAT: Record<string, string> = { image: "Image", carousel: "Carousel", video: "Video", text: "Text post" };
const STATE: Record<StepView["status"], string> = { pending: "Not sent yet", running: "Sending", done: "Accepted", failed: "Refused", skipped: "Already there" };

/** What is behind one lane: every ad with our word above the platform's own, and the calls that were made. */
export function PlatformDetails({ platform, tab, showRequests, onTab, onClose }: { platform: PlatformView | null; tab: "ads" | "requests"; showRequests: boolean; onTab: (tab: "ads" | "requests") => void; onClose: () => void }) {
  return (
    <Sheet open={platform !== null} onOpenChange={(open) => { if (!open) onClose(); }} size="lg" title={platform?.name ?? ""} description={platform?.accountName ?? undefined}>
      {platform && (
        <div className="flex flex-col gap-5">
          {showRequests && <Segmented aria-label="What to show" size="sm" options={[{ value: "ads", label: "Ads" }, { value: "requests", label: "API requests" }]} value={tab} onChange={(v) => onTab(v as "ads" | "requests")} />}
          {tab === "requests" && showRequests ? (
            <ul className="divide-y divide-line border-y border-line">{platform.steps.filter((s) => s.request || s.response).map((s) => <Call key={s.id} step={s} />)}</ul>
          ) : platform.ads.length ? (
            <ul className="divide-y divide-line border-y border-line">
              {platform.ads.map((a) => (
                <li key={a.adId} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1 py-3">
                  <div className="min-w-0 flex-1 basis-48"><p className="type-subheading">{a.name}</p><p className="type-note text-ink-2">{FORMAT[a.format] ?? a.format}</p>{a.reason && <p className="type-note mt-1 text-bad-ink">{a.reason}</p>}</div>
                  <div className="min-w-0"><StatusMark status={a.plainStatus} size="sm" />{a.platformWord && <p className="type-note text-ink-2 [overflow-wrap:anywhere]">{a.platformWord}</p>}</div>
                </li>
              ))}
            </ul>
          ) : <p className="text-ink-2">No ads have been created here yet.</p>}
        </div>
      )}
    </Sheet>
  );
}

const pretty = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v, null, 2));
function Call({ step }: { step: StepView }) {
  const [open, setOpen] = useState(false);
  const copy = () => { if (step.request) void navigator.clipboard.writeText(`${step.request.method} ${step.request.url}\n\n${pretty(step.request.body)}`).then(() => toast.good("Request copied"), () => toast.bad("The request could not be copied")); };
  return (
    <li className="py-1">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-baseline justify-between gap-4 rounded-chip py-2 text-left hover:text-accent-ink">
        <span className="min-w-0"><span className="block font-[560]">{step.label}</span>{step.request && <span className="type-note block truncate text-ink-2">{step.request.method} {step.request.url}</span>}</span>
        <span className="type-note shrink-0 text-ink-2">{STATE[step.status]}</span>
      </button>
      {open && (
        <div className="flex flex-col gap-3 pb-4">
          {step.error && <p className="text-bad-ink">{step.error}</p>}
          {step.request && <Code title="Sent" text={pretty(step.request.body)} action={<Button size="sm" variant="ghost" onClick={copy}>Copy</Button>} />}
          {step.response != null && <Code title="Came back" text={pretty(step.response)} />}
        </div>
      )}
    </li>
  );
}
const Code = ({ title, text, action }: { title: string; text: string; action?: React.ReactNode }) => (
  <div>
    <div className="flex min-h-8 items-center justify-between"><p className="type-note font-[580]">{title}</p>{action}</div>
    <pre tabIndex={0} className="max-h-72 overflow-auto rounded-control bg-sunken p-3 text-xs leading-relaxed"><code>{text}</code></pre>
  </div>
);
