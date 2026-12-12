import type { AspectRatio, Platform } from "@marketone/core";

/** Story order. Every scene is one file in src/scenes and one address: index.html#plan */
export const SCENES = ["signup", "website", "market", "connect", "brief", "plan", "making", "ads", "publish", "results", "learn"] as const;
export type SceneId = (typeof SCENES)[number];

export interface Product { id: string; name: string; detail: string; price: string; was?: string; photo: string }
export interface Fact { text: string; source: string; kind: "price" | "review" | "returns" | "delivery" | "spec" | "service" }
export interface Phrase { text: string; from: string; kind: "wants" | "worries" | "moment" }
export interface Persona { id: string; name: string; why: string; chosen?: boolean }
export interface Competitor { name: string; says: string; gap: string }
export interface PlanPlatform { platform: Platform; daily: number; reason: string; formats: string[]; goal: string }

export interface Ad {
  id: string; platform: Platform; concept: "tonight" | "small-room" | "not-flimsy"; aspect: AspectRatio; placement: "feed" | "story";
  kind: "image" | "video"; src: string; poster?: string; alt: string;
  headline: string; body: string; button: string;
  /** Simulated audience, 0 to 100 */
  score: number; picked: boolean;
}
export interface Quote { adId: string; person: string; text: string; tone: "good" | "warn" | "bad"; reaction: string; moment?: string }
export interface Day { date: string; platform: Platform; spend: number; impressions: number; clicks: number; sales: number; revenue: number }
