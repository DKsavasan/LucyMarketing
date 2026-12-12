import type { AspectRatio, EntityLevel, PlainStatus } from "@marketone/core";
import type { Phase, PlatformConfig } from "../base/index.ts";

/** X Ads API 12. Campaign calls take form or query parameters; cards and targeting batches take JSON. */
export const config: PlatformConfig = {
  platform: "x",
  apiVersion: "12",
  baseUrl: "https://ads-api.x.com/12",
  apiHosts: ["ads-api.x.com", "ads-api-sandbox.x.com", "api.x.com", "upload.x.com", "upload.twitter.com"],
  scopes: ["ads.read", "ads.write", "media.write", "offline.access"],
  // An access token lasts two hours. The refresh token behind it is replaced on every use.
  tokenLastsDays: 2 / 24,
  connectionLastsDays: null,
  correctionWindowDays: 14,
  defaultAttribution: "30d_click_1d_view",
  // X counts 250 reads and 250 reports per 15 minutes, which is what report_limits holds live pulls to. The demo plays weeks
  // in minutes, so waiting out a window of that length would freeze it. It gets the same number per minute instead.
  rateLimits: { write: { calls: 300, perMs: 60_000 }, read: { calls: 250, perMs: 60_000 }, report: { calls: 250, perMs: 60_000 } },
  reportPageSize: null,
  zeroWhenAbsent: [],
  errors: {
    INVALID_PARAMETER: { plain: "X did not accept one of the settings in this step.", retryable: false, userAction: "fix_ad" },
    MISSING_PARAMETER: { plain: "X needs one more setting for this step.", retryable: false, userAction: "fix_ad" },
    EXCLUSIVE_PARAMETERS: { plain: "X does not allow two of the settings in this step together.", retryable: false, userAction: "fix_ad" },
    FUNDING_INSTRUMENT_NOT_FOUND: { plain: "X has no working payment method for this account. Add a card in X Ads.", retryable: false, userAction: "fix_account" },
    FEATURE_NOT_AVAILABLE: { plain: "X has not switched this on for the ad account.", retryable: false, userAction: "fix_account" },
    DUPLICATE_TWEET: { plain: "This account already has a post with exactly these words. Change the text.", retryable: false, userAction: "fix_ad" },
    UNAUTHORIZED_ACCESS: { plain: "X no longer accepts the saved sign-in. Reconnect the account.", retryable: false, userAction: "reconnect" },
    UNAUTHORIZED_CLIENT_APPLICATION: { plain: "The connected person does not have permission to run ads on this account.", retryable: false, userAction: "reconnect" },
    TOO_MANY_REQUESTS: { plain: "X is asking us to slow down. Trying again shortly should work.", retryable: true, userAction: "retry" },
    media: { plain: "X could not process this picture or video. Try another file.", retryable: false, userAction: "fix_ad" },
    CANNOT_EDIT: { plain: "X does not allow changes to an ad once it exists. Make a new ad instead.", retryable: false, userAction: null },
    default: { plain: "X could not complete this step.", retryable: true, userAction: "retry" },
  },
};
export const MEDIA_URL = "https://api.x.com/2/media/upload";
/** A video goes up in parts, each 5 MB at most. */
export const PART_BYTES = 5_000_000;

/** One report call covers this many objects and days. Only a background job can split results, and for longer. */
export const REPORT_IDS = 20;
export const REPORT_DAYS = { day: 7, breakdown: 45 };

/** The app checks these earlier against platform_rules; here they decide what the demo refuses. A link always counts as 23 characters. */
export const LIMITS = { name: 255, shortName: 80, text: 280, linkInText: 23, title: 70, frames: [2, 6] as const };
export const IMAGE_ASPECTS: readonly AspectRatio[] = ["1:1", "1.91:1"];
export const VIDEO_ASPECTS: readonly AspectRatio[] = ["1:1", "16:9"];

