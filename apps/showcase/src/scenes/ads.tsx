import { useEffect, useRef, useState, type ReactNode } from "react";
import { CaretDownIcon, CaretLeftIcon } from "@phosphor-icons/react";
import type { Platform } from "@marketone/core";
import { Button, cn, DemoBadge, EditableText, PLATFORM_NAMES, PlatformMark, RecipeTrail, Segmented, StickyActionBar, Textarea, ToneShape, TwinQuote, WorkingMark } from "@marketone/ui";
import { adById, ads, change, concepts, facts, phrases, PLATFORMS, quotes, vasa } from "../data/show.ts";
import { AdPost, pictureOf } from "../parts/ad-art.tsx";
import { AppFrame } from "../shell.tsx";
import { useAutoClick, useBeats, useElapsed, useStage, useTyping } from "../stage.tsx";
import type { Ad } from "../types.ts";

type Words = Record<string, { headline?: string; body?: string }>;
const LEAD = adById(change.adId);
/** How wide each ad stands on the wall, so every row ends on the same line and nothing looks like a form. */
const WIDTH: Record<string, number> = { "meta-tonight": 306, "tiktok-tonight": 292, "snapchat-tonight": 248, "x-small-room": 364, "meta-small-room": 268, "tiktok-small-room": 226, "snapchat-small-room": 204, "reddit-not-flimsy": 340, "reddit-tonight": 250, "x-not-flimsy": 290 };
const ROWS = (Object.entries(concepts) as [Ad["concept"], { name: string; idea: string }][]).map(([id, c]) => ({ id, ...c }));

export default function Ads() {
  const { next } = useStage();
  const [open, setOpen] = useState<string | null>(null), [seen, setSeen] = useState(false), [words, setWords] = useState<Words>({});
  const show = (id: string | null) => { setOpen(id); if (id) setSeen(true); window.scrollTo(0, 0); };
  const ad = open ? adById(open) : null;
  return (
    <AppFrame>
      {ad ? <OneAd key={ad.id} ad={ad} words={words[ad.id] ?? {}} onWords={(w) => setWords((all) => ({ ...all, [ad.id]: { ...all[ad.id], ...w } }))} onBack={() => show(null)} />
        : <Wall words={words} seen={seen} onOpen={show} onNext={next} />}
    </AppFrame>
  );
}

