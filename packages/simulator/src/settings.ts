import type { AdFormat, Goal, Platform } from "@marketone/core";

export interface Share { value: string; share: number }

/**
 * The shape of the pretend world: how strongly things move, never what an ad costs. Costs and rates come from the benchmarks
 * table. None of these are claims about a platform, and every one can be overridden per call.
 */
export interface SimSettings {
  /** Share of a day's delivery per local hour; only the proportions matter. */
  hourSpend: number[];
  /** Conversion rate by local hour and by weekday (Sunday first) against the average. */
  hourConversion: number[];
  weekdayConversion: number[];
  weekdayCost: number[];
  pacing: { average: number; spread: number; max: number };
  learning: { resultsPerWeek: number; extraCost: number; lostClicks: number; lostConversions: number; noise: number; settleDays: number; settleTo: number; resetOnBudgetChange: number };
  newAccount: { weakerBy: number; settleDays: number };
  /** Benchmarks average good and bad weeks together, so a settled month runs slightly better than them and a first week worse. */
  settled: { cost: number; conversion: number };
  noise: { day: number; hour: number; market: number };
  quality: { click: number; conversion: number; cost: number; hook: number; auction: number };
  /** Most ads tire once a small audience has seen them often. A few wear out early even with a large one. */
  fatigue: { fromFrequency: number; perPoint: number; spread: number; fast: { chance: number; fromFrequency: number; perPoint: number } };
  saturation: { extraCost: number; slowsAbove: number };
  /** Frequency after 30 days when the benchmarks have none. */
  usualFrequency: number;
  /** Share of claimed results that come from people who only saw the ad. */
  viewShare: Partial<Record<Goal, number>>;
  /** How late results arrive, in hours, read off a curve from 0 to 1. Goals scale it. */
  lateness: { curve: [share: number, hours: number][]; scale: Partial<Record<Goal, number>> };
  landing: { arrives: [number, number]; leakChance: number; leakArrives: number; leakConverts: number };
  cartsPerSale: number;
  orderSpread: number;
  opening: { weakChance: number; weakFactor: number };
  video: { seconds: number; starts: number; shortSeconds: Partial<Record<Platform, number>>; hook: number; completion: number };
  /** Reactions per impression as a multiple of the click rate. */
  engagement: { likes: number; comments: number; shares: number; saves: number; follows: number; otherClicks: number };
  standout: { chance: number; communityChance: number; converts: number; clicks: number };
  site: { visitsTracked: number; resultsKept: number };
  ages: Share[];
  genders: Share[];
  devices: Share[];
  placements: Partial<Record<Platform, Share[]>>;
  /** Regions per country, used when the audience names no cities. */
  regions: Record<string, Share[]>;
  bestFormats: Record<Platform, AdFormat[]>;
}

const s = (o: Record<string, number>): Share[] => Object.entries(o).map(([value, share]) => ({ value, share }));

