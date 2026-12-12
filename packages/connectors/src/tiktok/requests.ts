import type { AudienceTargeting } from "@marketone/core";
import {
  ageBuckets, allAds, allowedAudience, amount, androidStoreUrl, asArray, asObject, asText, at, buttonWord, categoryLimit, compact, declaredCategories, digits, fileName, firstMissing, framesOf, goalParams, iosStoreUrl, KEY, lookupId, oneGender, param, pickMedia, ref, StepList, storeOf,
  storeParams, taggedLink, text, type RequestProblem,
} from "../base/index.ts";
import type { LaunchAd, LaunchGroup, LaunchSpec, MediaFile, PlannedRequest, SentRequest } from "../types.ts";
import { AD_TEXT_MAX, AGE_GROUPS, BUTTON_ALIASES, BUTTONS, config, EMOJI, IMAGE_ASPECTS, SPECIAL_CATEGORIES, VIDEO_ASPECTS, WINDOWS } from "./config.ts";
import { countryId } from "./locations.ts";

const JSON_BODY = { method: "POST", contentType: "application/json" } as const;
const SMART = "/smart_plus/";
export const isSmart = (url: string): boolean => url.includes(SMART);

/**
 * TikTok only takes sales, lead and app campaigns through its Smart+ calls from a set day on. The goal_platforms row holds
 * both the calls and the day, and a campaign that starts on or after that day already uses them.
 */
export function usesSmartPlus(spec: LaunchSpec): boolean {
  const from = param(spec.mapping.params, "smart_plus_from");
  return Boolean(spec.mapping.params.smart_plus) && (from === null || spec.startsAt.slice(0, 10) >= from);
}
function endpoint(spec: LaunchSpec, object: "campaign" | "group" | "ad"): string {
  const manual = { campaign: "/campaign/create/", group: "/adgroup/create/", ad: "/ad/create/" }[object];
  const smart = asText(at(spec.mapping.params, `smart_plus.paths.${object}`));
  return usesSmartPlus(spec) && smart ? new URL(smart, config.baseUrl).toString() : `${config.baseUrl}${manual}`;
}

/** The row's extra fields for an object, with the Smart+ ones on top when those calls are used. */
const extras = (spec: LaunchSpec, object: "campaign" | "group" | "ad"): Record<string, unknown> =>
  ({ ...goalParams(spec, object), ...(usesSmartPlus(spec) ? asObject(at(spec.mapping.params, `smart_plus.${object}`)) : {}) });

/** 2026-12-14 06:00:00, always in UTC: TikTok takes schedules in UTC and reports in the account's time zone. */
const utc = (iso: string): string => new Date(iso).toISOString().slice(0, 19).replace("T", " ");
/** TikTok wants a whole 64-bit number as text. The same step gives the same number, which makes a retry safe. */
const requestId = (spec: LaunchSpec, key: string): string => digits(`tiktok|request|${spec.campaignId}|${key}`, 18, "1");

export interface Identity { identity_type: string; identity_id: string; identity_authorized_bc_id?: string }
/** The TikTok profile the ad posts as. A profile shared through a Business Center also needs that center's ID. */
export function identityOf(spec: LaunchSpec): Identity {
  const { profileId, extra } = spec.connection;
  const identity_type = text(extra.identityType, "TT_USER");
  return compact({ identity_type, identity_id: profileId ?? "", identity_authorized_bc_id: identity_type === "BC_AUTH_TT" ? text(extra.identityBcId) : undefined }) as unknown as Identity;
}
const isSpark = (i: Identity): boolean => i.identity_type !== "CUSTOMIZED_USER";

function audience(spec: LaunchSpec, planned: AudienceTargeting): Record<string, unknown> {
  const c = spec.connection;
  const t = allowedAudience(spec, planned);
  const everyone = t.ageMin <= 18 && t.ageMax >= 65;
  const gender = oneGender(t.genders);
  const places = t.cities.length > 0 ? t.cities.map((name) => lookupId(c, "cities", name, () => digits(`tiktok|city|${name}`, 7, "5"))) : t.countries.map((iso) => countryId(c, iso));
  return compact({
    location_ids: places,
    age_groups: everyone ? null : ageBuckets(AGE_GROUPS, Math.max(t.ageMin, 18), t.ageMax).map((a) => a.id),
    gender: gender ? `GENDER_${gender.toUpperCase()}` : "GENDER_UNLIMITED",
    languages: t.languages.length > 0 ? t.languages : null,
    interest_category_ids: t.interests.length > 0 ? t.interests.map((name) => lookupId(c, "interests", name, () => digits(`tiktok|interest|${name}`, 5, "2"))) : null,
    excluded_audience_ids: Array.isArray(spec.advanced.excludedAudiences) && spec.advanced.excludedAudiences.length > 0 ? spec.advanced.excludedAudiences.map(String) : null,
  });
}

