import type { AspectRatio, EntityLevel, PlainStatus } from "@marketone/core";
import type { CategoryWords, Phase, PlatformConfig } from "../base/index.ts";

/** Marketing API. Checked against docs/research_notes/Ad platform connection and campaign fields/tiktok_linkedin_snapchat.md (December 2026). */
export const config: PlatformConfig = {
  platform: "tiktok",
  apiVersion: "v1.3",
  baseUrl: "https://business-api.tiktok.com/open_api/v1.3",
  apiHosts: ["business-api.tiktok.com", "sandbox-ads.tiktok.com", "open-api.tiktok.com", "ads.tiktok.com"],
  // Numeric scope groups chosen on the TikTok app: ad accounts, ads, reporting, measurement, creative, apps, pixels, TikTok accounts.
  scopes: ["1", "2", "4", "5", "6", "7", "8", "18000000"],
  tokenLastsDays: null,
  // Permission to post as the TikTok profile runs out, not the token.
  connectionLastsDays: 30,
  correctionWindowDays: 7,
  defaultAttribution: "7d_click_1d_view",
  rateLimits: { write: { calls: 6, perMs: 1_000 }, read: { calls: 6, perMs: 1_000 }, report: { calls: 6, perMs: 1_000 } },
  reportPageSize: 1_000,
  zeroWhenAbsent: [],
  errors: {
    "40002": { plain: "TikTok did not accept one of the settings in this step.", retryable: false, userAction: "fix_ad" },
    "40000": { plain: "TikTok did not accept one of the settings in this step.", retryable: false, userAction: "fix_ad" },
    "40001": { plain: "The connected person does not have permission to run ads on this account.", retryable: false, userAction: "reconnect" },
    "40101": { plain: "TikTok no longer accepts the saved sign-in. Reconnect the account.", retryable: false, userAction: "reconnect" },
    "40102": { plain: "The TikTok connection has run out. Reconnect the account.", retryable: false, userAction: "reconnect" },
    "40104": { plain: "TikTok no longer accepts the saved sign-in. Reconnect the account.", retryable: false, userAction: "reconnect" },
    "40105": { plain: "TikTok no longer accepts the saved sign-in. Reconnect the account.", retryable: false, userAction: "reconnect" },
    "40100": { plain: "TikTok is asking us to slow down. Trying again shortly should work.", retryable: true, userAction: "retry" },
    "40133": { plain: "TikTok is asking us to slow down. Trying again shortly should work.", retryable: true, userAction: "retry" },
    default: { plain: "TikTok could not complete this step.", retryable: true, userAction: "retry" },
  },
};

/** One synchronous report with daily rows covers at most this many days; with hourly rows, one. */
export const REPORT_DAYS = { day: 30, hour: 1 };
/** Longest ad text TikTok takes. The app checks this earlier against platform_rules; here it decides what the demo refuses. */
export const AD_TEXT_MAX = 100;
/** Names may not hold emoji either. */
export const EMOJI = /\p{Extended_Pictographic}/u;

/** special_industries by our own key, as in special_categories.platform_values. Politics is not here because TikTok does not run those ads at all. */
export const SPECIAL_CATEGORIES: CategoryWords = { housing: ["HOUSING"], employment: ["EMPLOYMENT"], credit: ["CREDIT"], alcohol: [], health: [], gambling: [] };

export const AGE_GROUPS = [
  { id: "AGE_13_17", name: "13-17", min: 13, max: 17 }, { id: "AGE_18_24", name: "18-24", min: 18, max: 24 }, { id: "AGE_25_34", name: "25-34", min: 25, max: 34 },
  { id: "AGE_35_44", name: "35-44", min: 35, max: 44 }, { id: "AGE_45_54", name: "45-54", min: 45, max: 54 }, { id: "AGE_55_100", name: "55+", min: 55, max: 100 },
] as const;

