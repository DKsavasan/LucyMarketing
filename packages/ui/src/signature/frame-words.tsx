import type { AspectRatio } from "@marketone/core";
import { cn } from "../lib/cn.ts";

/** How wide the letters are in each shape. `tall` is height over width, `em` the width of an "o" at that stretch, `most` the largest size in hundredths of the frame's width. */
const SHAPE_TYPE: Record<AspectRatio, { stretch: number; em: number; tall: number; most: number }> = {
  "9:16": { stretch: 80, em: 0.48, tall: 1.778, most: 23 },
  "4:5": { stretch: 90, em: 0.53, tall: 1.25, most: 19 },
  "1:1": { stretch: 100, em: 0.58, tall: 1, most: 17 },
  "16:9": { stretch: 118, em: 0.69, tall: 0.562, most: 12.5 },
  "1.91:1": { stretch: 125, em: 0.73, tall: 0.524, most: 12 },
};
const PAD = 7, LEADING = 1.05, MAX_LINES = 6, SMALLEST = 4;

/** Letters against an "o", measured in Archivo and rounded up, so real lines are never longer than these. */
const letter = (c: string) => (/[iljI.,:;'’‘!|()-]/.test(c) ? 0.56 : /[tfr"“”]/.test(c) ? 0.64 : /[mMwW%@–—…]/.test(c) ? (/[mwM]/.test(c) ? 1.56 : 1.68) : /[\p{Lu}&]/u.test(c) ? 1.34 : /[\u0000-\u024f$€£]/.test(c) ? 1.06 : 1.4);
const SPACE = 0.42;
const width = (word: string) => [...word].reduce((n, c) => n + letter(c), 0);

/** As large as the words allow: short ones shout, the longest word fits across, and the whole text fits in six lines. Worked out without measuring the page, so the server and the browser agree. */
export function frameWordSize(text: string, aspect: AspectRatio): number {
  const { em, tall, most } = SHAPE_TYPE[aspect], words = text.trim().split(/\s+/).map(width);
  const across = 100 - PAD * 2, down = tall * 100 - PAD * 2;
  for (let size = most; size > SMALLEST; size -= 0.5) {
    const fit = across / (size * em);
    if (words.some((w) => w > fit)) continue;
    let lines = 1, used = 0;
    for (const w of words) {
      if (used && used + SPACE + w > fit) { lines++; used = w; } else used += (used ? SPACE : 0) + w;
    }
    if (lines <= MAX_LINES && lines * size * LEADING <= down) return size;
  }
  return SMALLEST;
}

export interface FrameWordsProps {
  children: string;
  /** The shape of the frame it stands in. The letters take that shape's width. */
  aspect: AspectRatio;
  /** Ground and text colour, for example "bg-accent text-on-accent". Soft brand colour when left out. */
  className?: string;
  /** Set when the same words are already on the page. */
  "aria-hidden"?: boolean;
}

/** Words set like a poster in an ad's shape, bottom left. Fills its frame: use it as a LineupFrame's `element`, or in any positioned box. */
export function FrameWords({ children, aspect, className, "aria-hidden": hidden }: FrameWordsProps) {
  return (
    <span aria-hidden={hidden} className={cn("@container absolute inset-0 block overflow-hidden bg-accent-soft text-accent-ink", className)}>
      <span className="absolute inset-0 flex flex-col justify-end p-[7cqw] text-left">
        <span
          className="-mb-[0.1em] line-clamp-6 text-balance pb-[0.1em] font-[660] tracking-[-0.025em] [overflow-wrap:anywhere]"
          style={{ fontSize: `${frameWordSize(children, aspect)}cqw`, lineHeight: LEADING, fontStretch: `${SHAPE_TYPE[aspect].stretch}%` }}
        >
          {children}
        </span>
      </span>
    </span>
  );
}
