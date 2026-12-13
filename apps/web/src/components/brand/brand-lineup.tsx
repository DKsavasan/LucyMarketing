import type { ReactNode } from "react";
import { Lineup, type LineupFrame } from "@marketone/ui";
import type { BrandView } from "@/server/brand/view.ts";
import { luminance, primaryOf, textOn } from "./words.ts";

/** The brand standing in ad shapes: its logo, a photo, its colours, its words and its proof. Frames stay empty until each thing is found. */
export function BrandLineup({ view, height = 300, scanning = false, captions = true }: { view: BrandView; height?: number; scanning?: boolean; captions?: boolean }) {
  const { card, logo } = view;
  const main = primaryOf(card);
  const second = card.colors.find((c) => c.hex !== main && (c.role === "secondary" || c.role === "accent"))?.hex ?? main;
  const photos = [...view.photos.filter((p) => p.kind !== "product_cutout" && (p.kind !== "person" || p.consent))];
  const line = view.cardReady ? (card.voice.examples[0] ?? view.positioning?.promise ?? card.oneLiner) : null;
  const proof = [...view.facts].sort((a, b) => weight(b.kind) - weight(a.kind) || a.text.length - b.text.length)[0] ?? null;
  const priced = view.products.find((p) => p.photo) ?? view.products[0] ?? null;

  const frames: LineupFrame[] = [
    { aspect: "9:16", element: main || logo ? <LogoFace view={view} main={main} /> : undefined, caption: "Logo" },
    { aspect: "4:5", element: photos[0] ? <img src={photos[0].url} alt={photos[0].description ?? ""} className="size-full object-cover" /> : priced && main ? <ProductFace name={priced.name} price={priced.priceText} back={second ?? main} /> : undefined, caption: photos[0] ? "Photo" : "Product" },
    { aspect: "1:1", element: card.colors.length ? <Palette colors={card.colors} /> : undefined, caption: "Colours" },
    { aspect: "16:9", element: line && main ? <Words text={line} back={main} family={card.fonts[0]?.family} /> : undefined, caption: "Voice" },
    { aspect: "1.91:1", element: photos[1] ? <img src={photos[1].url} alt={photos[1].description ?? ""} className="size-full object-cover" /> : proof && second ? <Words text={proof.text} back={second} /> : undefined, caption: photos[1] ? "Photo" : "Proof" },
  ];
  const empty = (f: LineupFrame) => !f.element;
  return (
    <Lineup
      height={height} minHeight={84} gap={12} label={`${view.name} in five ad shapes`}
      frames={frames.map((f, i) => ({ ...f, id: `${i}-${empty(f) ? "empty" : "found"}`, ...(empty(f) ? { element: scanning ? <Waiting /> : <NotFound what={String(f.caption).toLowerCase()} /> } : {}), caption: captions ? <span className={empty(f) ? "text-ink-3" : "text-ink"}>{f.caption}</span> : undefined }))}
    />
  );
}

const weight = (kind: string) => ({ rating: 5, guarantee: 4, number: 3, award: 3, press: 2, review: 1 })[kind] ?? 0;
const Box = ({ back, children }: { back: string; children: ReactNode }) => <span className="absolute inset-0 block [container-type:size]" style={{ background: back, color: textOn(back) }}>{children}</span>;
const Waiting = () => <span className="absolute inset-0 animate-breathe bg-[color-mix(in_oklab,var(--accent-soft)_60%,var(--ground))] shadow-[inset_0_0_0_1.5px_var(--accent-line)] motion-reduce:animate-none" />;

const NotFound = ({ what }: { what: string }) => <span className="absolute inset-0 flex items-end bg-[color-mix(in_oklab,var(--accent-soft)_45%,var(--ground))] p-[6%] text-ink-2 [container-type:size] shadow-[inset_0_0_0_1.5px_var(--accent-line)]"><span className="text-[clamp(10px,15cqw,13px)] leading-[1.2]">No {what} yet</span></span>;

function LogoFace({ view, main }: { view: BrandView; main: string | null }) {
  const { logo, card } = view;
  const paper = card.colors.find((c) => c.role === "background")?.hex ?? "#ffffff";
  // A dark logo needs a light ground and the other way round. With no reading of its tone, the brand's own background is the safe one
  const back = !logo ? (main ?? paper) : logo.tone === "light" ? (main && luminance(main) < 0.5 ? main : "#14181a") : logo.tone === "dark" ? (luminance(paper) > 0.5 ? paper : "#ffffff") : main ?? paper;
  return (
    <Box back={back}>
      {logo
        ? <span className="absolute inset-0 flex items-center justify-center p-[16%]"><img src={logo.url} alt={`${view.name} logo`} className="max-h-[42%] w-full object-contain" /></span>
        : <span className="absolute inset-0 flex items-end p-[9cqw] font-[680] leading-[0.95] tracking-[-0.04em] [overflow-wrap:anywhere]" style={{ fontSize: "17cqw", fontStretch: "118%" }}>{view.name}</span>}
    </Box>
  );
}

function Palette({ colors }: { colors: BrandView["card"]["colors"] }) {
  const order = ["primary", "secondary", "accent", "background", "text", "other"];
  const shown = [...colors].sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role)).slice(0, 5);
  return <span className="absolute inset-0 flex flex-col">{shown.map((c, i) => <span key={c.hex} style={{ background: c.hex, flex: [5, 3, 2, 1.4, 1][i] }} />)}</span>;
}

function Words({ text, back, family }: { text: string; back: string; family?: string }) {
  const size = text.length < 34 ? 10.5 : text.length < 60 ? 8.4 : text.length < 100 ? 6.6 : 5.6;
  return <Box back={back}><span className="absolute inset-0 flex items-center p-[6cqw] font-[640] leading-[1.06] tracking-[-0.025em] [text-wrap:balance]" style={{ fontSize: `${size}cqw`, fontFamily: family ? `"${family.replace(/["\\]/g, "")}", var(--font-sans)` : undefined }}><span className="line-clamp-4">{text}</span></span></Box>;
}

function ProductFace({ name, price, back }: { name: string; price: string | null; back: string }) {
  return (
    <Box back={back}>
      <span className="absolute inset-x-[8cqw] top-[8cqw] line-clamp-4 font-[660] leading-[1] tracking-[-0.03em]" style={{ fontSize: "12.5cqw", fontStretch: "112%" }}>{name}</span>
      {price && <span className="type-figure absolute bottom-[8cqw] left-[8cqw]" style={{ fontSize: "20cqw" }}>{price}</span>}
    </Box>
  );
}
