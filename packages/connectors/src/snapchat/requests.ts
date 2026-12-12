import type { AudienceTargeting } from "@marketone/core";
import {
  allAds, allowedAudience, asObject, asText, at, buttonWord, categoryLimit, compact, digits, fileName, filePart, firstMissing, goalParams, KEY, lookupId, micros, oneGender, param, pickMedia, ref, StepList, storeOf, taggedLink, text,
  type RequestProblem,
} from "../base/index.ts";
import type { LaunchAd, LaunchGroup, LaunchSpec, MediaFile, PlannedRequest, SentRequest } from "../types.ts";
import { AGE, APP_BUTTONS, BUTTON_ALIASES, config, COUNTRY_ALIASES, FULL_SCREEN, LIMITS, PART_BYTES, WEB_BUTTONS } from "./config.ts";

const JSON_BODY = { method: "POST", contentType: "application/json" } as const;
const FORM = { method: "POST", contentType: "multipart/form-data" } as const;
const time = (iso: string): string => new Date(iso).toISOString();
const url = (path: string): string => `${config.baseUrl}${path}`;

const has = (spec: LaunchSpec, words: RegExp): boolean => spec.specialCategories.some((x) => words.test(x));
/** Homes, jobs and money: the campaign has to say so, and the ad account has to be marked for it first. */
const isRestricted = (spec: LaunchSpec): boolean => has(spec, /housing|employment|credit|restricted/i);
const isRegulated = (spec: LaunchSpec): boolean => has(spec, /alcohol|gambling|regulated/i);

const countryCode = (iso: string): string => COUNTRY_ALIASES[iso.toLowerCase()] ?? iso.toLowerCase();
/** The language most people in a country read. Snapchat wants one named as soon as an audience spans countries. */
const languageOf = (iso: string): string => new Intl.Locale(`und-${iso}`).maximize().language;

function targeting(spec: LaunchSpec, planned: AudienceTargeting): Record<string, unknown> {
  const c = spec.connection;
  const t = allowedAudience(spec, planned);
  const places = t.cities.map((name) => lookupId(c, "cities", name, () => digits(`snapchat|city|${name}`, 5, "2")));
  const languages = t.languages.length > 0 ? t.languages.map((l) => l.toLowerCase()) : t.countries.length > 1 ? [...new Set(t.countries.map(languageOf))] : null;
  const expand = t.broad && categoryLimit(spec)?.auto_expansion !== false && !isRestricted(spec);
  const store = spec.mapping.needsApp ? storeOf(spec) : null;
  return compact({
    regulated_content: isRegulated(spec),
    // A city sits inside one country. Snapchat wants them in the same entry, and the plan does not say which, so the first country it is.
    geos: t.countries.map((iso, i) => compact({ country_code: countryCode(iso), region_id: i === 0 && places.length > 0 ? places : null, operation: "INCLUDE" })),
    demographics: [compact({
      min_age: String(Math.min(Math.max(t.ageMin, AGE.min), AGE.maxOfMin)), max_age: t.ageMax <= AGE.max ? String(t.ageMax) : null, gender: oneGender(t.genders)?.toUpperCase(), languages, operation: "INCLUDE",
    })],
    interests: t.interests.length > 0 ? [{ category_id: t.interests.map((name) => lookupId(c, "interests", name, () => `SLC_${digits(`snapchat|interest|${name}`, 3, "1")}`)), operation: "INCLUDE" }] : null,
    devices: store ? [{ os_type: store === "ios" ? "iOS" : "ANDROID", operation: "INCLUDE" }] : null,
    auto_expansion_options: { interest_expansion_option: { enabled: expand }, custom_audience_expansion_option: { enabled: expand } },
  });
}

const appIds = (spec: LaunchSpec): Record<string, unknown> => compact({ ios_app_id: spec.appIds.ios, android_app_url: spec.appIds.android });

function campaign(spec: LaunchSpec): Record<string, unknown> {
  const { objective_v2_properties: objective, ...extra } = goalParams(spec, "campaign");
  return compact({
    name: spec.name, ad_account_id: spec.connection.accountId, status: "PAUSED", start_time: time(spec.startsAt), end_time: time(spec.endsAt), ...extra,
    objective_v2_properties: { ...asObject(objective), objective_v2_type: spec.mapping.objective },
    measurement_spec: spec.mapping.needsApp ? appIds(spec) : null, regulations: isRestricted(spec) ? { restricted_delivery_signals: true } : null,
  });
}

