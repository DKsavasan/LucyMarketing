import type { AspectRatio, EntityLevel, PlainStatus } from "@marketone/core";
import type { Phase, PlatformConfig } from "../base/index.ts";

/** Ads API v3. Every body is checked in the tests against Reddit's own spec, docs/api/reddit-ads-v3-openapi.json. */
export const config: PlatformConfig = {
  platform: "reddit",
  apiVersion: "v3",
  baseUrl: "https://ads-api.reddit.com/api/v3",
  // www.reddit.com only answers the sign-in and token calls.
  apiHosts: ["ads-api.reddit.com", "www.reddit.com"],
  scopes: ["adsread", "adsedit"],
  // An access token lasts a day. The refresh token behind it does not run out.
  tokenLastsDays: 1,
  connectionLastsDays: null,
  correctionWindowDays: 7,
  defaultAttribution: "28d_click_1d_view",
  rateLimits: { write: { calls: 200, perMs: 60_000 }, read: { calls: 400, perMs: 60_000 }, report: { calls: 60, perMs: 60_000 } },
  reportPageSize: 1_000,
  zeroWhenAbsent: [],
  errors: {
    "400": { plain: "Reddit did not accept one of the settings in this step.", retryable: false, userAction: "fix_ad" },
    "401": { plain: "Reddit no longer accepts the saved sign-in. Reconnect the account.", retryable: false, userAction: "reconnect" },
    "403": { plain: "The connected person does not have permission to run ads on this account.", retryable: false, userAction: "reconnect" },
    "404": { plain: "Reddit could not find this ad. It may have been deleted in Reddit Ads Manager.", retryable: false, userAction: "fix_ad" },
    "429": { plain: "Reddit is asking us to slow down. Trying again shortly should work.", retryable: true, userAction: "retry" },
    post: { plain: "Reddit could not turn this ad into a post. Check its picture, video and link.", retryable: false, userAction: "fix_ad" },
    default: { plain: "Reddit could not complete this step.", retryable: true, userAction: "retry" },
  },
};

/** One report covers at most this many days. */
export const REPORT_DAYS = { day: 90, hour: 7, breakdown: 30 };
/** The app checks these earlier against platform_rules; here they decide what the demo refuses. */
export const LIMITS = { nameMin: 3, name: 500, headline: 300, body: 40_000, caption: 180, link: 5_000 };
export const ASPECTS: readonly AspectRatio[] = ["4:5", "1:1", "1.91:1", "16:9", "9:16"];

/** The button words exactly as Reddit spells them. */
export const BUTTONS = [
  "Apply Now", "Book Now", "Buy Tickets", "Contact Us", "Donate Now", "Download", "Get a Quote", "Get Directions", "Get Showtimes", "Install", "Learn More", "Listen Now", "Order Now", "Play Now", "Pre-order Now", "Read More", "Remind Me",
  "See Menu", "Shop Now", "Sign Up", "Subscribe", "View More", "Visit Store", "Watch Now",
] as const;
export const BUTTON_ALIASES: Readonly<Record<string, string>> = {
  MORE: "LEARN_MORE", SEE_MORE: "VIEW_MORE", BUY_NOW: "SHOP_NOW", SHOP: "SHOP_NOW", GET_OFFER: "SHOP_NOW", ORDER: "ORDER_NOW", BOOK: "BOOK_NOW", RESERVE_NOW: "BOOK_NOW", GET_TICKETS: "BUY_TICKETS", GET_QUOTE: "GET_A_QUOTE", REQUEST_QUOTE: "GET_A_QUOTE",
  REGISTER: "SIGN_UP", JOIN_NOW: "SIGN_UP", GET_STARTED: "SIGN_UP", CONTACT: "CONTACT_US", PREORDER_NOW: "PRE_ORDER_NOW", READ: "READ_MORE", WATCH: "WATCH_NOW", WATCH_MORE: "WATCH_NOW", LISTEN: "LISTEN_NOW", PLAY: "PLAY_NOW", PLAY_GAME: "PLAY_NOW",
  DONATE: "DONATE_NOW", VIEW_MENU: "SEE_MENU", SHOWTIMES: "GET_SHOWTIMES", INSTALL_NOW: "INSTALL", INSTALL_APP: "INSTALL", DOWNLOAD_NOW: "DOWNLOAD", USE_APP: "INSTALL", DIRECTIONS: "GET_DIRECTIONS",
};
/** The languages an ad group can ask for. Any other one would be refused, so it is left out. */
export const LANGUAGES: ReadonlySet<string> = new Set(["AR", "CS", "DA", "DE", "EL", "EN", "ES", "FI", "FR", "HU", "IT", "JA", "KO", "NL", "NO", "PL", "PT", "RO", "SV", "VI", "ZH"]);

/** effective_status to the app's plain words. Reddit has no word for learning, so a learning ad reads as live. */
export const PLAIN: Readonly<Record<string, PlainStatus>> = {
  ACTIVE: "live", PAUSED: "paused", CAMPAIGN_PAUSED: "paused", AD_GROUP_PAUSED: "paused", PROCESSING: "submitted", PENDING_APPROVAL: "in_review", REJECTED: "rejected", COMPLETED: "ended", ARCHIVED: "ended", DELETED: "ended",
  PENDING_BILLING_INFO: "error", PENDING_ID_VERIFICATION: "error", INVALID_DATA_SOURCE: "error", MISSING_PERMISSIONS: "error",
};
export const PHASE_WORDS: Record<Phase, string> = { paused: "PAUSED", submitted: "PROCESSING", in_review: "PENDING_APPROVAL", learning: "ACTIVE", live: "ACTIVE", rejected: "REJECTED", ended: "COMPLETED" };

export const OBJECT: Record<EntityLevel, { path: string; id: string; breakdown: string; filter: string }> = {
  campaign: { path: "campaigns", id: "campaign_id", breakdown: "CAMPAIGN_ID", filter: "campaign:id" }, group: { path: "ad_groups", id: "ad_group_id", breakdown: "AD_GROUP_ID", filter: "ad_group:id" }, ad: { path: "ads", id: "ad_id", breakdown: "AD_ID", filter: "ad:id" },
};