/** TikTok only wants these declared where its limits apply, so a campaign elsewhere leaves them out. */
function specialIndustries(spec: LaunchSpec): string[] {
  const declared = declaredCategories(spec, SPECIAL_CATEGORIES);
  const elsewhere = Object.keys(asObject(spec.specialCategoryLimits.tiktok)).length > 0 && categoryLimit(spec) === null;
  return elsewhere ? [] : declared;
}

function attribution(spec: LaunchSpec): Record<string, string> {
  const setting = param(spec.advanced, "attributionWindow") ?? config.defaultAttribution;
  const days = (what: string): string => new RegExp(`(\\d+)d_${what}`).exec(setting)?.[1] ?? "0";
  return { click_attribution_window: WINDOWS[days("click")] ?? "SEVEN_DAYS", view_attribution_window: WINDOWS[days("view")] ?? "OFF" };
}

function adGroup(spec: LaunchSpec, g: LaunchGroup): Record<string, unknown> {
  const { connection: c, mapping } = spec;
  const smart = usesSmartPlus(spec);
  const { pacing, ...extra } = extras(spec, "group");
  const who = audience(spec, g.targeting);
  const cap = typeof spec.advanced.frequencyCap === "number" && "frequency" in extra ? { frequency: spec.advanced.frequencyCap } : {};
  const isConversion = mapping.needsPixel;
  return compact({
    advertiser_id: c.accountId, request_id: smart ? requestId(spec, KEY.group(g.groupId)) : null, campaign_id: ref(KEY.campaign), adgroup_name: g.name,
    budget_mode: "BUDGET_MODE_DAY", schedule_type: "SCHEDULE_START_END", bid_type: "BID_TYPE_NO_BID", ...extra, ...storeParams(spec), ...cap,
    app_id: mapping.needsApp ? text(asObject(c.extra.appIds)[storeOf(spec) ?? ""], text(c.extra.appId)) : null,
    // Under automatic targeting age and gender are only hints, so Smart+ is told to keep to them.
    ...(smart ? { targeting_spec: who, targeting_optimization_mode: extra.targeting_optimization_mode ?? "MANUAL" } : who),
    budget: amount(g.dailyBudget, c.currency), schedule_start_time: utc(spec.startsAt), schedule_end_time: utc(spec.endsAt),
    optimization_goal: mapping.optimization, billing_event: mapping.billingEvent,
    pacing: smart ? null : pacing ?? "PACING_MODE_SMOOTH",
    pixel_id: isConversion ? c.pixelId ?? "" : null, optimization_event: isConversion ? extra.optimization_event ?? mapping.resultEvent : null,
    ...(isConversion ? attribution(spec) : {}),
    operation_status: "DISABLE",
  });
}

const destination = (spec: LaunchSpec, ad: LaunchAd): string =>
  spec.mapping.needsApp ? (spec.appIds.ios ? iosStoreUrl(spec.appIds.ios) : spec.appIds.android ? androidStoreUrl(spec.appIds.android) : taggedLink(spec, ad)) : taggedLink(spec, ad);

const MUSIC = KEY.media("music");

interface Builder { list: StepList; needs: string[] }
/** Uploads come from a link, so TikTok fetches the file itself. */
function uploader(spec: LaunchSpec, b: Builder): (m: MediaFile) => string {
  return (m) => {
    const video = m.kind === "video";
    const key = b.list.add({
      ...JSON_BODY, key: KEY.media(m.assetId), kind: "media", label: `Upload the ${m.aspect} ${video ? "video" : m.kind === "poster" ? "video cover" : "image"}`, url: `${config.baseUrl}/file/${video ? "video" : "image"}/ad/upload/`,
      body: { advertiser_id: spec.connection.accountId, upload_type: "UPLOAD_BY_URL", [video ? "video_url" : "image_url"]: m.url, file_name: fileName(m) },
    });
    if (!b.needs.includes(key)) b.needs.push(key);
    return ref(key);
  };
}
/** An image ad in the TikTok feed is a carousel, and a carousel has to have music from TikTok's own library. */
function music(spec: LaunchSpec, b: Builder): string {
  const key = b.list.add({
    key: MUSIC, kind: "media", label: "Pick music for the image ads", method: "GET", contentType: "application/json", body: null,
    url: `${config.baseUrl}/file/music/get/?${new URLSearchParams({ advertiser_id: spec.connection.accountId, music_scene: "CAROUSEL_ADS" })}`,
  });
  b.needs.push(key);
  return ref(key);
}

