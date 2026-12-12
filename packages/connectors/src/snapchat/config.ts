import type { AspectRatio, PlainStatus } from "@marketone/core";
import type { PlatformConfig } from "../base/index.ts";

/** Ads API. Checked against docs/research_notes/Ad platform connection and campaign fields/tiktok_linkedin_snapchat.md (December 2026). */
export const config: PlatformConfig = {
  platform: "snapchat",
  apiVersion: "v1",
  baseUrl: "https://adsapi.snapchat.com/v1",
  apiHosts: ["adsapi.snapchat.com", "accounts.snapchat.com", "businessapi.snapchat.com"],
  scopes: ["snapchat-marketing-api", "snapchat-profile-api"],
  // An access token lasts an hour. The refresh token behind it does not run out.
  tokenLastsDays: 1 / 24,
  connectionLastsDays: null,
  correctionWindowDays: 7,
  defaultAttribution: "28d_click_1d_view",
  rateLimits: { write: { calls: 10, perMs: 1_000 }, read: { calls: 10, perMs: 1_000 }, report: { calls: 10, perMs: 1_000 } },
  reportPageSize: null,
  zeroWhenAbsent: [],
  errors: {
    // Snapchat documents no codes for a setting it refuses while creating something, only a sentence. This word stands for that sentence.
    refused: { plain: "Snapchat did not accept one of the settings in this step.", retryable: false, userAction: "fix_ad" },
    E1165: { plain: "Snapchat did not accept this change.", retryable: false, userAction: "fix_ad" },
    E1166: { plain: "Snapchat did not accept this change.", retryable: false, userAction: "fix_ad" },
    E2023: { plain: "Snapchat did not accept this change.", retryable: false, userAction: "fix_ad" },
    E3002: { plain: "The connected person does not have permission to run ads on this account.", retryable: false, userAction: "reconnect" },
    E3003: { plain: "Snapchat could not find this ad. It may have been deleted in Snapchat Ads Manager.", retryable: false, userAction: "fix_ad" },
    E9001: { plain: "That report was too big for one answer. Asking for fewer days should work.", retryable: true, userAction: "retry" },
    "401": { plain: "Snapchat no longer accepts the saved sign-in. Reconnect the account.", retryable: false, userAction: "reconnect" },
    "429": { plain: "Snapchat is asking us to slow down. Trying again shortly should work.", retryable: true, userAction: "retry" },
    default: { plain: "Snapchat could not complete this step.", retryable: true, userAction: "retry" },
  },
};

/** One report covers at most this many days. */
export const REPORT_DAYS = { day: 31, hour: 7 };
/** The app checks these earlier against platform_rules; here they decide what the demo refuses. */
export const LIMITS = { name: 375, headline: 34, brand: 32, link: 2_048, dailyBudgetMicro: 5_000_000 };
/** A bigger file has to go up in parts of at most this size. */
export const PART_BYTES = 32 * 1024 * 1024;

/** Snapchat takes no lowest age above 35 and no highest age above 55. Leaving the highest out means no upper limit. */
export const AGE = { min: 13, maxOfMin: 35, max: 55 };
/** Snapchat writes countries in lower case, and the United Kingdom as uk. */
export const COUNTRY_ALIASES: Readonly<Record<string, string>> = { gb: "uk" };
export const FULL_SCREEN: readonly AspectRatio[] = ["9:16", "4:5", "1:1", "16:9", "1.91:1"];

export const WEB_BUTTONS = [
  "APPLY_NOW", "BOOK_NOW", "BUY_TICKETS", "DONATE", "GET_NOW", "LISTEN", "MORE", "ORDER_NOW", "PLAY", "PLAY_GAME", "PRE_REGISTER", "READ", "REQUEST_QUOTE", "SHOP_NOW", "SHOW", "SHOWTIMES", "SIGN_UP", "TRY", "VIEW", "VIEW_MENU", "VOTE", "WATCH",
] as const;
export const APP_BUTTONS = [
  "BOOK_NOW", "DIRECTIONS", "DONATE", "DOWNLOAD", "GET_NOW", "INSTALL_NOW", "ORDER_NOW", "PLAY", "PLAY_GAME", "SHOP_NOW", "SIGN_UP", "TRY", "USE_APP", "VIEW", "VOTE", "WATCH",
] as const;
export const BUTTON_ALIASES: Readonly<Record<string, string>> = {
  LEARN_MORE: "MORE", SEE_MORE: "MORE", VIEW_MORE: "MORE", BUY_NOW: "SHOP_NOW", SHOP: "SHOP_NOW", GET_OFFER: "GET_NOW", BOOK: "BOOK_NOW", RESERVE_NOW: "BOOK_NOW", GET_TICKETS: "BUY_TICKETS", GET_QUOTE: "REQUEST_QUOTE",
  GET_A_QUOTE: "REQUEST_QUOTE", SUBSCRIBE: "SIGN_UP", REGISTER: "SIGN_UP", JOIN_NOW: "SIGN_UP", GET_STARTED: "SIGN_UP", PREORDER_NOW: "ORDER_NOW", PRE_ORDER_NOW: "ORDER_NOW", READ_MORE: "READ", WATCH_NOW: "WATCH", WATCH_MORE: "WATCH",
  LISTEN_NOW: "LISTEN", PLAY_NOW: "PLAY", DONATE_NOW: "DONATE", SEE_MENU: "VIEW_MENU", GET_SHOWTIMES: "SHOWTIMES", INSTALL: "INSTALL_NOW", INSTALL_APP: "INSTALL_NOW", DOWNLOAD_NOW: "DOWNLOAD", OPEN: "USE_APP", GET_DIRECTIONS: "DIRECTIONS",
};

/** delivery_status is an open list, so a word that is not here reads as a problem. The order says which one counts when several come back. */
export const DELIVERY: Readonly<Record<string, PlainStatus>> = {
  INVALID_NOT_APPROVED_REVIEW_STATUS: "rejected", NOT_APPROVED_AD: "rejected",
  INVALID_END_TIME: "ended", INVALID_EFFECTIVE_END_TIME: "ended", INVALID_DELETED: "ended", INVALID_EFFECTIVE_DELETED: "ended",
  INVALID_NOT_ACTIVE: "paused", INVALID_NOT_EFFECTIVE_ACTIVE: "paused",
  INVALID_CREATIVE_PACKAGING_STATUS: "error",
  INVALID_PENDING_REVIEW_STATUS: "in_review",
  INVALID_START_TIME: "submitted", INVALID_PENDING_TARGETING_REACH_STATUS: "submitted", NO_VALID_AD_SQUAD: "submitted", INVALID_CAMPAIGN_HAS_NO_ACTIVE_AD_SQUAD: "submitted", INVALID_AD_SQUAD_HAS_NO_ACTIVE_ADS: "submitted",
  // Today's budget is used up. Snapchat carries on tomorrow.
  INVALID_OVER_BUDGET_CAMPAIGN_DAILY_SPEND: "live", INVALID_OVER_BUDGET_AD_SQUAD_DAILY_SPEND: "live",
  "LEARNING PHASE": "learning", DELIVERING: "live", VALID: "live",
};