function Wall({ words, seen, onOpen, onNext }: { words: Words; seen: boolean; onOpen: (id: string) => void; onNext: () => void }) {
  const [platform, setPlatform] = useState<Platform | "all">("all"), [more, setMore] = useState(false);
  const lead = useRef<HTMLButtonElement>(null), publish = useRef<HTMLButtonElement>(null);
  useAutoClick(lead, !seen, 3000);
  useAutoClick(publish, seen, 5600);
  // Hands-free: after the change, look along the other two ideas before publishing
  const { auto } = useStage(), rows = useRef<HTMLDivElement>(null), walk = useBeats([1100, 3300], auto && seen);
  useEffect(() => { if (walk) rows.current?.children[walk]?.scrollIntoView({ behavior: "smooth", block: "center" }); }, [walk]);
  const picked = ads.filter((a) => a.picked), rest = ads.filter((a) => !a.picked), on = (a: Ad) => platform === "all" || a.platform === platform;
  const said = quotes.find((q) => picked.some((a) => a.id === q.adId && a.platform === platform));
  const card = (ad: Ad, i: number) => <OnWall key={ad.id} ad={ad} words={words[ad.id]} at={i} onOpen={() => onOpen(ad.id)} ref={ad.id === LEAD.id ? lead : undefined} />;

  return (
    <div className="flex flex-col">
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <h1 className="type-verdict">{picked.length} ads, picked for students in London</h1>
      </header>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <Segmented aria-label="Show ads for" value={platform} onChange={setPlatform}
          options={[{ value: "all" as const, label: "All" }, ...PLATFORMS.map((p) => ({ value: p, "aria-label": PLATFORM_NAMES[p], icon: <PlatformMark platform={p} size={18} decorative />, label: <span className="max-sm:sr-only">{PLATFORM_NAMES[p]}</span> }))]} />
        <span className="type-note flex items-center gap-2 text-ink-2">Scores out of 100 from the test audience <DemoBadge title="Answered by a simulated audience">Simulated</DemoBadge></span>
      </div>

      {platform === "all" ? (
        <div ref={rows} className="mt-7 flex flex-col gap-14">
          {ROWS.map((row, r) => (
            <section key={row.id} aria-label={row.name} className={cn("grid gap-x-10 gap-y-5", r < 1 ? "lg:grid-cols-[190px_minmax(0,1fr)]" : r === 2 ? "lg:grid-cols-[minmax(0,1fr)_340px]" : "")}>
              <div className={cn(r === 0 && "lg:self-end lg:pb-[74px]", r === 1 && "flex flex-wrap items-baseline gap-x-6", r === 2 && "lg:self-end lg:pb-[74px]")}>
                <h2 className={r === 2 ? "type-display" : "type-title text-balance"}>{row.name}</h2>
                <p className={cn("text-pretty text-ink-2", r !== 1 && "mt-2 max-w-[34ch]")}>{row.idea}</p>
                {r === 2 && <figure className="m-0 mt-10 max-w-[520px] border-t-2 border-ink pt-5 max-lg:hidden"><blockquote className="type-heading text-balance">“{phrases[1]!.text}”</blockquote><figcaption className="type-note mt-2 text-ink-2">{phrases[1]!.from}</figcaption></figure>}
              </div>
              <Row>{picked.filter((a) => a.concept === row.id).map(card)}</Row>
            </section>
          ))}
        </div>
      ) : (
        <div className="mt-7 flex flex-wrap items-end gap-x-14 gap-y-6"><div className="min-w-0 max-w-full"><Row start key={platform}>{picked.filter(on).map(card)}</Row></div>{said && <TwinQuote size="lg" className="max-w-[440px] flex-1 basis-[320px] pb-[74px]" person={said.person} reaction={{ tone: said.tone, label: said.reaction }} badge={<DemoBadge title="Answered by a simulated audience">Simulated</DemoBadge>}>{said.text}</TwinQuote>}</div>
      )}

      {rest.some(on) && (
        <div className="mb-8 mt-10">
          <Button variant="ghost" aria-expanded={more} onClick={() => setMore(!more)} iconAfter={<CaretDownIcon weight="bold" className={cn("size-3.5 transition-transform duration-140", more && "rotate-180")} />}>{more ? "Hide the runners-up" : `Show ${rest.filter(on).length} ${rest.filter(on).length === 1 ? "runner-up" : "runners-up"}`}</Button>
          {more && <div className="mt-4 animate-fade-in opacity-80"><Row start>{rest.filter(on).map(card)}</Row></div>}
        </div>
      )}
      <StickyActionBar className="mt-auto" action={<Button ref={publish} variant="primary" size="lg" onClick={onNext}>Approve and publish</Button>}>
        <p className="font-[580]">{picked.length} ads for {PLATFORMS.length} platforms</p>
        <p className="type-note text-ink-2">Click any ad to change it. Nothing goes out until you confirm on the next page.</p>
      </StickyActionBar>
    </div>
  );
}

/** Ads of one idea, standing on one line. */
function Row({ children, start }: { children: ReactNode; start?: boolean }) {
  return <div className={cn("scrollbar-none -mx-4 flex items-end gap-x-5 overflow-x-auto px-4 pt-2 md:mx-0 md:px-0", start ? "justify-start" : "lg:justify-between")}>{children}</div>;
}

function OnWall({ ad, words, at, onOpen, ref }: { ad: Ad; words?: Words[string]; at: number; onOpen: () => void; ref?: React.Ref<HTMLButtonElement> }) {
  const { kept } = useStage();
  const quote = quotes.find((q) => q.adId === ad.id);
  return (
    <article className="shrink-0" style={{ width: WIDTH[ad.id] ?? 260 }}>
      <button ref={ref} type="button" onClick={onOpen} aria-label={`Open “${words?.headline ?? ad.headline}”`} className="block w-full origin-bottom animate-settle cursor-pointer rounded-panel text-left outline-offset-4" style={{ animationDelay: `${at * 90}ms` }}>
        <span className="block transition-transform duration-220 ease-settle hover:-translate-y-1.5"><AdPost ad={ad} headline={words?.headline} body={words?.body} src={pictureOf(ad, kept)} /></span>
      </button>
      <div className="mt-4 h-[52px] border-t-2 border-ink pt-2.5">
        <div className="flex items-center gap-2.5"><PlatformMark platform={ad.platform} size={20} decorative /><span className="tabular text-xl font-[680] leading-none">{ad.score}</span><span className="type-note truncate text-ink-2">{quote ? quote.reaction : ad.kind === "video" ? "Film" : ""}</span></div>
      </div>
    </article>
  );
}