/** Only app ads have a button on X. */
export const APP_BUTTONS = ["INSTALL", "OPEN", "PLAY", "SHOP", "BOOK", "ORDER", "CONNECT"];
export const BUTTON_ALIASES: Readonly<Record<string, string>> = {
  INSTALL_NOW: "INSTALL", INSTALL_APP: "INSTALL", DOWNLOAD: "INSTALL", DOWNLOAD_NOW: "INSTALL", GET_APP: "INSTALL", USE_APP: "OPEN", OPEN_APP: "OPEN", OPEN_LINK: "OPEN", PLAY_GAME: "PLAY", PLAY_NOW: "PLAY", SHOP_NOW: "SHOP", BUY_NOW: "SHOP",
  BOOK_NOW: "BOOK", BOOK_TRAVEL: "BOOK", RESERVE_NOW: "BOOK", ORDER_NOW: "ORDER", CONTACT_US: "CONNECT",
};
/** An ad group holds exactly one of these. 65 stands for no upper end. */
export const AGE_BRACKETS: readonly (readonly [number, number])[] = [
  [18, 34], [18, 49], [18, 54], [18, 65], [21, 34], [21, 49], [21, 54], [21, 65], [25, 49], [25, 54], [25, 65], [35, 49], [35, 54], [35, 65], [50, 65], [13, 24], [13, 34], [13, 49], [13, 54], [13, 65],
];

export const OBJECT: Record<EntityLevel, { path: string; entity: string; ids: string }> = {
  campaign: { path: "campaigns", entity: "CAMPAIGN", ids: "campaign_ids" }, group: { path: "line_items", entity: "LINE_ITEM", ids: "line_item_ids" }, ad: { path: "promoted_tweets", entity: "PROMOTED_TWEET", ids: "promoted_tweet_ids" },
};

/** The words that decide where an object stands, strongest first. X has no word for learning, so a learning ad reads as live. */
export const PLAIN: Readonly<Record<string, PlainStatus>> = {
  REJECTED: "rejected", EXPIRED: "ended", FUNDING_PROBLEM: "error", PAUSED: "paused", PAUSED_BY_ADVERTISER: "paused", UNDER_REVIEW: "in_review", RUNNING: "live", INCOMPLETE: "submitted", UNKNOWN: "submitted",
};

/** What X says about a campaign or ad group. Review happens on the posts, so until one is through, the rest only counts as incomplete. */
export const PARENT_WORDS: Record<Phase, { entity_status: string; effective_status: string; servable: boolean; reasons_not_servable: string[] }> = (() => {
  const off = (entity_status: string, effective_status: string, reason: string) => ({ entity_status, effective_status, servable: false, reasons_not_servable: [reason] });
  const on = { entity_status: "ACTIVE", effective_status: "RUNNING", servable: true, reasons_not_servable: [] };
  const waiting = off("ACTIVE", "UNKNOWN", "INCOMPLETE");
  return { paused: off("PAUSED", "PAUSED", "PAUSED_BY_ADVERTISER"), submitted: waiting, in_review: waiting, rejected: waiting, learning: on, live: on, ended: off("ACTIVE", "EXPIRED", "EXPIRED") };
})();
export const POST_WORDS: Record<Phase, { entity_status: string; approval_status: string; reasons_not_servable?: string[] }> = {
  paused: { entity_status: "PAUSED", approval_status: "ACCEPTED" }, submitted: { entity_status: "ACTIVE", approval_status: "UNKNOWN" }, in_review: { entity_status: "ACTIVE", approval_status: "UNDER_REVIEW" },
  learning: { entity_status: "ACTIVE", approval_status: "ACCEPTED" }, live: { entity_status: "ACTIVE", approval_status: "ACCEPTED" }, rejected: { entity_status: "ACTIVE", approval_status: "REJECTED" },
  ended: { entity_status: "ACTIVE", approval_status: "ACCEPTED", reasons_not_servable: ["EXPIRED"] },
};
