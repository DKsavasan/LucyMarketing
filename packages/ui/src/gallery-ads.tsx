import type { AspectRatio } from "@marketone/core";
import type { CSSProperties, ReactNode } from "react";

/** Drawn sample ads for invented businesses, so the gallery needs no photos. */
export type SampleAd = "loaf" | "cycle" | "swim" | "payroll" | "fern" | "vet";

interface Art { name: string; color: string; ink: string; headline: string; sub: string; draw: ReactNode; place: "top" | "bottom" }

const ART: Record<SampleAd, Art> = {
  loaf: {
    name: "Harbour Loaf", color: "#f2c14e", ink: "#3a1d0a", headline: "Baked at four. Gone by noon.", sub: "Sourdough, £4.20", place: "top",
    draw: (
      <>
        <rect width="100" height="100" fill="#f2c14e" />
        <circle cx="50" cy="92" r="44" fill="#e9a92b" />
        <path d="M8 92c0-26 19-40 42-40s42 14 42 40Z" fill="#8a4316" />
        <path d="M12 92c1-22 18-35 38-35s37 13 38 35Z" fill="#b8642a" />
        {[26, 42, 58, 74].map((x) => <path key={x} d={`M${x - 5} 78c1-7 5-13 10-16`} stroke="#f6dfae" strokeWidth="2.6" strokeLinecap="round" fill="none" />)}
        <rect y="90" width="100" height="10" fill="#3a1d0a" />
      </>
    ),
  },
  cycle: {
    name: "Pedal & Pine", color: "#0f5b4a", ink: "#e9f6ee", headline: "Dropped off Monday. Riding Friday.", sub: "Full service, £65", place: "top",
    draw: (
      <>
        <rect width="100" height="100" fill="#0f5b4a" />
        <g fill="none" stroke="#e9f6ee" strokeWidth="1.8">
          <circle cx="24" cy="78" r="17" /><circle cx="76" cy="78" r="17" />
          <path d="M24 78 38 52h28L76 78M38 52l10 26h-24M48 78l18-26M36 47h8M66 52l-3-9h9" stroke="#ff8a5c" strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" />
          {Array.from({ length: 9 }, (_, i) => { const a = (i * Math.PI) / 9; return <path key={i} d={`M${24 + 16 * Math.cos(a)} ${78 + 16 * Math.sin(a)}L${24 - 16 * Math.cos(a)} ${78 - 16 * Math.sin(a)}M${76 + 16 * Math.cos(a)} ${78 + 16 * Math.sin(a)}L${76 - 16 * Math.cos(a)} ${78 - 16 * Math.sin(a)}`} strokeWidth="0.35" opacity="0.7" />; })}
        </g>
        <rect y="95.6" width="100" height="4.4" fill="#0a3f33" />
      </>
    ),
  },
  swim: {
    name: "Little Otters", color: "#1c9bd8", ink: "#06283d", headline: "Swimming before summer.", sub: "Ages 3 to 8, small groups", place: "top",
    draw: (
      <>
        <rect width="100" height="100" fill="#bfe8f7" />
        <circle cx="76" cy="50" r="15" fill="#ffd84d" />
        {["#6fcbee", "#34ade0", "#1c86c0", "#0f5f93"].map((c, i) => <path key={c} d={`M-10 ${54 + i * 12}c10-7 20-7 30 0s20 7 30 0 20-7 30 0 20 7 30 0V110H-10Z`} fill={c} transform={`translate(${i * -7} 0)`} />)}
        <circle cx="40" cy="57" r="7.5" fill="#f4a877" /><path d="M32 56a8 8 0 0 1 16 0Z" fill="#ef4d5a" /><path d="M47 62c8 1 13 4 17 8" stroke="#f4a877" strokeWidth="4.4" strokeLinecap="round" />
      </>
    ),
  },
  payroll: {
    name: "Tallyhand", color: "#5b3df5", ink: "#ffffff", headline: "Payroll in 11 minutes.", sub: "Free for teams under ten", place: "top",
    draw: (
      <>
        <rect width="100" height="100" fill="#4a2ee0" />
        <circle cx="72" cy="72" r="46" fill="#5b3df5" />
        <circle cx="72" cy="72" r="31" fill="#7c63ff" />
        <path d="M72 72V41a31 31 0 0 1 28.5 18.8Z" fill="#c9f04d" />
        <circle cx="72" cy="72" r="4.2" fill="#fff" />
        {Array.from({ length: 12 }, (_, i) => { const a = (i * Math.PI) / 6; return <path key={i} d={`M${72 + 36 * Math.cos(a)} ${72 + 36 * Math.sin(a)}L${72 + 40 * Math.cos(a)} ${72 + 40 * Math.sin(a)}`} stroke="#fff" strokeWidth="1.2" opacity="0.6" />; })}
      </>
    ),
  },
  fern: {
    name: "Second Fern", color: "#d9e8c8", ink: "#17321f", headline: "Plants that forgive you.", sub: "Delivered potted, from $18", place: "top",
    draw: (
      <>
        <rect width="100" height="100" fill="#e8efd9" />
        <path d="M0 100V84c30-7 70-7 100 0v16Z" fill="#cfdcb9" />
        {[-66, -42, -15, 13, 40, 64].map((a, i) => <path key={a} d="M50 80C40 67 40 52 50 37c10 15 10 30 0 43Z" fill={["#2f6b3f", "#4b8b52", "#2a5e38", "#5ea05f", "#34754a", "#25532f"][i]} transform={`rotate(${a} 50 80)`} />)}
        <path d="M36 76h28l-4 20H40Z" fill="#d9683c" /><path d="M34 73h32v6H34Z" fill="#b9512a" />
      </>
    ),
  },
  vet: {
    name: "Elm Street Vets", color: "#ef5b4c", ink: "#fff6ee", headline: "Nervous cat? Come at seven.", sub: "Quiet hour, every Tuesday", place: "top",
    draw: (
      <>
        <rect width="100" height="100" fill="#243b55" />
        <circle cx="50" cy="70" r="40" fill="#2f4d6e" />
        <path d="M22 100c0-28 8-40 28-40s28 12 28 40Z" fill="#f3a64a" />
        <path d="M30 50 31 30l13 9h12l13-9 1 20c0 14-9 21-20 21s-20-7-20-21Z" fill="#f3a64a" />
        <circle cx="42" cy="50" r="2.6" fill="#1b2a3c" /><circle cx="58" cy="50" r="2.6" fill="#1b2a3c" />
        <path d="M47.5 57h5L50 60Zm2.5 3v2.5" fill="#e2574c" stroke="#1b2a3c" strokeWidth="1" strokeLinecap="round" />
        <path d="M50 92v-9" stroke="#d98a2d" strokeWidth="2" strokeLinecap="round" />
      </>
    ),
  },
};