/* ---------- One ad, large ---------- */

const REMAKE = 3000;
function OneAd({ ad, words, onWords, onBack }: { ad: Ad; words: { headline?: string; body?: string }; onWords: (w: { headline?: string; body?: string }) => void; onBack: () => void }) {
  const { auto, kept, keep } = useStage();
  const isLead = ad.id === change.adId, headline = words.headline ?? ad.headline, body = words.body ?? ad.body, quote = quotes.find((q) => q.adId === ad.id);
  const ask = isLead ? change.ask : "Make the light a little warmer";
  const [typing, setTyping] = useState(false), [asked, setAsked] = useState(false);
  const already = useRef(Boolean(kept[isLead ? "changed" : `warm-${ad.id}`])).current;
  const { typed, done: written } = useTyping(ask, typing && !asked, 26);
  const ms = useElapsed(asked, REMAKE), made = asked && ms >= REMAKE;
  useEffect(() => { if (made) keep(isLead ? "changed" : `warm-${ad.id}`, true); }, [made, keep, isLead, ad.id]);

  const trail = useRef<HTMLElement>(null), box = useRef<HTMLTextAreaElement>(null), send = useRef<HTMLButtonElement>(null), back = useRef<HTMLButtonElement>(null);
  // Hands-free: look at the ad, read how it was made, come back, ask for the change
  const tour = useBeats([1900, 6000, 6900], auto && !asked && !typing);
  useEffect(() => {
    if (!auto) return;
    if (tour === 1) trail.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    if (tour === 2) window.scrollTo({ top: 0, behavior: "smooth" });
  }, [tour, auto]);
  useAutoClick(box, tour >= 3 && !typing, 100);
  useAutoClick(send, typing && written && !asked, 350);
  useAutoClick(back, made, 1900);

  // The old picture goes soft, pencil lines pass over it, the new one comes up
  const t = ms / REMAKE, leaving = asked && !made && t < 0.42, clear = !asked || made ? 1 : leaving ? 1 - t / 0.42 : (t - 0.5) / 0.5;
  const changed = already || (asked && t >= 0.45), steps: [number, string][] = isLead ? [[0, "Keeping the desk, the price and the words"], [0.3, "Adding things people really have in their room"], [0.72, "Checking it against the facts again"]] : [[0, "Keeping the words"], [0.3, "Warming up the light"], [0.72, "Checking it against the facts again"]];

  const use = { tonight: { facts: [0, 3], phrases: [2, 0] }, "small-room": { facts: ad.platform === "x" ? [6, 0] : [2, 1], phrases: [0, 4] }, "not-flimsy": { facts: [1, 2], phrases: [1, 2] } }[ad.concept];
  const width = ad.aspect === "9:16" ? 350 : ad.platform === "x" ? 430 : 400;

  return (
    <div className="flex flex-col">
      <Button ref={back} variant={made ? "primary" : "ghost"} icon={<CaretLeftIcon weight="bold" />} onClick={onBack} className={cn("self-start transition-colors", !made && "-ml-3")}>{made ? "Back to all ads" : "All ads"}</Button>
      <div className="mt-4 grid gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,46fr)_minmax(0,54fr)]">
        <div className="relative flex min-h-[560px] items-center justify-center self-start rounded-sheet bg-accent-soft px-5 py-8 lg:sticky lg:top-6 lg:h-[calc(100dvh-124px)] lg:max-h-[780px]">
          <div className="relative w-full animate-settle" style={{ maxWidth: width }}>
            <AdPost ad={ad} headline={headline} body={body} src={isLead ? (changed ? change.src : undefined) : undefined} warm={!isLead && changed} clear={clear} words={asked && !made ? (t < 0.2 ? 1 - t * 5 : (t - 0.85) / 0.15) : 1} />
          </div>
          {asked && !made && <span role="status" className="absolute left-1/2 top-[46%] flex -translate-x-1/2 animate-fade-in whitespace-nowrap items-center gap-2.5 rounded-full bg-raised px-4 py-2 font-[560] shadow-float"><WorkingMark className="text-[13px] text-accent-ink" />Making the new picture</span>}
        </div>

        <div className="flex min-w-0 flex-col">
          <EditableText label="Headline" required value={headline} onSave={(v) => onWords({ headline: v })} multiline className={cn("text-balance", headline.length > 40 ? "type-title" : "type-verdict")} />
          <EditableText label="Text" required multiline value={body} onSave={(v) => onWords({ body: v })} className="mt-2 text-lg text-ink-2" />

          <div className="mt-7 grid items-start gap-x-8 gap-y-4 border-t-2 border-ink pt-5 sm:grid-cols-[auto_minmax(0,1fr)]">
            <p className="leading-none"><span className="type-figure text-5xl">{ad.score}</span><span className="type-note mt-1.5 block text-ink-2">out of 100</span></p>
            {quote ? <TwinQuote person={quote.person} reaction={{ tone: quote.tone, label: quote.reaction }} badge={<DemoBadge title="Answered by a simulated audience">Simulated</DemoBadge>}>{quote.text}</TwinQuote>
              : <p className="max-w-[40ch] self-center text-ink-2">{ad.picked ? `The test audience put this one among the best ${ads.filter((a) => a.picked).length}.` : `The test audience liked ${ads.filter((a) => a.score > ad.score).length} others more.`} <DemoBadge title="Answered by a simulated audience">Simulated</DemoBadge></p>}
          </div>

          <section aria-label="Ask for a change" className="mt-8">
            <h2 className="type-heading">Ask for a change</h2>
            {!asked ? (
              <form className="mt-3" onSubmit={(e) => { e.preventDefault(); setAsked(true); }}>
                <Textarea ref={box} rows={2} aria-label="Ask for a change" value={typed} placeholder="Say it in your own words" onChange={() => {}} onClick={() => setTyping(true)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); setAsked(true); } else if (e.key.length === 1) setTyping(true); }} />
                <div className="mt-2.5 flex justify-end"><Button ref={send} type="submit" variant={typing ? "primary" : "quiet"}>Change it</Button></div>
              </form>
            ) : (
              <div aria-live="polite" className="mt-3 animate-fade-in">
                <p className="text-lg">“{ask}”</p>
                <ul className="mt-3 flex flex-col gap-2">
                  {steps.filter(([from]) => t >= from).map(([from, label], i, all) => {
                    const busy = !made && i === all.length - 1;
                    return <li key={from} className="flex animate-fade-in items-center gap-3"><span className="flex w-5 justify-center">{busy ? <WorkingMark className="text-[14px] text-accent-ink" /> : <ToneShape tone="good" />}</span><span className={busy ? "font-[580]" : "text-ink-2"}>{label}</span></li>;
                  })}
                  {made && <li className="flex animate-fade-in items-center gap-3"><span className="flex w-5 justify-center"><ToneShape tone="good" /></span><span className="font-[620]">Done. The new picture is in the ad.</span></li>}
                </ul>
              </div>
            )}
          </section>

          <section ref={trail} aria-labelledby="how" className="mt-12 scroll-mt-6 border-t-2 border-ink pt-6">
            <h2 id="how" className="type-title">How was this made?</h2>
            <RecipeTrail className="mt-6" steps={[
              { kind: "facts", items: use.facts.map((i) => ({ text: facts[i]!.text, detail: facts[i]!.source })) },
              { kind: "phrases", items: use.phrases.map((i) => ({ text: `“${phrases[i]!.text}”`, detail: phrases[i]!.from })) },
              { kind: "references", title: "Designs we learned from in Vasa", items: vasa.map((v) => ({ text: v.lesson, detail: v.title })) },
              { kind: "concept", items: [{ text: concepts[ad.concept].name, detail: concepts[ad.concept].idea }] },
              { kind: "results", title: "The finished ad", items: [{ text: `“${headline}”`, detail: `Every claim checked. Fits ${PLATFORM_NAMES[ad.platform]}'s rules.`, value: `${ad.score} of 100` }] },
            ]} />
          </section>
        </div>
      </div>
      {/* The next picture is loaded before anyone asks for it */}
      {isLead && <span aria-hidden className="hidden"><img src={change.src} alt="" onError={() => {}} /></span>}
    </div>
  );
}