export const BUTTONS = [
  "APPLY_NOW", "BOOK_NOW", "CALL_NOW", "CHECK_AVAILABILITY", "CONTACT_US", "DOWNLOAD_NOW", "EXPERIENCE_NOW", "GET_QUOTE", "GET_SHOWTIMES", "GET_TICKETS_NOW", "INSTALL_NOW", "INTERESTED", "LEARN_MORE", "LISTEN_NOW",
  "ORDER_NOW", "PLAY_GAME", "PREORDER_NOW", "READ_MORE", "SEND_MESSAGE", "SHOP_NOW", "SIGN_UP", "SUBSCRIBE", "VIEW_NOW", "VISIT_STORE", "WATCH_NOW",
] as const;
export const BUTTON_ALIASES: Readonly<Record<string, string>> = {
  DOWNLOAD: "DOWNLOAD_NOW", INSTALL: "INSTALL_NOW", INSTALL_APP: "INSTALL_NOW", INSTALL_MOBILE_APP: "INSTALL_NOW", BUY_NOW: "SHOP_NOW", SHOP: "SHOP_NOW", BOOK: "BOOK_NOW", RESERVE_NOW: "BOOK_NOW", GET_STARTED: "SIGN_UP",
  REGISTER: "SIGN_UP", JOIN_NOW: "SIGN_UP", CONTACT: "CONTACT_US", GET_TICKETS: "GET_TICKETS_NOW", PREORDER: "PREORDER_NOW", WATCH_MORE: "WATCH_NOW", SEE_MENU: "VIEW_NOW", VIEW_MENU: "VIEW_NOW", GET_OFFER: "SHOP_NOW",
};
export const VIDEO_ASPECTS: readonly AspectRatio[] = ["9:16", "1:1", "16:9"];
export const IMAGE_ASPECTS: readonly AspectRatio[] = ["9:16", "4:5", "1:1", "1.91:1", "16:9"];

/** "7d_click_1d_view" in the words the ad group takes. */
export const WINDOWS: Readonly<Record<string, string>> = { "0": "OFF", "1": "ONE_DAY", "7": "SEVEN_DAYS", "14": "FOURTEEN_DAYS", "28": "TWENTY_EIGHT_DAYS" };

/** How each launch phase reads in TikTok's status words. Campaigns and ad groups use the same endings with their own prefix. */
export const STATUS_PREFIX: Record<EntityLevel, string> = { campaign: "CAMPAIGN_STATUS", group: "ADGROUP_STATUS", ad: "AD_STATUS" };
export const PHASE_WORDS: Record<Phase, { secondary: string; primary: string }> = {
  paused: { secondary: "DISABLE", primary: "STATUS_DISABLE" }, submitted: { secondary: "AD_PRE_ONLINE", primary: "STATUS_NOT_DELIVERY" }, in_review: { secondary: "AUDIT", primary: "STATUS_NOT_DELIVERY" },
  // TikTok does not report a learning phase through the API, so a learning ad reads as delivering.
  learning: { secondary: "DELIVERY_OK", primary: "STATUS_DELIVERY_OK" }, live: { secondary: "DELIVERY_OK", primary: "STATUS_DELIVERY_OK" },
  rejected: { secondary: "AUDIT_DENY", primary: "STATUS_NOT_DELIVERY" }, ended: { secondary: "DONE", primary: "STATUS_TIME_DONE" },
};
/** The part of secondary_status after the prefix, to the app's plain words. */
export const PLAIN: Readonly<Record<string, PlainStatus>> = {
  DISABLE: "paused", CAMPAIGN_DISABLE: "paused", ADGROUP_DISABLE: "paused", AD_PRE_ONLINE: "submitted", PROCESS_AUDIO: "submitted", NOT_START: "submitted", AUDIT: "in_review", REAUDIT: "in_review",
  PARTIAL_AUDIT_NO_DELIVERY: "in_review", ENABLE: "live", DELIVERY_OK: "live", PARTIAL_AUDIT_DELIVERY_OK: "live", BUDGET_EXCEED: "live", AUDIT_DENY: "rejected", ADGROUP_AUDIT_DENY: "rejected", REVIEW_PARTIALLY_APPROVED: "rejected",
  ADVERTISER_AUDIT_DENY: "error", BALANCE_EXCEED: "error", TRANSCODING_FAIL: "error", ASSET_AUTHORIZATION_LOST: "error", DONE: "ended", TIME_DONE: "ended", DELETE: "ended",
};
