import { ASPECT_PIXELS, AspectRatio, type AdFormat, type Platform } from "@marketone/core";
import type { Row } from "@marketone/core/db";
import type { GenContext } from "./context.ts";

const RATIO = Object.fromEntries(Object.entries(ASPECT_PIXELS).map(([k, v]) => [k, v.width / v.height])) as Record<AspectRatio, number>;
/** Share of a picture that survives a crop from one shape to another. */
export const kept = (from: AspectRatio, to: AspectRatio): number => Math.min(RATIO[from], RATIO[to]) / Math.max(RATIO[from], RATIO[to]);

export interface AssetPlan {
  images: { aspect: AspectRatio; platforms: Platform[] }[]; videos: { aspect: AspectRatio; platforms: Platform[] }[];
  /** Shapes worth paying an image model for; every other shape is cropped from one of these. The first is made first. */
  masters: AspectRatio[];
}

const BY_FEED: Record<string, AspectRatio> = { vertical_video: "9:16", story: "9:16", feed: "4:5", thread: "1.91:1" };

/** The shape a platform likes best for a format, from its rules. */
export function shapeFor(ctx: Pick<GenContext, "rules" | "platformRows">, platform: Platform, format: AdFormat): AspectRatio {
  const rules = (ctx.rules[platform] ?? []).filter((r) => r.kind === "aspect" && r.field === "media.aspect");
  const formatsOf = (r: (typeof rules)[number]) => (Array.isArray(r.params.formats) ? (r.params.formats as string[]) : typeof r.params.format === "string" ? [r.params.format] : null);
  const named = rules.find((r) => formatsOf(r)?.includes(format)) ?? rules.find((r) => formatsOf(r) === null && r.ruleKey.includes(format)) ?? rules.find((r) => formatsOf(r) === null);
  const preferred = AspectRatio.safeParse(named?.params.preferred);
  if (preferred.success) return preferred.data;
  return BY_FEED[ctx.platformRows.find((p) => p.key === platform)?.feed_style ?? "feed"] ?? "1:1";
}

/** Platforms that can run an ad of this format in this campaign. */
export const platformsFor = (ctx: Pick<GenContext, "platforms" | "platformFormats">, format: AdFormat): Platform[] => ctx.platforms.filter((p) => ctx.platformFormats[p]?.includes(format) ?? false);

export function assetPlan(ctx: Pick<GenContext, "rules" | "platformRows" | "platforms" | "platformFormats" | "settings">, format: AdFormat): AssetPlan {
  const platforms = platformsFor(ctx, format);
  const group = (f: AdFormat) => {
    const by = new Map<AspectRatio, Platform[]>();
    for (const p of platforms.length ? platforms : ctx.platforms) { const a = shapeFor(ctx, p, f); by.set(a, [...(by.get(a) ?? []), p]); }
    return [...by].map(([aspect, list]) => ({ aspect, platforms: list }));
  };
  if (format === "text") return { images: [], videos: [], masters: [] };
  const main = group(format);
  // A video ad also needs its still: it shows first, opens the film and stands in if the film fails
  return { images: main, videos: format === "video" ? main : [], masters: pickMasters(main.map((m) => m.aspect), ctx.settings.cropKeep) };
}

/** Fewest pictures that still give every shape a crop worth keeping. */
export function pickMasters(needed: AspectRatio[], minKept: number): AspectRatio[] {
  const open = new Set(needed);
  const out: AspectRatio[] = [];
  while (open.size) {
    const options = AspectRatio.options.filter((a) => a !== "1.91:1").map((a) => {
      const covers = [...open].filter((n) => a === n || kept(a, n) >= minKept);
      return { a, covers, worst: Math.min(...covers.map((n) => kept(a, n))), exact: open.has(a) };
    }).filter((o) => o.covers.length);
    const best = options.sort((x, y) => y.covers.length - x.covers.length || Number(y.exact) - Number(x.exact) || y.worst - x.worst)[0];
    if (!best) break;
    out.push(best.a);
    for (const c of best.covers) open.delete(c);
  }
  return out;
}

export function nearestMaster(available: Row<"assets">[], aspect: AspectRatio): Row<"assets"> | null {
  return [...available].sort((a, b) => kept((b.aspect ?? "1:1") as AspectRatio, aspect) - kept((a.aspect ?? "1:1") as AspectRatio, aspect))[0] ?? null;
}