function adSquad(spec: LaunchSpec, g: LaunchGroup): Record<string, unknown> {
  const { connection: c, mapping } = spec;
  const { targeting: own, conversion_window: window, ...extra } = goalParams(spec, "group");
  return compact({
    campaign_id: ref(KEY.campaign), name: g.name, status: "PAUSED", ...extra, billing_event: mapping.billingEvent, optimization_goal: mapping.optimization,
    // Left out, Snapchat picks this window itself and answers with a warning.
    conversion_window: window ?? "SWIPE_28DAY_VIEW_1DAY", pixel_id: c.pixelId,
    daily_budget_micro: micros(g.dailyBudget), start_time: time(spec.startsAt), end_time: time(spec.endsAt), targeting: { ...targeting(spec, g.targeting), ...asObject(own) },
  });
}

/** Two calls for each file: name it, then send the bytes. Files over 32 MB go up in parts. The first step has the media ID, the last one says it can be used. */
function upload(list: StepList, spec: LaunchSpec, m: MediaFile, aiGenerated: boolean): { named: string; sent: string } {
  const what = m.kind === "video" ? "video" : "image";
  const named = list.add({
    ...JSON_BODY, key: KEY.media(m.assetId), kind: "media", label: `Register the ${m.aspect} ${what}`, url: url(`/adaccounts/${spec.connection.accountId}/media`),
    body: { media: [compact({ name: fileName(m), type: what.toUpperCase(), ad_account_id: spec.connection.accountId, ai_content_source: aiGenerated ? "USER_AI_GEN" : null })] },
  });
  const media = url(`/media/${ref(named)}`);
  const bytes = m.bytes ?? 0;
  if (bytes <= PART_BYTES) return { named, sent: list.add({ ...FORM, key: `${named}:upload`, kind: "media", label: `Upload the ${m.aspect} ${what}`, url: `${media}/upload`, body: { file: filePart(m) }, dependsOn: [named] }) };

  const offsets = Array.from({ length: Math.ceil(bytes / PART_BYTES) }, (_, i) => i * PART_BYTES);
  const opened = list.add({
    ...FORM, key: `${named}:init`, kind: "media", label: `Start uploading the ${m.aspect} ${what}`, url: `${media}/multipart-upload-v2?action=INIT`, body: { file_name: fileName(m), file_size: bytes, number_of_parts: offsets.length }, dependsOn: [named],
  });
  const parts = offsets.map((from, i) => list.add({
    ...FORM, key: `${named}:part-${i + 1}`, kind: "media", label: `Upload part ${i + 1} of ${offsets.length}`, url: `${media}/multipart-upload-v2?action=ADD`,
    body: { file: { ...filePart(m), bytes: [from, Math.min(from + PART_BYTES, bytes) - 1] }, part_number: i + 1, upload_id: ref(opened) }, dependsOn: [named, opened],
  }));
  const sent = list.add({
    ...FORM, key: `${named}:upload`, kind: "media", label: `Finish uploading the ${m.aspect} ${what}`, url: `${media}/multipart-upload-v2?action=FINALIZE`, body: { upload_id: ref(opened) }, dependsOn: [named, opened, ...parts],
  });
  return { named, sent };
}

/** A Snap is one full-screen picture or video with a short headline. There is no room for the longer text. */
function creative(spec: LaunchSpec, ad: LaunchAd, mediaKey: string | null): Record<string, unknown> {
  const { connection: c, mapping } = spec;
  const copy = ad.copy.platforms.snapchat;
  const link = taggedLink(spec, ad);
  const extra = goalParams(spec, "creative");
  const type = param(extra, "type") ?? "WEB_VIEW";
  const button = mapping.needsApp ? buttonWord(copy?.button ?? "", APP_BUTTONS, BUTTON_ALIASES, "INSTALL_NOW") : buttonWord(copy?.button ?? "", WEB_BUTTONS, BUTTON_ALIASES, "MORE");
  return compact({
    ad_account_id: c.accountId, name: ad.name, ...extra, type, headline: copy?.headline ?? "", brand_name: copy?.brandName ?? spec.brandName, top_snap_media_id: mediaKey ? ref(mediaKey) : null, call_to_action: button, shareable: true,
    profile_properties: { profile_id: c.profileId ?? "" },
    web_view_properties: type === "WEB_VIEW" ? { url: link } : null,
    app_install_properties: type === "APP_INSTALL" ? compact({ app_name: text(c.extra.appName, spec.brandName), icon_media_id: asText(c.extra.appIconMediaId), ...appIds(spec) }) : null,
  });
}

