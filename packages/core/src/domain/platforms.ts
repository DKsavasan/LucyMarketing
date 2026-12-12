import { z } from "zod";

/** Ad platforms the app ships connectors for. Everything else about a platform is data (platform_catalog, platform_rules, metric_map). */
export const PLATFORMS = ["meta", "tiktok", "snapchat", "reddit", "x"] as const;
export const Platform = z.enum(PLATFORMS);
export type Platform = z.infer<typeof Platform>;

export const AdsMode = z.enum(["demo", "live"]);
export type AdsMode = z.infer<typeof AdsMode>;

export const GOALS = ["awareness", "traffic", "sales", "leads", "app_installs"] as const;
export const Goal = z.enum(GOALS);
export type Goal = z.infer<typeof Goal>;

/** The three levels every ad platform uses. */
export const EntityLevel = z.enum(["campaign", "group", "ad"]);
export type EntityLevel = z.infer<typeof EntityLevel>;

/** Plain-language status the app shows on top of each platform's own words. */
export const PlainStatus = z.enum(["created", "submitted", "in_review", "live", "learning", "paused", "rejected", "ended", "error"]);
export type PlainStatus = z.infer<typeof PlainStatus>;

export const AdFormat = z.enum(["image", "carousel", "video", "text"]);
export type AdFormat = z.infer<typeof AdFormat>;

export const AspectRatio = z.enum(["9:16", "4:5", "1:1", "1.91:1", "16:9"]);
export type AspectRatio = z.infer<typeof AspectRatio>;

export const ASPECT_PIXELS: Record<AspectRatio, { width: number; height: number }> = {
  "9:16": { width: 1080, height: 1920 },
  "4:5": { width: 1080, height: 1350 },
  "1:1": { width: 1080, height: 1080 },
  "1.91:1": { width: 1200, height: 628 },
  "16:9": { width: 1920, height: 1080 },
};
