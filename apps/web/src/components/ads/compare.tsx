"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import type { Platform } from "@marketone/core";
import { Button, FrameWords, PlatformFrame, toast, WorkingMark } from "@marketone/ui";
import { generateGenericBaseline } from "@/server/generation/actions.ts";
import type { AdDetail } from "@/server/generation/loaders.ts";
import type { AdBrand, Plain } from "./load.ts";
import { AdPreview } from "./preview.tsx";
import { OFFLINE, plural } from "./words.ts";

/** This ad next to what a general chatbot writes when it gets the same request and nothing else. */
export function SideBySide({ detail, plain, platform, brand }: { detail: AdDetail; plain: Plain; platform: Platform; brand: AdBrand }) {
  const router = useRouter(), [busy, setBusy] = useState(false), { recipe, judge, ad, campaign } = detail, running = plain.status === "running" || (busy && plain.status !== "ready");
  useEffect(() => { if (!running) return; const t = setInterval(() => router.refresh(), 3000); return () => clearInterval(t); }, [running, router]);
  useEffect(() => { if (plain.status === "ready" || plain.status === "failed") setBusy(false); }, [plain.status]);
  const make = async () => {
    setBusy(true);
    const result = await generateGenericBaseline({ campaignId: campaign.id }).catch(() => null);
    if (!result?.ok) { setBusy(false); toast.bad(result ? result.error.message : OFFLINE); } else router.refresh();
  };
  if (plain.status !== "ready" && !running) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
        <div className="max-w-reading"><h2 className="type-heading">Next to a general chatbot</h2><p className="mt-1 text-ink-2">{plain.status === "failed" ? (plain.error ?? "That version could not be made.") : "See what the same request gives without your facts, your buyers or a test."}</p></div>
        {detail.canEdit && <Button loading={busy} onClick={() => void make()}>{plain.status === "failed" ? "Try again" : "Make that version"}</Button>}
      </div>
    );
  }
  const round = judge[0];
  return (
    <div>
      <h2 className="type-title">The same request, two answers</h2>
      {plain.request && <p className="mt-2 max-w-reading text-lg text-ink-2">“{plain.request}”</p>}
      <div className="mt-8 grid grid-cols-1 gap-x-16 gap-y-12 sm:grid-cols-2 lg:grid-cols-[320px_320px] lg:gap-x-24">
        <Side title="Yours" rows={[["Your own facts", plural(recipe.facts.length, "fact")], ["Your buyers' own words", recipe.phrases.length ? plural(recipe.phrases.length, "line") : "None"], ["Tested before it runs", round ? `${round.score.toFixed(1)} of 5` : "Not yet"]]}>
          <AdPreview ad={ad} platform={platform} brand={brand} frame="post" width="100%" />
        </Side>
        <Side title="A general chatbot" quiet rows={[["Your own facts", "None"], ["Your buyers' own words", "None"], ["Tested before it runs", "No"]]}>
          {running ? <div className="flex aspect-[4/5] items-center justify-center gap-3 rounded-panel bg-sunken text-ink-2"><WorkingMark className="text-accent-ink" />Writing it now</div> : (
            <PlatformFrame platform={platform} frame="post" width="100%" brandName={brand.name} avatarUrl={brand.avatarUrl} brandColor={brand.color ?? undefined} headline={plain.headline ?? undefined} body={plain.body ?? undefined} button={plain.button ?? undefined} displayUrl={brand.host ?? undefined} aspect="1:1" media={plain.imageUrl ? { src: plain.imageUrl, alt: plain.headline ?? "" } : null}>
              {!plain.imageUrl ? <FrameWords aspect="1:1">{plain.headline ?? ""}</FrameWords> : undefined}
            </PlatformFrame>
          )}
        </Side>
      </div>
      {detail.canEdit && plain.status === "ready" && <Button variant="ghost" size="sm" className="-ml-3 mt-6" loading={busy} onClick={() => void make()}>Ask the chatbot again</Button>}
    </div>
  );
}

function Side({ title, rows, quiet, children }: { title: string; rows: [string, string][]; quiet?: boolean; children: ReactNode }) {
  return (
    <section aria-label={title} className="row-span-3 grid max-w-[320px] grid-rows-subgrid gap-0">
      <h3 className="type-subheading mb-3">{title}</h3>
      <div className="self-end pb-2.5">{children}</div>
      <dl className="border-t-2 border-ink pt-1">
        {rows.map(([name, value]) => <div key={name} className="flex items-baseline justify-between gap-4 border-b border-line py-2 last:border-b-0"><dt className="text-ink-2">{name}</dt><dd className={quiet ? "m-0 shrink-0 text-ink-2" : "m-0 shrink-0 font-[640] tabular"}>{value}</dd></div>)}
      </dl>
    </section>
  );
}