type Assets = { ad_format: "SINGLE_VIDEO"; video_id: string; image_ids: string[] } | { ad_format: "CAROUSEL_ADS"; image_ids: string[]; music_id: string };
function assets(spec: LaunchSpec, ad: LaunchAd, b: Builder): Assets {
  const upload = uploader(spec, b);
  const video = pickMedia(ad.media, "video", VIDEO_ASPECTS);
  if (video) {
    const cover = pickMedia(ad.media, "poster", [video.aspect]);
    return { ad_format: "SINGLE_VIDEO", video_id: upload(video), image_ids: cover ? [upload(cover)] : [] };
  }
  const image = pickMedia(ad.media, "image", IMAGE_ASPECTS);
  const frames = ad.format === "carousel" ? framesOf(ad.media, IMAGE_ASPECTS) : image ? [image] : [];
  return { ad_format: "CAROUSEL_ADS", image_ids: frames.map(upload), music_id: music(spec, b) };
}

/**
 * Smart+ ads that post as a TikTok profile cannot carry one fixed button. TikTok wants a set of suggested buttons instead,
 * which takes two calls: ask for suggestions, then save them as a portfolio. Ads with the same button share one.
 */
function buttonPortfolio(spec: LaunchSpec, b: Builder, button: string): string {
  const { connection: c, mapping } = spec;
  const promotion = param({ ...extras(spec, "group"), ...storeParams(spec) }, "promotion_type") ?? "WEBSITE";
  const suggest = b.list.add({
    key: "creative:buttons", kind: "creative", label: "Ask TikTok which buttons fit", method: "GET", contentType: "application/json", body: null,
    url: `${config.baseUrl}/creative/cta/recommend/?${new URLSearchParams({ advertiser_id: c.accountId, new_version: "true", objective_type: mapping.objective, promotion_type: promotion })}`,
  });
  const portfolio = b.list.add({
    ...JSON_BODY, key: `creative:button-set:${button}`, kind: "creative", label: "Save the button set", url: `${config.baseUrl}/creative/portfolio/create/`, dependsOn: [suggest],
    body: { advertiser_id: c.accountId, creative_portfolio_type: "CTA", portfolio_content: [{ asset_content: button, asset_ids: [ref(suggest)] }] },
  });
  b.needs.push(portfolio);
  return ref(portfolio);
}

function manualAd(spec: LaunchSpec, ad: LaunchAd, groupId: string, b: Builder): Record<string, unknown> {
  const copy = ad.copy.platforms.tiktok;
  const media = assets(spec, ad, b);
  const creative = compact({
    ad_name: ad.name, ...identityOf(spec), ...media, ad_text: copy?.body || copy?.headline || "", call_to_action: buttonWord(copy?.button ?? "", BUTTONS, BUTTON_ALIASES, "LEARN_MORE"),
    landing_page_url: destination(spec, ad), dark_post_status: "ON", tracking_pixel_id: spec.mapping.needsPixel ? spec.connection.pixelId : null, operation_status: "DISABLE", ...extras(spec, "ad"),
  });
  return { advertiser_id: spec.connection.accountId, adgroup_id: ref(KEY.group(groupId)), creatives: [creative] };
}

function smartAd(spec: LaunchSpec, ad: LaunchAd, groupId: string, b: Builder): Record<string, unknown> {
  const copy = ad.copy.platforms.tiktok;
  const identity = identityOf(spec);
  const media = assets(spec, ad, b);
  const button = buttonWord(copy?.button ?? "", BUTTONS, BUTTON_ALIASES, "LEARN_MORE");
  return compact({
    advertiser_id: spec.connection.accountId, adgroup_id: ref(KEY.group(groupId)), ad_name: ad.name,
    creative_list: [{
      creative_info: compact({
        ad_format: media.ad_format, ...identity, image_info: media.image_ids.map((web_uri) => ({ web_uri })),
        video_info: media.ad_format === "SINGLE_VIDEO" ? { video_id: media.video_id } : null, music_info: media.ad_format === "CAROUSEL_ADS" ? { music_id: media.music_id } : null,
      }),
    }],
    ad_text_list: [{ ad_text: copy?.body || copy?.headline || "" }],
    landing_page_url_list: [{ landing_page_url: destination(spec, ad) }],
    call_to_action_list: isSpark(identity) ? null : [{ call_to_action: button }],
    ad_configuration: compact({ dark_post_status: "ON", call_to_action_id: isSpark(identity) ? buttonPortfolio(spec, b, button) : null }),
    ...extras(spec, "ad"), operation_status: "DISABLE",
  });
}

