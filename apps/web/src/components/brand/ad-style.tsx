"use client";
import { useEffect, useState } from "react";
import { cn, Slider, Switch } from "@marketone/ui";
import type { CreativeSettings } from "@marketone/core";
import { removeVoicePreference, saveCreativeSettings } from "@/server/brand/actions.ts";
import type { BrandView } from "@/server/brand/view.ts";
import { Row, useEditing, Words } from "./edit.tsx";
import { useSave } from "./hooks.ts";
import { primaryOf, textOn } from "./words.ts";

const third = (v: number) => (v < 34 ? 0 : v < 67 ? 1 : 2);
const HUMOUR = ["Straight facts. No jokes.", "A light touch, with the facts up front.", "Jokes and asides are welcome."];
const VOLUME = ["Small type, plenty of space, one idea.", "A clear headline with room around it.", "Big type, strong colour, very few words."];

/** How ads made here should feel. Moving a slider redraws the sketch at once and changes the next ads, not the ones already made. */
export function AdStyle({ view }: { view: BrandView }) {
  const { canEdit } = useEditing();
  const { save, tell } = useSave();
  const s = view.settings;
  const [playful, setPlayful] = useState(s.tonePlayful), [bold, setBold] = useState(s.toneBold);
  useEffect(() => { setPlayful(s.tonePlayful); setBold(s.toneBold); }, [s.tonePlayful, s.toneBold]);
  const put = (change: Partial<CreativeSettings>) => save(saveCreativeSettings(change));
  const flip = (change: Partial<CreativeSettings>) => void tell(saveCreativeSettings(change));
  return (
    <>
      <div className="grid gap-x-14 gap-y-7 pb-8 pt-5 md:grid-cols-[minmax(0,1fr)_264px] md:items-center">
        <div className="flex max-w-[520px] flex-col gap-8">
          <Dial value={playful} onChange={setPlayful} onCommit={(v) => flip({ tonePlayful: v })} low="Serious" high="Playful" says={HUMOUR[third(playful)]!} disabled={!canEdit} />
          <Dial value={bold} onChange={setBold} onCommit={(v) => flip({ toneBold: v })} low="Calm" high="Bold" says={VOLUME[third(bold)]!} disabled={!canEdit} />
        </div>
        <Sketch view={view} playful={playful} bold={bold} />
      </div>
      <Row label="Words to use"><Words items={s.wordsToUse} onSave={(wordsToUse) => put({ wordsToUse })} label="Words to use" add="Add a word" max={30} maxLength={60} empty="No special words yet" /></Row>
      <Row label="Words to avoid"><Words items={s.wordsToAvoid} onSave={(wordsToAvoid) => put({ wordsToAvoid })} label="Words to avoid" add="Add a word" max={30} maxLength={60} tone="bad" empty="Nothing is off limits yet" /></Row>
      <Row label="Always mention"><Words items={s.mustMention} onSave={(mustMention) => put({ mustMention })} label="Always mention" add="Add a line" max={10} empty="Nothing has to be in every ad" /></Row>
      <Row label="Pictures and claims" wide>
        <div className="flex max-w-reading flex-col gap-4">
          <Switch side="end" disabled={!canEdit} checked={s.realPeople} onChange={(realPeople) => flip({ realPeople })} label="Show people in ads" hint="Generated people, or real ones from your photos when they have agreed." />
          <Switch side="end" disabled={!canEdit} checked={s.ownPhotosOnly} onChange={(ownPhotosOnly) => flip({ ownPhotosOnly })} label="Use only our own photos" hint="Ads are then made from photos you have here, with nothing generated." />
          <Switch side="end" disabled={!canEdit} checked={s.claimStrictness === "strict"} onChange={(on) => flip({ claimStrictness: on ? "strict" : "standard" })} label="Claim only what is in your facts" hint="Anything else is taken out before you see the ad." />
        </div>
      </Row>
      {s.voicePreferences.length > 0 && (
        <Row label="Learned from your edits">
          <ul className="flex flex-col gap-3">{s.voicePreferences.map((v) => (
            <li key={v.rule} className="flex items-start justify-between gap-5"><span className="font-[520]">{v.rule}</span>{canEdit && <button type="button" onClick={() => void tell(removeVoicePreference({ rule: v.rule }), "Forgotten")} className="type-note shrink-0 text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-ink">Forget this</button>}</li>
          ))}</ul>
        </Row>
      )}
    </>
  );
}

function Dial({ value, onChange, onCommit, low, high, says, disabled }: { value: number; onChange: (v: number) => void; onCommit: (v: number) => void; low: string; high: string; says: string; disabled: boolean }) {
  return (
    <div>
      <div className="flex justify-between text-lg font-[580]"><span className={cn("transition-colors", value > 66 && "text-ink-3")}>{low}</span><span className={cn("transition-colors", value < 34 && "text-ink-3")}>{high}</span></div>
      <Slider value={value} onChange={onChange} onCommit={onCommit} step={5} disabled={disabled} aria-label={`${low} to ${high}`} format={(v) => (v < 34 ? low : v < 67 ? `Between ${low.toLowerCase()} and ${high.toLowerCase()}` : high)} marks={[{ value: 50 }]} />
      <p className="mt-0.5 text-ink-2" aria-live="polite">{says}</p>
    </div>
  );
}

/** The brand's own words set the way the two sliders ask for. A sketch of the feeling, never an ad that gets used. */
function Sketch({ view, playful, bold }: { view: BrandView; playful: number; bold: number }) {
  const { card, positioning } = view;
  const by = (role: string) => card.colors.find((c) => c.role === role)?.hex;
  const main = primaryOf(card) ?? "#00606b", paper = by("background") ?? "#ffffff", second = by("secondary") ?? paper, accent = by("accent") ?? main;
  const back = bold < 34 ? paper : bold < 67 ? (second.toLowerCase() === main.toLowerCase() ? paper : second) : main;
  const b = bold / 100, p = playful / 100, words = card.voice.examples[0] ?? positioning?.promise ?? card.oneLiner ?? view.name;
  const size = (6.4 + b * 8.2) * (words.length > 70 ? 0.72 : words.length > 42 ? 0.86 : 1);
  return (
    <figure className="w-full max-w-[264px] max-md:mx-auto">
      <div role="img" aria-label={`A sketch of an ad: ${words}`} className="relative aspect-[4/5] overflow-hidden rounded-media shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--ink)_14%,transparent)] transition-colors duration-220 [container-type:size]" style={{ background: back, color: textOn(back) }}>
        <span className="absolute rounded-full transition-[opacity,scale] duration-220" style={{ background: back.toLowerCase() === accent.toLowerCase() ? second : accent, width: "74cqw", height: "74cqw", right: "-18cqw", bottom: "-16cqw", scale: String(0.2 + p * 0.95), opacity: p < 0.12 ? 0 : 1 }} />
        <span className="absolute inset-x-[8cqw] top-[9cqw] block origin-top-left text-balance transition-[rotate] duration-220" style={{ fontSize: `${size}cqw`, lineHeight: 1.22 - b * 0.22, fontWeight: 440 + b * 330, fontStretch: `${100 + b * 24}%`, letterSpacing: `${-0.005 - b * 0.03}em`, rotate: `${-p * 5}deg`, translate: `0 ${p * 5}cqw` }}>{words}</span>
        <span className="absolute bottom-[8cqw] left-[8cqw] block font-[600]" style={{ fontSize: "5cqw" }}>{view.name}</span>
      </div>
      <figcaption className="type-note mt-2 text-ink-2">A sketch of the feeling, in your words and colours.</figcaption>
    </figure>
  );
}