export function buildRequests(spec: LaunchSpec): PlannedRequest[] {
  const { connection: c } = spec;
  const list = new StepList();
  list.add({ ...JSON_BODY, key: KEY.campaign, kind: "campaign", level: "campaign", label: "Create the campaign, paused", url: url(`/adaccounts/${c.accountId}/campaigns`), body: { campaigns: [campaign(spec)] } });
  for (const g of spec.groups) {
    list.add({
      ...JSON_BODY, key: KEY.group(g.groupId), kind: "group", level: "group", groupId: g.groupId, label: `Create the ad squad "${g.name}", paused`, url: url(`/campaigns/${ref(KEY.campaign)}/adsquads`), body: { adsquads: [adSquad(spec, g)] }, dependsOn: [KEY.campaign],
    });
  }
  for (const { ad, groupId } of allAds(spec)) {
    const file = pickMedia(ad.media, "video", FULL_SCREEN) ?? pickMedia(ad.media, "image", FULL_SCREEN);
    const media = file ? upload(list, spec, file, ad.aiGenerated) : null;
    list.add({
      ...JSON_BODY, key: KEY.creative(ad.adId), kind: "creative", groupId, adId: ad.adId, label: `Build the creative for "${ad.name}"`, url: url(`/adaccounts/${c.accountId}/creatives`), body: { creatives: [creative(spec, ad, media?.named ?? null)] }, dependsOn: media ? [media.named, media.sent] : [],
    });
    list.add({
      ...JSON_BODY, key: KEY.ad(ad.adId), kind: "ad", level: "ad", groupId, adId: ad.adId, label: `Create the ad "${ad.name}", paused`, url: url(`/adsquads/${ref(KEY.group(groupId))}/ads`),
      body: { ads: [{ ad_squad_id: ref(KEY.group(groupId)), creative_id: ref(KEY.creative(ad.adId)), name: ad.name, type: "REMOTE_WEBPAGE", status: "PAUSED", ...goalParams(spec, "ad") }] }, dependsOn: [KEY.group(groupId), KEY.creative(ad.adId)],
    });
  }
  return list.steps;
}

/** The plural name each body is wrapped in, with what Snapchat will not do without. */
const REQUIRED: Partial<Record<PlannedRequest["kind"], { plural: string; paths: readonly string[] }>> = {
  campaign: { plural: "campaigns", paths: ["name", "ad_account_id", "status", "start_time", "objective_v2_properties.objective_v2_type"] },
  group: { plural: "adsquads", paths: ["campaign_id", "name", "type", "placement_v2.config", "optimization_goal", "bid_strategy", "billing_event", "delivery_constraint", "daily_budget_micro", "targeting.geos"] },
  creative: { plural: "creatives", paths: ["ad_account_id", "name", "type", "headline", "brand_name", "top_snap_media_id", "profile_properties.profile_id"] },
  ad: { plural: "ads", paths: ["ad_squad_id", "creative_id", "name", "type", "status"] },
};
const length = (v: unknown): number => [...text(v)].length;

/** The refusals Snapchat documents for these calls. */
export function checkRequest(step: PlannedRequest, sent: SentRequest, spec: LaunchSpec): RequestProblem | null {
  if (step.kind === "media" && !step.url.endsWith("/media")) return null;
  const { plural, paths } = REQUIRED[step.kind] ?? { plural: "media", paths: ["name", "type", "ad_account_id"] };
  const b = at(sent.body, `${plural}.0`);
  const bad = (field: string, message: string): RequestProblem => ({ code: "refused", field: `${plural}.0.${field}`, message: `${field}: ${message}` });
  const missing = firstMissing(b, paths);
  if (missing) return bad(missing, "may not be null");
  if (length(at(b, "name")) > LIMITS.name) return bad("name", `length must be between 1 and ${LIMITS.name}`);
  if ((step.kind === "campaign" || step.kind === "group") && Date.parse(spec.endsAt) <= Date.parse(spec.startsAt)) return bad("end_time", "must be after start_time");
  if (step.kind === "campaign" && spec.mapping.needsApp && Object.keys(asObject(at(b, "measurement_spec"))).length === 0) return bad("measurement_spec", "an app campaign needs ios_app_id or android_app_url");
  if (step.kind === "group") {
    if (Number(at(b, "daily_budget_micro")) < LIMITS.dailyBudgetMicro) return bad("daily_budget_micro", `must be at least ${LIMITS.dailyBudgetMicro}`);
    if (spec.mapping.needsPixel && !at(b, "pixel_id")) return bad("pixel_id", "is needed for this optimization goal");
  }
  if (step.kind === "creative") {
    const headline = text(at(b, "headline"));
    if (length(headline) > LIMITS.headline) return bad("headline", `length must be between 1 and ${LIMITS.headline}`);
    if (/\p{Lu}/u.test(headline) && !/\p{Ll}/u.test(headline)) return bad("headline", "may not be in capital letters only");
    if (length(at(b, "brand_name")) > LIMITS.brand) return bad("brand_name", `length must be between 1 and ${LIMITS.brand}`);
    if (at(b, "type") === "WEB_VIEW") {
      const link = text(at(b, "web_view_properties.url"));
      if (!link.startsWith("https://") || link.length > LIMITS.link) return bad("web_view_properties.url", `must be an https address of at most ${LIMITS.link} characters`);
    }
  }
  return null;
}