export const SAMPLE = ART;

/** Fills whatever frame it is put in and sets its own type by that frame's shape. */
export function AdArt({ ad, aspect = "4:5", quiet }: { ad: SampleAd; aspect?: AspectRatio; /** Leaves the words out. */ quiet?: boolean }) {
  const art = ART[ad];
  const wide = aspect === "1.91:1" || aspect === "16:9";
  const tall = aspect === "9:16";
  return (
    <span className="@container absolute inset-0 block overflow-hidden text-left" style={{ background: bg(art), color: art.ink, fontFamily: "var(--font-sans)" }}>
      <svg aria-hidden viewBox={wide ? "0 18 100 82" : "0 0 100 100"} preserveAspectRatio={wide ? "xMaxYMax meet" : "xMidYMax slice"} className="absolute bottom-0 right-0 h-full w-full" style={tall && ad === "vet" ? { transform: "translateY(11%)" } : undefined}>{art.draw}</svg>
      {wide && <span aria-hidden className="absolute inset-y-0 left-0 w-[64%]" style={{ background: `linear-gradient(90deg, ${bg(art)} 62%, transparent)` }} />}
      {!quiet && (
        <span className="absolute block" style={{ left: "7cqi", top: tall ? "38cqi" : "7cqi", width: wide ? "50%" : "84%" } as CSSProperties}>
          <span className="block font-[720]" style={{ fontSize: wide ? "7.4cqi" : tall ? "10.8cqi" : "10.6cqi", lineHeight: 0.98, letterSpacing: "-0.035em", fontStretch: wide ? "100%" : "112%" }}>{art.headline}</span>
          <span className="block font-[560]" style={{ fontSize: wide ? "3.5cqi" : "4.8cqi", marginTop: "3cqi", lineHeight: 1.2 }}>{art.sub}</span>
        </span>
      )}
    </span>
  );
}

const bg = (art: Art) => ({ "Little Otters": "#bfe8f7", "Second Fern": "#e8efd9", "Elm Street Vets": "#243b55", Tallyhand: "#4a2ee0" })[art.name] ?? art.color;
