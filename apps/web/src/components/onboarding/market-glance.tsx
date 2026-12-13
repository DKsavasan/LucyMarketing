"use client";
import Link from "next/link";
import { useState } from "react";
import { Button, cn, ProgressLine, Segmented, Skeleton } from "@marketone/ui";
import { routes } from "@/lib/routes.ts";
import type { BuyersView, MarketView } from "@/server/brand/view.ts";
import { Found, hasRun, nowDoing, shareDone } from "../brand/activity.tsx";
import { Source } from "../brand/facts.tsx";
import { useBrandLive } from "../brand/hooks.ts";
import { AddCompetitor } from "../brand/market-page.tsx";
import { count, list } from "../brand/words.ts";
import { Body, Foot } from "./foot.tsx";
import { stepHref } from "./steps.ts";

/** What the search found, reduced to the one opening worth using and the people worth aiming at. The rest waits on the Brand page. */
export function MarketGlance({ brandId, name, market, buyers }: { brandId: string; name: string; market: MarketView; buyers: BuyersView }) {
  const [side, setSide] = useState<"market" | "buyers">("market");
  const [adding, setAdding] = useState(false);
  const working = market.status === "working" || (market.status === "waiting" && !hasRun(market.progress, "market")) || market.competitors.some((c) => c.status === "queued" || c.status === "reading");
  useBrandLive(brandId, working);
  const opening = market.gaps[0];
  const rivals = market.competitors.filter((c) => c.status !== "failed");
  return (
    <>
      <Body className="pb-14 pt-8 md:pt-[6vh]">
        <Segmented aria-label="Show" size="md" value={side} onChange={setSide} className="self-start" options={[{ value: "market", label: "Your market" }, { value: "buyers", label: "Your buyers" }]} />
        {side === "market" ? (
          <div className="mt-8 animate-fade-in">
            {opening ? (
              <>
                <h1 className="type-display max-w-[18ch]">{opening.title}</h1>
                <p className="mt-5 max-w-[60ch] text-xl leading-[1.4]">{opening.angle}</p>
                <p className="mt-2.5 max-w-[68ch] text-ink-2">{opening.evidence}</p>
              </>
            ) : (
              <>
                <h1 className="type-display max-w-[18ch]">{working ? "Reading your market" : rivals.length ? `No clear opening for ${name} yet` : "Who do your buyers compare you with?"}</h1>
                {working ? <div className="mt-6 max-w-[460px]"><ProgressLine value={shareDone(market.progress, "market")} label="Reading your market" note={nowDoing(market.progress)} /><Found lines={market.progress} working={false} className="mt-6" /></div> : <div className="mt-5"><p className="max-w-[58ch] text-lg text-ink-2">We searched and could not tell for certain. Name one other person or business they might pick. We read their website and look for what they leave out.</p><Button size="lg" className="mt-6" onClick={() => setAdding(true)}>Add a competitor</Button></div>}
              </>
            )}
            {rivals.length > 0 && (
              <section className="mt-12" aria-label="Compared with">
                <h2 className="type-subheading">Compared with {list(rivals.map((c) => c.name), 5)}</h2>
                <ul className="mt-3 grid gap-x-10 border-t border-line md:grid-cols-2">
                  {rivals.slice(0, 4).map((c) => (
                    <li key={c.id} className="flex items-baseline justify-between gap-5 border-b border-line py-3">
                      <span className="min-w-0"><span className="block font-[580]">{c.name}</span>{c.card ? <span className="type-note block text-ink-2">{c.card.promise || c.card.offer}</span> : <Skeleton lines={1} className="mt-1.5 w-40" />}</span>
                      <span className="type-dense shrink-0 text-right text-ink-2">{c.card?.pricePoints[0] ?? ""}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        ) : (
          <div className="mt-8 animate-fade-in">
            <h1 className="type-display max-w-[18ch]">{buyers.personas.length ? `${count(buyers.personas.length, "group")} of people to talk to` : working ? "Listening to your buyers" : "Nobody has said much yet"}</h1>
            {buyers.personas.length === 0 && <div className="mt-6 max-w-[460px]">{working ? <ProgressLine value={shareDone(market.progress, "market")} label="Listening to your buyers" note={nowDoing(market.progress)} /> : <p className="text-ink-2">We could not find enough about your buyers yet. You can describe them on the Brand page.</p>}</div>}
            <ol className="mt-10 flex flex-col">
              {buyers.personas.slice(0, 4).map((p) => {
                const quote = p.phrases[0] ?? null;
                return (
                  <li key={p.id} className="grid gap-x-12 gap-y-2 border-t border-line py-5 md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
                    <div><h2 className="type-heading">{p.name}</h2><p className="mt-1 text-ink-2">{p.description}</p></div>
                    <div className={cn("text-lg", !quote && "text-ink-2")}>{quote ? <><p className="font-[520]">“{quote.text}”</p><Source url={quote.sourceUrl} host={quote.sourceHost} /></> : p.brief.jobToBeDone}</div>
                  </li>
                );
              })}
            </ol>
          </div>
        )}
      </Body>
      <AddCompetitor open={adding} onClose={() => setAdding(false)} />
      <Foot secondary={<Button asChild size="lg"><Link href={stepHref("questions")}>Back</Link></Button>} action={<Button asChild variant="primary" size="lg"><Link href={stepHref("accounts")}>Connect your ad accounts</Link></Button>}>
        <p className="text-ink-2">{working ? "You can carry on. This finishes by itself." : <>You can change all of this later under <Link href={routes.market} className="underline decoration-line-strong underline-offset-4 hover:text-ink">Brand</Link>.</>}</p>
      </Foot>
    </>
  );
}
