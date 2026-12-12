import { useId, type ReactNode } from "react";

/** Art for the example ads. Each scene is one large picture; every ad shape looks at its own part of it through `view`. */
export interface SceneProps { view: string }

const Frame = ({ view, children }: SceneProps & { children: ReactNode }) => (
  <svg aria-hidden viewBox={view} preserveAspectRatio="xMidYMid slice" className="absolute inset-0 size-full">{children}</svg>
);

/** Breakfast from above in hard morning light. */
export function BrunchScene({ view }: SceneProps) {
  const id = useId();
  const shade = "#c9831b";
  return (
    <Frame view={view}>
      <defs>
        <radialGradient id={`${id}y`} cx="0.38" cy="0.34" r="0.75"><stop offset="0" stopColor="#ffc93c" /><stop offset="0.6" stopColor="#ff9f0a" /><stop offset="1" stopColor="#ee7d00" /></radialGradient>
        <radialGradient id={`${id}p`} cx="0.36" cy="0.3" r="0.9"><stop offset="0" stopColor="#ffffff" /><stop offset="0.75" stopColor="#f7f0e6" /><stop offset="1" stopColor="#e8dccb" /></radialGradient>
        <radialGradient id={`${id}c`} cx="0.4" cy="0.36" r="0.8"><stop offset="0" stopColor="#8d5227" /><stop offset="1" stopColor="#4c260f" /></radialGradient>
        <linearGradient id={`${id}t`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#f3cf8c" /><stop offset="1" stopColor="#d9a155" /></linearGradient>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#fbfbfa" /><stop offset="0.5" stopColor="#c9ccce" /><stop offset="1" stopColor="#f3f4f4" /></linearGradient>
      </defs>
      <rect width="1200" height="1200" fill="#f2ab33" />
      <path d="M-40 260 880-40h420L-40 700Z" fill="#f8c154" />
      <path d="M-40 900 1300 330v210L-40 1150Z" fill="#f8c154" />
      <g transform="rotate(-14 170 980)">
        <rect x="-90" y="820" width="480" height="460" rx="10" fill="#fff6ea" />
        {[0, 1, 2, 3, 4, 5].map((i) => <rect key={i} x={-74 + i * 80} y="820" width="30" height="460" fill="#e0492a" opacity="0.85" />)}
        {[0, 1, 2, 3, 4].map((i) => <rect key={i} x="-90" y={842 + i * 88} width="480" height="30" fill="#e0492a" opacity="0.55" />)}
      </g>
      {/* Plate */}
      <circle cx="562" cy="636" r="300" fill={shade} opacity="0.75" />
      <circle cx="520" cy="580" r="300" fill={`url(#${id}p)`} />
      <circle cx="520" cy="580" r="222" fill="none" stroke="#e2d6c3" strokeWidth="5" />
      <g transform="rotate(-18 450 520)">
        <rect x="318" y="436" width="264" height="246" rx="52" fill="#8f5422" opacity="0.4" />
        <rect x="304" y="414" width="264" height="246" rx="52" fill="#b87433" />
        <rect x="320" y="430" width="232" height="214" rx="40" fill={`url(#${id}t)`} />
        {[[360, 470], [430, 452], [505, 486], [372, 560], [468, 600], [520, 566], [420, 520]].map(([x, y], i) => <ellipse key={i} cx={x} cy={y} rx="9" ry="6" fill="#c98b41" opacity="0.6" />)}
      </g>
      <path d="M392 452c44-40 108-34 138 6 34-10 76 18 70 66-4 40-46 52-64 84-26 42-96 40-118 2-40-2-74-36-62-80 8-32 22-50 36-78Z" fill="#b98f5e" opacity="0.45" transform="translate(14 18)" />
      <path d="M392 452c44-40 108-34 138 6 34-10 76 18 70 66-4 40-46 52-64 84-26 42-96 40-118 2-40-2-74-36-62-80 8-32 22-50 36-78Z" fill="#fffdf8" />
      <circle cx="476" cy="530" r="58" fill="#d98400" opacity="0.35" /><circle cx="470" cy="522" r="56" fill={`url(#${id}y)`} /><ellipse cx="450" cy="498" rx="16" ry="10" fill="#fff" opacity="0.75" transform="rotate(-30 450 498)" />
      <path d="M572 598c34-38 92-30 112 8 34 4 52 44 34 76-12 26-40 26-58 48-28 30-84 18-94-16-30-12-40-48-22-74 8-16 16-26 28-42Z" fill="#b98f5e" opacity="0.45" transform="translate(12 16)" />
      <path d="M572 598c34-38 92-30 112 8 34 4 52 44 34 76-12 26-40 26-58 48-28 30-84 18-94-16-30-12-40-48-22-74 8-16 16-26 28-42Z" fill="#fffdf8" />
      <circle cx="636" cy="658" r="47" fill={`url(#${id}y)`} /><ellipse cx="620" cy="640" rx="13" ry="8" fill="#fff" opacity="0.75" transform="rotate(-30 620 640)" />
      {[[384, 736, 46], [468, 782, 42], [684, 478, 44]].map(([x, y, r], i) => (
        <g key={i}><circle cx={x! + 10} cy={y! + 13} r={r} fill="#b98f5e" opacity="0.5" /><circle cx={x} cy={y} r={r} fill="#d5331c" /><circle cx={x} cy={y} r={r! * 0.8} fill="#f26247" />{[0, 1, 2, 3, 4].map((k) => <ellipse key={k} cx={x! + Math.cos(k * 1.257) * r! * 0.46} cy={y! + Math.sin(k * 1.257) * r! * 0.46} rx={r! * 0.2} ry={r! * 0.11} fill="#ffd9a0" transform={`rotate(${k * 72} ${x! + Math.cos(k * 1.257) * r! * 0.46} ${y! + Math.sin(k * 1.257) * r! * 0.46})`} />)}</g>
      ))}
      {[[560, 432, 20], [590, 412, -24], [612, 446, 50], [352, 690, 10], [534, 748, 70], [568, 770, 20]].map(([x, y, a], i) => <path key={i} d="M0 0c14-18 38-18 52 0-14 18-38 18-52 0Z" fill={i % 2 ? "#3f7a2c" : "#5b9a3c"} transform={`translate(${x} ${y}) rotate(${a})`} />)}
      {/* Coffee */}
      <circle cx="962" cy="322" r="150" fill={shade} opacity="0.75" /><circle cx="934" cy="284" r="150" fill="#e0492a" /><circle cx="934" cy="284" r="132" fill="#ea5d3d" />
      <rect x="1014" y="206" width="96" height="40" rx="20" fill="#fff6ea" transform="rotate(-38 1014 226)" />
      <circle cx="942" cy="296" r="100" fill="#a5301a" opacity="0.5" /><circle cx="934" cy="284" r="100" fill="#fff8ee" /><circle cx="934" cy="284" r="84" fill={`url(#${id}c)`} />
      <path d="M934 340c-44-28-58-54-44-78 12-18 34-14 44 4 10-18 32-22 44-4 14 24 0 50-44 78Z" fill="#f0d8b4" />
      {/* Juice */}
      <circle cx="1002" cy="752" r="112" fill={shade} opacity="0.75" /><circle cx="972" cy="712" r="112" fill="#fff" opacity="0.86" /><circle cx="972" cy="712" r="96" fill="#ff8a1c" /><circle cx="972" cy="712" r="96" fill="none" stroke="#ffb35c" strokeWidth="8" />
      <g transform="translate(1000 680)"><circle r="54" fill="#ffd9a0" /><circle r="46" fill="#ff9d2e" />{[0, 45, 90, 135].map((a) => <path key={a} d="M-46 0H46" stroke="#ffd9a0" strokeWidth="6" transform={`rotate(${a})`} />)}</g>
      {/* Cutlery */}
      <g transform="rotate(8 150 560)">
        <path d="M148 384h16v330a20 20 0 0 1-40 0v-240c-24-8-34-30-34-58v-92h12v86h12v-86h12v86h12v-86h10Z" fill={shade} opacity="0.7" transform="translate(16 22)" />
        <path d="M92 324h12v86h12v-86h12v86h12v-86h12v92c0 28-10 50-32 58v240a18 18 0 0 1-36 0V474c-20-8-32-30-32-58v-92Z" transform="translate(40 -8)" fill={`url(#${id}s)`} />
      </g>
      <g transform="rotate(16 560 1060)"><path d="M300 1040h420c60 0 110 14 130 44H300Z" fill={shade} opacity="0.7" transform="translate(14 22)" /><path d="M300 1040h420c60 0 110 14 130 44H300Z" fill={`url(#${id}s)`} /><rect x="70" y="1038" width="246" height="44" rx="22" fill="#3a2113" /></g>
    </Frame>
  );
}

/** Pots drying on a shelf by a window. */
export function PotteryScene({ view }: SceneProps) {
  const id = useId();
  const round = (name: string, dark: string, mid: string, light: string) => (
    <linearGradient id={`${id}${name}`} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor={mid} /><stop offset="0.28" stopColor={light} /><stop offset="0.62" stopColor={mid} /><stop offset="1" stopColor={dark} /></linearGradient>
  );
  return (
    <Frame view={view}>
      <defs>
        {round("b", "#142a6b", "#2549b4", "#5f86ec")}{round("w", "#b9ad9b", "#eee6d8", "#fffdf8")}{round("r", "#7d3118", "#bf5a30", "#e68a5c")}{round("g", "#3d4f47", "#73897d", "#a9bdb0")}
        <linearGradient id={`${id}wall`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#e9dccb" /><stop offset="1" stopColor="#cdb79d" /></linearGradient>
        <linearGradient id={`${id}shelf`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#a8713f" /><stop offset="1" stopColor="#6f441f" /></linearGradient>
        <clipPath id={`${id}tall`}><path d="M392 846c-66-66-96-150-92-240 4-96 72-142 92-206 10-34 8-70 0-104h116c-8 34-10 70 0 104 20 64 88 110 92 206 4 90-26 174-92 240Z" /></clipPath>
      </defs>
      <rect width="1200" height="1200" fill={`url(#${id}wall)`} />
      <g fill="#fff4df" opacity="0.72"><path d="M150 90 420 10v330L150 440Z" /><path d="M452 0 730-82v322L452 332Z" /><path d="M150 478 420 378v330L150 828Z" /><path d="M452 368 730 278v330L452 696Z" /></g>
      <rect y="846" width="1200" height="60" fill={`url(#${id}shelf)`} /><rect y="846" width="1200" height="8" fill="#d2a06c" /><rect y="906" width="1200" height="300" fill="#b89c7c" /><path d="M0 906h1200v46L0 990Z" fill="#8f7353" opacity="0.55" />
      <g fill="#6b4a2c" opacity="0.28"><path d="M560 846c90-40 220-250 330-330l70 60c-70 90-170 210-230 270Z" /><path d="M940 846c60-30 120-90 190-130l70 50v80Z" /><path d="M250 846c40-20 80-60 120-80v80Z" /></g>
      {/* Tall blue vase, dipped */}
      <g clipPath={`url(#${id}tall)`}><rect x="290" y="290" width="320" height="560" fill={`url(#${id}w)`} /><path d="M280 280h340v330c-40 22-70-14-110 8-44 24-74 2-112-14-40-16-80 22-118 4Z" fill={`url(#${id}b)`} /><path d="M402 618c6 40 2 70 8 98M520 622c-4 26 0 40-2 62" stroke="#2549b4" strokeWidth="16" strokeLinecap="round" /></g>
      <ellipse cx="450" cy="298" rx="58" ry="13" fill="#0f1f52" /><path d="M356 470c-18 40-26 80-26 124" stroke="#fff" strokeWidth="12" strokeLinecap="round" opacity="0.5" fill="none" />
      {/* Dry branch */}
      <g stroke="#6a4526" strokeWidth="7" strokeLinecap="round" fill="none"><path d="M452 300C440 190 470 110 430 10" /><path d="M448 190c40-40 70-50 92-96M444 130c-30-24-46-50-52-88" /></g>
      {[[540, 92], [524, 124], [392, 40], [430, 12], [410, 74], [474, 160], [560, 70], [440, 60]].map(([x, y], i) => <ellipse key={i} cx={x} cy={y} rx="13" ry="19" fill={i % 3 ? "#d06a3c" : "#e79a6b"} transform={`rotate(${i * 34} ${x} ${y})`} />)}
      {/* Bowl stack */}
      <path d="M640 716h270c0 74-56 130-135 130s-135-56-135-130Z" fill={`url(#${id}g)`} /><ellipse cx="775" cy="716" rx="135" ry="22" fill="#33423b" /><path d="M662 634h226c0 60-40 92-113 92s-113-32-113-92Z" fill={`url(#${id}w)`} /><ellipse cx="775" cy="634" rx="113" ry="18" fill="#c9bda9" />
      {[[700, 668], [736, 690], [800, 676], [842, 662], [772, 704], [820, 700], [716, 652]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r={i % 2 ? 4 : 3} fill="#7c6b54" />)}
      {/* Jug */}
      <path d="M1106 640c70-4 88 120 4 140" fill="none" stroke="#a84c25" strokeWidth="26" strokeLinecap="round" /><path d="M952 846c-34-60-40-130-16-190 12-30 14-60 8-92l-22-20h170l-10 34c-4 30 6 56 20 84 26 62 14 130-18 184Z" fill={`url(#${id}r)`} /><path d="M922 544h170l-8 26H944Z" fill="#6e2a13" />
      <path d="M938 706c56 18 116 18 170 0" stroke="#f3d3bd" strokeWidth="10" fill="none" /><path d="M936 734c60 18 120 18 174 0" stroke="#f3d3bd" strokeWidth="5" fill="none" />
      {/* Cup */}
      <path d="M96 744h150l-14 88c-2 10-10 14-20 14h-82c-10 0-18-4-20-14Z" fill={`url(#${id}b)`} /><ellipse cx="171" cy="744" rx="75" ry="13" fill="#0f1f52" /><path d="M246 764c48-6 50 56-8 54" fill="none" stroke="#2549b4" strokeWidth="13" />
    </Frame>
  );
}

const HOLDS = {
  jug: "M4 40C-6 8 30-12 70 0s64 2 90 22 22 62-14 74-40-6-74 2S12 74 4 40Z",
  sloper: "M0 60C0 18 44-8 92 2s84 34 76 76-60 46-104 40S0 100 0 60Z",
  pinch: "M22 4c24-12 48 6 52 36s18 70 2 100-50 22-60-8-18-110 6-128Z",
  crimp: "M0 22C10-2 70-6 112 4s40 34 4 40S-10 46 0 22Z",
};
/** A bouldering wall under evening lights. */
export function ClimbScene({ view }: SceneProps) {
  const id = useId();
  const hold = (shape: keyof typeof HOLDS, x: number, y: number, s: number, r: number, tone: "c" | "y" | "m") => (
    <g key={`${x}-${y}`} transform={`translate(${x} ${y}) rotate(${r}) scale(${s})`}>
      <path d={HOLDS[shape]} transform={`rotate(${-r}) translate(26 46) rotate(${r})`} fill="#170a45" opacity="0.5" />
      <path d={HOLDS[shape]} fill={`url(#${id}${tone})`} />
      <path d={HOLDS[shape]} fill="none" stroke="#fff" strokeOpacity="0.22" strokeWidth="3" />
      <circle cx={shape === "pinch" ? 46 : 82} cy={shape === "crimp" ? 22 : shape === "pinch" ? 72 : 50} r="8" fill="#170a45" opacity="0.55" />
    </g>
  );
  const tone = (name: string, light: string, mid: string, dark: string) => <radialGradient id={`${id}${name}`} cx="0.3" cy="0.2" r="1"><stop offset="0" stopColor={light} /><stop offset="0.5" stopColor={mid} /><stop offset="1" stopColor={dark} /></radialGradient>;
  return (
    <Frame view={view}>
      <defs>
        {tone("c", "#ff9c86", "#ff5136", "#b52510")}{tone("y", "#fff0a0", "#ffd02e", "#c48d00")}{tone("m", "#c9ffe9", "#4be0ae", "#138764")}
        <radialGradient id={`${id}l`} cx="0.32" cy="0.1" r="0.95"><stop offset="0" stopColor="#fff" stopOpacity="0.36" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></radialGradient>
        <pattern id={`${id}n`} width="78" height="78" patternUnits="userSpaceOnUse"><circle cx="39" cy="39" r="4" fill="#1d0d57" opacity="0.55" /></pattern>
        <filter id={`${id}f`} x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="16" /></filter>
      </defs>
      <rect width="1200" height="1200" fill="#5733cf" />
      <path d="M0 0h700L470 560 0 720Z" fill="#6a45e2" /><path d="M700 0h500v420L470 560Z" fill="#4a28b8" /><path d="M470 560 1200 420v780H640Z" fill="#5e39d6" /><path d="M0 720 470 560l170 640H0Z" fill="#3f20a3" />
      <rect width="1200" height="1200" fill={`url(#${id}n)`} /><rect width="1200" height="1200" fill={`url(#${id}l)`} />
      <g fill="#fff" opacity="0.34" filter={`url(#${id}f)`}><ellipse cx="420" cy="420" rx="86" ry="34" transform="rotate(-20 420 420)" /><ellipse cx="640" cy="700" rx="74" ry="30" /><ellipse cx="800" cy="290" rx="70" ry="28" transform="rotate(16 800 290)" /></g>
      {hold("crimp", 60, 520, 1, 12, "y")}{hold("sloper", 980, 500, 0.95, 30, "y")}{hold("pinch", 110, 100, 1, -28, "y")}{hold("jug", 860, 1010, 0.9, 6, "y")}
      {hold("crimp", 470, 110, 0.9, 20, "m")}{hold("pinch", 180, 1010, 0.85, 52, "m")}{hold("jug", 1010, 110, 0.85, -10, "m")}{hold("crimp", 520, 1080, 0.95, -20, "m")}
      {hold("jug", 300, 330, 1.2, -14, "c")}{hold("sloper", 730, 150, 1.25, 10, "c")}{hold("crimp", 300, 880, 1.15, -8, "c")}{hold("jug", 770, 800, 1.1, -16, "c")}{hold("pinch", 1040, 760, 1, 18, "c")}
      <g strokeLinecap="round" strokeLinejoin="round" fill="none" stroke="#170a45" strokeOpacity="0.42" transform="translate(40 56)">
        <path d="M506 492 400 478 366 372M620 470l108-112 62-156" strokeWidth="54" /><path d="M530 700 410 752l-34 124M600 702l138 10 74 108" strokeWidth="76" /><path d="M520 478c-6 92 0 154 20 214h64c30-70 40-150 34-222Z" fill="#170a45" fillOpacity="0.42" strokeWidth="26" /><circle cx="566" cy="392" r="62" fill="#170a45" fillOpacity="0.42" stroke="none" />
      </g>
      <g strokeLinecap="round" strokeLinejoin="round" fill="none">
        <path d="M540 700 416 752l-36 118" stroke="#17123a" strokeWidth="72" /><path d="M600 702l138 10 76 104" stroke="#221b52" strokeWidth="72" />
        <path d="M352 888l48 8" stroke="#ffd02e" strokeWidth="46" /><path d="M806 826l42 14" stroke="#ffd02e" strokeWidth="46" />
        <path d="M520 492 402 480 366 366" stroke="#c98058" strokeWidth="46" /><path d="M622 470l108-112 64-162" stroke="#d99169" strokeWidth="46" />
        <path d="M366 372l-2-20M792 204l8-22" stroke="#f6ece4" strokeWidth="50" />
        <path d="M514 470c-4 92 4 162 26 226h66c30-70 40-156 32-228-28-14-96-14-124 2Z" fill="#4be0ae" stroke="#4be0ae" strokeWidth="22" /><path d="M546 470c10 40 50 42 62-2" stroke="#2fb98b" strokeWidth="8" />
        <path d="M574 462v-34" stroke="#c98058" strokeWidth="40" /><circle cx="576" cy="388" r="54" fill="#c98058" /><path d="M520 384c-6-60 46-86 92-64 30 16 34 60 12 92-30 10-70-4-104-28Z" fill="#2a1410" /><circle cx="538" cy="318" r="30" fill="#2a1410" />
      </g>
    </Frame>
  );
}

/** A wheel in the repair stand. */
export function BikeScene({ view }: SceneProps) {
  const id = useId();
  const spokes = Array.from({ length: 32 }, (_, i) => {
    const a = (i * Math.PI) / 16, b = a + (i % 2 ? 0.95 : -0.95);
    return `M${(600 + Math.cos(b) * 46).toFixed(1)} ${(600 + Math.sin(b) * 46).toFixed(1)}L${(600 + Math.cos(a) * 408).toFixed(1)} ${(600 + Math.sin(a) * 408).toFixed(1)}`;
  }).join("");
  const teeth = Array.from({ length: 28 }, (_, i) => <rect key={i} x="594" y="472" width="12" height="20" rx="4" fill="#c9cfcd" transform={`rotate(${(i * 360) / 28} 600 600)`} />);
  return (
    <Frame view={view}>
      <defs>
        <linearGradient id={`${id}bg`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#1fa27a" /><stop offset="1" stopColor="#0a5c45" /></linearGradient>
        <linearGradient id={`${id}rim`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#f6f8f7" /><stop offset="0.5" stopColor="#8f9b97" /><stop offset="1" stopColor="#e6ebe9" /></linearGradient>
        <linearGradient id={`${id}tube`} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#ff8f5e" /><stop offset="0.4" stopColor="#ff6a2e" /><stop offset="1" stopColor="#b83a08" /></linearGradient>
        <radialGradient id={`${id}hub`} cx="0.35" cy="0.3" r="0.9"><stop offset="0" stopColor="#ffffff" /><stop offset="1" stopColor="#75807c" /></radialGradient>
      </defs>
      <rect width="1200" height="1200" fill={`url(#${id}bg)`} /><path d="M-50 820 1250 180v330L-50 1150Z" fill="#fff" opacity="0.08" />
      <g fill="none" stroke="#053527" opacity="0.4" transform="translate(44 58)"><circle cx="600" cy="600" r="454" strokeWidth="58" /><circle cx="600" cy="600" r="416" strokeWidth="18" /></g>
      <circle cx="600" cy="600" r="454" fill="none" stroke="#17201d" strokeWidth="58" /><circle cx="600" cy="600" r="470" fill="none" stroke="#35423d" strokeWidth="6" strokeDasharray="16 12" /><circle cx="600" cy="600" r="446" fill="none" stroke="#d8a15f" strokeWidth="14" />
      <circle cx="600" cy="600" r="414" fill="none" stroke={`url(#${id}rim)`} strokeWidth="26" /><circle cx="600" cy="600" r="400" fill="none" stroke="#5d6864" strokeWidth="3" />
      <path d={spokes} stroke="#eef3f1" strokeWidth="4" strokeLinecap="round" />
      <circle cx="600" cy="600" r="116" fill="none" stroke="#c9cfcd" strokeWidth="16" />{teeth}<circle cx="600" cy="600" r="84" fill="none" stroke="#9aa5a1" strokeWidth="14" strokeDasharray="10 6" /><circle cx="600" cy="600" r="56" fill={`url(#${id}hub)`} /><circle cx="600" cy="600" r="20" fill="#17201d" />
      <rect x="563" y="-60" width="40" height="640" rx="20" fill="#053527" opacity="0.35" transform="rotate(19 600 600) translate(34 20)" />
      <g transform="rotate(19 600 600)"><rect x="572" y="-90" width="56" height="672" rx="26" fill={`url(#${id}tube)`} /><rect x="572" y="70" width="56" height="14" fill="#fff" opacity="0.85" /><rect x="572" y="96" width="56" height="6" fill="#fff" opacity="0.85" /><circle cx="600" cy="586" r="32" fill="#22302b" /><circle cx="600" cy="586" r="15" fill="#c9cfcd" /></g>
    </Frame>
  );
}
