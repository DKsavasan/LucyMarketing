import type { Platform } from "@marketone/core";
import { Rng } from "./rng.ts";
import type { SimPhase } from "./types.ts";

export interface ReviewReason {
  code: string;
  /** What the platform says, in plain words. */
  text: string;
  /** Dot path of the part of the ad it is about, one of core's RULE_FIELDS. */
  field: string;
}
/** Things reviewers on each platform commonly send ads back for. Pass `reasons` to use your own. */
export const REVIEW_REASONS: Record<Platform, ReviewReason[]> = {
  meta: [
    { code: "personal_attributes", text: "The text seems to describe the person seeing the ad. Talk about the product instead.", field: "copy.body" },
    { code: "landing_page", text: "The page the ad leads to did not match what the ad says.", field: "ad.link" },
    { code: "low_quality", text: "The image has too much text on it or looks unclear.", field: "media.image" },
  ],
  tiktok: [
    { code: "ad_text_symbols", text: "The ad text uses symbols or capital letters in a way that is not allowed.", field: "copy.body" },
    { code: "landing_page_mismatch", text: "The product on the page does not match the product in the ad.", field: "ad.link" },
    { code: "video_quality", text: "The video is blurry or parts of it are cut off.", field: "media.video" },
  ],
  snapchat: [
    { code: "brand_name_missing", text: "The ad has to show clearly who is paying for it.", field: "copy.brandName" },
    { code: "safe_zone", text: "Important text sits where the app's own buttons cover it.", field: "media.image" },
    { code: "offer_unclear", text: "The offer in the headline is missing its terms on the page.", field: "copy.headline" },
  ],
  reddit: [
    { code: "headline_style", text: "The headline uses capital letters or punctuation in a way that is not allowed.", field: "copy.headline" },
    { code: "destination_url", text: "The page the ad leads to did not load for the reviewer.", field: "ad.link" },
    { code: "misleading_headline", text: "The headline promises something the page does not show.", field: "copy.headline" },
  ],
  x: [
    { code: "destination_content", text: "The page the ad leads to did not load for the reviewer.", field: "ad.link" },
    { code: "unclear_claim", text: "The text makes a claim without saying where it comes from.", field: "copy.body" },
    { code: "media_quality", text: "The image is too small or unclear on a phone.", field: "media.image" },
  ],
};

export interface ReviewEvent {
  adId: string;
  phase: Extract<SimPhase, "submitted" | "in_review" | "learning" | "live" | "rejected">;
  /** Real milliseconds after the launch. */
  realMs: number;
  /** The same moment on the demo clock, in simulated milliseconds after the launch. */
  simMs: number;
  reason: ReviewReason | null;
}
export interface ReviewTimeline {
  /** Every ad's events, in time order. Feed `simMs` into SimAdInput.timeline. */
  ads: Record<string, ReviewEvent[]>;
  events: ReviewEvent[];
  /** Real milliseconds until the last ad is decided. Always under 20 seconds. */
  doneRealMs: number;
}
export interface ReviewInput {
  platform: Platform; adIds: string[]; seed: number | string;
  rejectAdIds?: string[];
  /** Simulated seconds per real second: demo_settings.clock_speed. Reviews take the same real time at any speed. */
  speed: number;
  reasons?: readonly ReviewReason[];
}

/** How each ad moves from submitted to a decision. Platforms take different times, and ads of one launch finish a little apart. */
export function reviewTimeline(i: ReviewInput): ReviewTimeline {
  const speed = Math.max(0.001, i.speed), rejected = new Set(i.rejectAdIds ?? []);
  const reasons = i.reasons?.length ? i.reasons : REVIEW_REASONS[i.platform];
  const pace = Rng.of("review", i.seed, i.platform);
  const received = pace.between(500, 1500), decided = pace.between(5200, 9000);
  const ads: Record<string, ReviewEvent[]> = {};
  for (const [n, adId] of i.adIds.entries()) {
    const rng = Rng.of("review", i.seed, i.platform, n);
    const at = (phase: ReviewEvent["phase"], realMs: number, reason: ReviewReason | null = null): ReviewEvent => ({ adId, phase, realMs: Math.round(realMs), simMs: Math.round(Math.round(realMs) * speed), reason });
    const inReview = received + rng.between(0, 900), verdict = decided + rng.between(0, 2600);
    const start = [at("submitted", 0), at("in_review", inReview)];
    ads[adId] = rejected.has(adId) ? [...start, at("rejected", verdict, rng.pick(reasons))] : [...start, at("learning", verdict), at("live", verdict + rng.between(1800, 5200))];
  }
  const events = Object.values(ads).flat().sort((a, b) => a.realMs - b.realMs);
  return { ads, events, doneRealMs: events.at(-1)?.realMs ?? 0 };
}