export function buildRequests(spec: LaunchSpec): PlannedRequest[] {
  const { connection: c, mapping } = spec;
  const smart = usesSmartPlus(spec);
  const list = new StepList();
  const special = specialIndustries(spec);

  list.add({
    ...JSON_BODY, key: KEY.campaign, kind: "campaign", level: "campaign", label: "Create the campaign, switched off", url: endpoint(spec, "campaign"),
    body: compact({
      advertiser_id: c.accountId, request_id: requestId(spec, KEY.campaign), campaign_name: spec.name, objective_type: mapping.objective,
      // Budgets sit on the ad groups, so the campaign itself has no limit.
      budget_mode: "BUDGET_MODE_INFINITE", budget_optimize_on: false, ...extras(spec, "campaign"), special_industries: special.length > 0 ? special : null, operation_status: "DISABLE",
    }),
  });
  for (const g of spec.groups) {
    list.add({ ...JSON_BODY, key: KEY.group(g.groupId), kind: "group", level: "group", groupId: g.groupId, label: `Create the ad group "${g.name}", switched off`, url: endpoint(spec, "group"), body: adGroup(spec, g), dependsOn: [KEY.campaign] });
  }
  for (const { ad, groupId } of allAds(spec)) {
    const b: Builder = { list, needs: [KEY.group(groupId)] };
    const body = smart ? smartAd(spec, ad, groupId, b) : manualAd(spec, ad, groupId, b);
    list.add({ ...JSON_BODY, key: KEY.ad(ad.adId), kind: "ad", level: "ad", groupId, adId: ad.adId, label: `Create the ad "${ad.name}", switched off`, url: endpoint(spec, "ad"), body, dependsOn: b.needs });
  }
  return list.steps;
}

const REQUIRED: Partial<Record<PlannedRequest["kind"], readonly string[]>> = {
  campaign: ["advertiser_id", "campaign_name", "objective_type", "budget_mode"],
  group: ["advertiser_id", "campaign_id", "adgroup_name", "budget", "budget_mode", "schedule_type", "schedule_start_time", "schedule_end_time", "optimization_goal", "billing_event"],
  ad: ["advertiser_id", "adgroup_id"],
};

/** The refusals TikTok documents for these calls. */
export function checkRequest(step: PlannedRequest, sent: SentRequest, spec: LaunchSpec): RequestProblem | null {
  const b = sent.body;
  const bad = (field: string, message: string): RequestProblem => ({ code: "40002", field, message: `${field}: ${message}` });
  const smart = isSmart(sent.url);
  const missing = firstMissing(b, [...(REQUIRED[step.kind] ?? []), ...(smart && step.kind !== "ad" ? ["request_id"] : [])]);
  if (missing) return bad(missing, "Missing data for required field.");
  if (step.kind === "campaign" || step.kind === "group") {
    const field = step.kind === "campaign" ? "campaign_name" : "adgroup_name";
    if (EMOJI.test(text(at(b, field)))) return bad(field, "Emoji are not allowed.");
  }
  if (step.kind === "group") {
    const places = at(b, smart ? "targeting_spec.location_ids" : "location_ids");
    if (asArray(places).length === 0) return bad("location_ids", "Missing data for required field.");
    if (!(Number(at(b, "budget")) > 0)) return bad("budget", "The budget must be more than zero.");
    if (Date.parse(spec.endsAt) <= Date.parse(spec.startsAt)) return bad("schedule_end_time", "The end time must be after the start time.");
    const gap = spec.mapping.needsPixel ? firstMissing(b, ["pixel_id", "optimization_event"]) : spec.mapping.needsApp ? firstMissing(b, ["app_id"]) : null;
    if (gap) return bad(gap, "Missing data for required field.");
  }
  if (step.kind === "ad") {
    const creative = smart ? at(b, "creative_list.0.creative_info") : at(b, "creatives.0");
    const words = text(smart ? at(b, "ad_text_list.0.ad_text") : at(creative, "ad_text"));
    if (!text(at(creative, "identity_id"))) return bad("identity_id", "Missing data for required field.");
    if (words.length === 0) return bad("ad_text", "Missing data for required field.");
    if ([...words].length > AD_TEXT_MAX) return bad("ad_text", `Longer than maximum length ${AD_TEXT_MAX}.`);
    if (EMOJI.test(words)) return bad("ad_text", "Emoji are not allowed.");
    const pictures = asArray(at(creative, smart ? "image_info" : "image_ids"));
    if (at(creative, "ad_format") === "SINGLE_VIDEO" && pictures.length !== 1) return bad("image_ids", "A video ad needs exactly one cover image.");
    if (at(creative, "ad_format") === "CAROUSEL_ADS" && pictures.length === 0) return bad("image_ids", "A carousel needs at least one image.");
  }
  return null;
}
