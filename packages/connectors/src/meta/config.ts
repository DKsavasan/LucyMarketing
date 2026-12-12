import type { AspectRatio, PlainStatus } from "@marketone/core";
import type { CategoryWords, PlatformConfig } from "../base/index.ts";

const MINUTE = 60_000;

/** Marketing API. Checked against docs/research_notes/Ad platform connection and campaign fields/meta.md (December 2026). */
export const config: PlatformConfig = {
  platform: "meta",
  apiVersion: "v27.0",
  baseUrl: "https://graph.facebook.com/v27.0",
  apiHosts: ["graph.facebook.com", "rupload.facebook.com", "graph-video.facebook.com", "www.facebook.com", "mcp.facebook.com"],
  scopes: ["ads_management", "ads_read", "business_management", "pages_show_list", "pages_read_engagement", "pages_manage_ads", "instagram_basic"],
  // A business integration token does not run out.
  tokenLastsDays: null,
  connectionLastsDays: null,
  correctionWindowDays: 28,
  defaultAttribution: "7d_click_1d_view",
  rateLimits: { write: { calls: 10, perMs: 1_000 }, read: { calls: 20, perMs: 1_000 }, report: { calls: 60, perMs: MINUTE } },
  reportPageSize: 500,
  zeroWhenAbsent: ["actions", "action_values", "inline_link_clicks", "inline_post_engagement", "outbound_clicks", "clicks", "results"],
  errors: {
    "190": { plain: "Meta no longer accepts the saved sign-in. Reconnect the account.", retryable: false, userAction: "reconnect" },
    "200": { plain: "The connected person does not have permission to run ads on this account.", retryable: false, userAction: "reconnect" },
    "100": { plain: "Meta did not accept one of the settings in this step.", retryable: false, userAction: "fix_ad" },
    "368": { plain: "Meta has blocked this account from advertising for now.", retryable: false, userAction: "fix_account" },
    "613": { plain: "Meta is asking us to slow down. Trying again shortly should work.", retryable: true, userAction: "retry" },
    "80004": { plain: "Meta is asking us to slow down. Trying again shortly should work.", retryable: true, userAction: "retry" },
    default: { plain: "Meta could not complete this step.", retryable: true, userAction: "retry" },
  },
};

/** Meta counts these currencies in whole units in the API, whatever their usual decimals. */
export const WHOLE_UNIT_CURRENCIES: ReadonlySet<string> = new Set(["CLP", "COP", "CRC", "HUF", "ISK", "IDR", "JPY", "KRW", "PYG", "TWD", "VND"]);

/** Places where Meta wants to know who benefits from and who pays for an ad: the EU and its associated territories. */
export const DSA_COUNTRIES: ReadonlySet<string> = new Set([
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
  "AX", "BL", "GF", "GP", "MF", "MQ", "RE", "YT",
]);

/** special_ad_categories by our own key, as in special_categories.platform_values. CREDIT is no longer a value: Meta refuses it since January 2025. */
export const SPECIAL_CATEGORIES: CategoryWords = {
  housing: ["HOUSING"], employment: ["EMPLOYMENT"], credit: ["FINANCIAL_PRODUCTS_SERVICES"], politics: ["ISSUES_ELECTIONS_POLITICS"], gambling: ["ONLINE_GAMBLING_AND_GAMING"],
  alcohol: [], health: [],
};

/** Bid strategies that have to come with an amount. Any other strategy has to go without one. */
export const BIDS_WITH_AMOUNT: ReadonlySet<string> = new Set(["LOWEST_COST_WITH_BID_CAP", "COST_CAP"]);

/** With Advantage+ audience on, Meta only takes a lowest age in this range and no highest age. */
export const ADVANTAGE_AGE = { minFrom: 18, minTo: 25, max: 65 };

export const BUTTONS = [
  "LEARN_MORE", "SHOP_NOW", "SIGN_UP", "SUBSCRIBE", "DOWNLOAD", "BOOK_NOW", "BOOK_TRAVEL", "CONTACT_US", "GET_QUOTE", "GET_OFFER", "APPLY_NOW", "BUY_NOW", "ORDER_NOW", "DONATE_NOW",
  "WATCH_MORE", "SEE_MENU", "INSTALL_MOBILE_APP", "USE_MOBILE_APP",
] as const;
export const BUTTON_ALIASES: Readonly<Record<string, string>> = {
  INSTALL: "INSTALL_MOBILE_APP", INSTALL_NOW: "INSTALL_MOBILE_APP", INSTALL_APP: "INSTALL_MOBILE_APP", DOWNLOAD_NOW: "DOWNLOAD", OPEN_APP: "USE_MOBILE_APP", GET_STARTED: "SIGN_UP", BOOK: "BOOK_NOW",
  RESERVE: "BOOK_NOW", RESERVE_NOW: "BOOK_NOW", VIEW_MENU: "SEE_MENU", CONTACT: "CONTACT_US", BUY: "BUY_NOW", SHOP: "SHOP_NOW", DONATE: "DONATE_NOW", WATCH_NOW: "WATCH_MORE", REGISTER: "SIGN_UP", JOIN_NOW: "SIGN_UP",
};

/** Which shape each group of placements shows best, and the placements in it. The last one also covers everything else. */
export const PLACEMENTS: readonly { label: string; preferred: readonly AspectRatio[]; spec: Record<string, readonly string[]> | null }[] = [
  { label: "stories_and_reels", preferred: ["9:16"], spec: { publisher_platforms: ["facebook", "instagram"], facebook_positions: ["story", "facebook_reels"], instagram_positions: ["story", "reels", "profile_reels"] } },
  { label: "search_and_column", preferred: ["1:1", "1.91:1"], spec: { publisher_platforms: ["facebook"], facebook_positions: ["right_hand_column", "marketplace", "search"] } },
  { label: "feeds", preferred: ["4:5", "1:1", "1.91:1", "16:9", "9:16"], spec: null },
];
export const SINGLE_ASPECTS: readonly AspectRatio[] = ["4:5", "1:1", "9:16", "1.91:1", "16:9"];
export const CAROUSEL_ASPECTS: readonly AspectRatio[] = ["1:1", "4:5", "1.91:1"];

/** effective_status to the app's plain words. */
export const PLAIN: Readonly<Record<string, PlainStatus>> = {
  IN_PROCESS: "submitted", PENDING_REVIEW: "in_review", PREAPPROVED: "submitted", ACTIVE: "live", DISAPPROVED: "rejected", WITH_ISSUES: "error", PENDING_BILLING_INFO: "error",
  PAUSED: "paused", CAMPAIGN_PAUSED: "paused", ADSET_PAUSED: "paused", ARCHIVED: "ended", DELETED: "ended",
};