export const DEFAULT_SETTINGS: SimSettings = {
  hourSpend: [2.2, 1.4, 0.9, 0.7, 0.7, 1.1, 2.1, 3.3, 4.1, 4.4, 4.5, 4.7, 5.1, 4.9, 4.6, 4.6, 4.9, 5.4, 6.2, 7.1, 7.7, 7.4, 5.9, 3.9],
  hourConversion: [0.82, 0.72, 0.66, 0.62, 0.64, 0.74, 0.86, 0.94, 1.0, 1.04, 1.07, 1.06, 1.05, 1.02, 1.0, 1.0, 1.0, 1.0, 1.03, 1.08, 1.12, 1.1, 1.02, 0.92],
  weekdayConversion: [1.08, 1.04, 1.0, 0.98, 0.97, 0.94, 0.99],
  weekdayCost: [1.03, 0.96, 0.97, 0.98, 1.0, 1.03, 1.03],
  pacing: { average: 0.985, spread: 0.06, max: 1.2 },
  learning: { resultsPerWeek: 50, extraCost: 0.3, lostClicks: 0.12, lostConversions: 0.15, noise: 0.3, settleDays: 7, settleTo: 0.7, resetOnBudgetChange: 0.5 },
  newAccount: { weakerBy: 0.3, settleDays: 2.5 },
  settled: { cost: 0.965, conversion: 1.045 },
  noise: { day: 0.1, hour: 0.16, market: 0.07 },
  quality: { click: 0.3, conversion: 0.2, cost: 0.06, hook: 0.14, auction: 0.55 },
  fatigue: { fromFrequency: 1.7, perPoint: 0.14, spread: 0.35, fast: { chance: 0.14, fromFrequency: 1.1, perPoint: 1 } },
  saturation: { extraCost: 1.1, slowsAbove: 0.65 },
  usualFrequency: 2.2,
  viewShare: { sales: 0.2, leads: 0.14, app_installs: 0.22 },
  lateness: { curve: [[0, 0], [0.58, 1], [0.72, 6], [0.82, 24], [0.885, 48], [0.925, 72], [0.955, 96], [0.975, 120], [0.99, 144], [1, 167]], scale: { leads: 0.7, app_installs: 0.45 } },
  landing: { arrives: [0.76, 0.88], leakChance: 0.14, leakArrives: 0.62, leakConverts: 0.55 },
  cartsPerSale: 3.4,
  orderSpread: 0.42,
  opening: { weakChance: 0.15, weakFactor: 0.52 },
  video: { seconds: 15, starts: 0.95, shortSeconds: { reddit: 3, x: 3 }, hook: 0.3, completion: 0.12 },
  engagement: { likes: 0.9, comments: 0.07, shares: 0.09, saves: 0.1, follows: 0.03, otherClicks: 0.38 },
  standout: { chance: 0.5, communityChance: 0.45, converts: 2.1, clicks: 1.2 },
  site: { visitsTracked: 0.93, resultsKept: 0.78 },
  ages: s({ "13-17": 0.05, "18-24": 0.2, "25-34": 0.27, "35-44": 0.2, "45-54": 0.14, "55-64": 0.09, "65+": 0.05 }),
  genders: s({ female: 0.5, male: 0.475, unknown: 0.025 }),
  devices: s({ ios: 0.46, android: 0.43, desktop: 0.11 }),
  placements: {
    meta: s({ feed: 0.42, stories: 0.23, reels: 0.28, marketplace: 0.07 }),
    tiktok: s({ feed: 0.86, search: 0.14 }),
    snapchat: s({ stories: 0.48, spotlight: 0.34, discover: 0.18 }),
    reddit: s({ feed: 0.7, comments: 0.3 }),
    x: s({ timeline: 0.64, replies: 0.2, search: 0.16 }),
  },
  regions: {
    US: s({ California: 0.117, Texas: 0.091, Florida: 0.068, "New York": 0.058, Pennsylvania: 0.039, Illinois: 0.037, Ohio: 0.035, Georgia: 0.033, "Other regions": 0.522 }),
    GB: s({ England: 0.845, Scotland: 0.08, Wales: 0.046, "Northern Ireland": 0.029 }),
    CA: s({ Ontario: 0.39, Quebec: 0.22, "British Columbia": 0.137, Alberta: 0.118, "Other regions": 0.135 }),
    AU: s({ "New South Wales": 0.312, Victoria: 0.256, Queensland: 0.205, "Western Australia": 0.11, "Other regions": 0.117 }),
    DE: s({ "North Rhine-Westphalia": 0.215, Bavaria: 0.159, "Baden-Württemberg": 0.134, "Lower Saxony": 0.096, Hesse: 0.076, Berlin: 0.045, "Other regions": 0.275 }),
    FR: s({ "Île-de-France": 0.182, "Auvergne-Rhône-Alpes": 0.121, "Occitanie": 0.09, "Nouvelle-Aquitaine": 0.09, "Hauts-de-France": 0.088, "Other regions": 0.429 }),
    TR: s({ Istanbul: 0.183, Ankara: 0.068, Izmir: 0.052, Bursa: 0.038, Antalya: 0.032, "Other regions": 0.627 }),
  },
  bestFormats: { meta: ["image", "carousel", "video"], tiktok: ["video"], snapchat: ["video", "image"], reddit: ["image", "text", "video"], x: ["image", "video", "text"] },
};

export type SettingsOverride = { [K in keyof SimSettings]?: SimSettings[K] extends unknown[] ? SimSettings[K] : Partial<SimSettings[K]> };
export function settingsWith(over: SettingsOverride | undefined): SimSettings {
  if (!over) return DEFAULT_SETTINGS;
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const [key, value] of Object.entries(over)) {
    const base = out[key];
    out[key] = value && typeof value === "object" && !Array.isArray(value) && base && typeof base === "object" ? { ...base, ...value } : value ?? base;
  }
  return out as unknown as SimSettings;
}
