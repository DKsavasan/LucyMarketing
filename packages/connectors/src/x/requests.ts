import { nearestBracket, type AudienceTargeting } from "@marketone/core";
import {
  allAds, allowedAudience, androidStoreUrl, asArray, asObject, at, buttonWord, categoryLimit, compact, digits, filePart, firstMissing, framesOf, goalParams, hex, iosStoreUrl, KEY, lookupId, micros, oneGender, param, pickMedia, ref, StepList,
  taggedLink, text, type RequestProblem,
} from "../base/index.ts";
import type { LaunchAd, LaunchGroup, LaunchSpec, MediaFile, PlannedRequest, SentRequest } from "../types.ts";
import { AGE_BRACKETS, APP_BUTTONS, BUTTON_ALIASES, config, IMAGE_ASPECTS, LIMITS, MEDIA_URL, PART_BYTES, VIDEO_ASPECTS } from "./config.ts";

const FORM = { method: "POST", contentType: "application/x-www-form-urlencoded" } as const;
const JSON_BODY = { method: "POST", contentType: "application/json" } as const;
const FILE = { method: "POST", contentType: "multipart/form-data" } as const;
export const time = (v: string | Date): string => `${new Date(v).toISOString().slice(0, 19)}Z`;
const account = (spec: LaunchSpec, path: string): string => `${config.baseUrl}/accounts/${spec.connection.accountId}/${path}`;
const cut = (words: string, max: number): string => [...words].slice(0, max).join("");
/** Form parameters hold text only, and a list is one text with commas. */
const form = (values: Record<string, unknown>): Record<string, string> => Object.fromEntries(Object.entries(compact(values)).map(([k, v]) => [k, Array.isArray(v) ? v.join(",") : String(v)]));

function campaign(spec: LaunchSpec): Record<string, string> {
  return form({
    funding_instrument_id: param(spec.connection.extra, "fundingSourceId"), name: spec.name, ...goalParams(spec, "campaign"), entity_status: "PAUSED",
    // Each ad group has its own budget. X also wants one on the campaign, and it caps them all together.
    daily_budget_amount_local_micro: micros(spec.groups.reduce((sum, g) => sum + g.dailyBudget, 0)),
  });
}

function lineItem(spec: LaunchSpec, g: LaunchGroup): Record<string, string> {
  const { connection: c, mapping } = spec;
  const pixelField = param(mapping.params, "pixel_field");
  const apps = mapping.needsApp ? Object.entries(asObject(mapping.params.app_id_fields)).map(([store, field]) => [String(field), store === "ios" ? spec.appIds.ios : spec.appIds.android]) : [];
  return form({
    campaign_id: ref(KEY.campaign), name: g.name, objective: mapping.objective, goal: mapping.optimization, ...goalParams(spec, "group"), entity_status: "PAUSED", daily_budget_amount_local_micro: micros(g.dailyBudget),
    start_time: time(spec.startsAt), end_time: time(spec.endsAt), ...(pixelField ? { [pixelField]: c.pixelId } : {}), ...Object.fromEntries(apps),
    audience_expansion: g.targeting.broad && categoryLimit(spec)?.auto_expansion !== false ? "BROAD" : null,
  });
}

const ageValue = ([from, to]: readonly [number, number]): string => (to >= 65 ? `AGE_OVER_${from}` : `AGE_${from}_TO_${to}`);

/** One object per value. X takes a list of them in one call, and accepts or refuses the list as a whole. */
function targeting(spec: LaunchSpec, g: LaunchGroup): unknown[] {
  const c = spec.connection;
  const t: AudienceTargeting = allowedAudience(spec, g.targeting);
  const place = (kind: "countries" | "cities", name: string): string => lookupId(c, kind, name, () => hex(`x|${kind}|${name}`, 16));
  const age = nearestBracket([t.ageMin, t.ageMax], AGE_BRACKETS), gender = oneGender(t.genders);
  const all: [string, string][] = [
    ...(t.cities.length > 0 ? t.cities.map((name) => place("cities", name)) : t.countries.map((iso) => place("countries", iso))).map((v): [string, string] => ["LOCATION", v]),
    ...(age ? [["AGE", ageValue(age)] as [string, string]] : []), ...(gender ? [["GENDER", gender === "male" ? "1" : "2"] as [string, string]] : []),
    ...[...new Set(t.languages.map((l) => l.slice(0, 2).toLowerCase()))].map((l): [string, string] => ["LANGUAGE", l]),
    ...t.interests.map((name): [string, string] => ["INTEREST", lookupId(c, "interests", name, () => digits(`x|interest|${name}`, 5, "1"))]), ...t.keywords.map((word): [string, string] => ["BROAD_KEYWORD", word]),
  ];
  return all.map(([targeting_type, targeting_value]) => ({ operation_type: "Create", params: { line_item_id: ref(KEY.group(g.groupId)), targeting_type, operator_type: "EQ", targeting_value } }));
}

/** A picture is one call. A video is opened, sent in parts, closed, and can be used once X has processed it. Returns the step whose ID is the media key. */
function upload(list: StepList, m: MediaFile): string {
  const key = KEY.media(m.assetId);
  if (m.kind !== "video") return list.add({ ...FILE, key, kind: "media", label: `Upload the ${m.aspect} image`, url: MEDIA_URL, body: { media: filePart(m), media_category: "tweet_image" } });
  const bytes = m.bytes ?? 0;
  const opened = list.add({ ...JSON_BODY, key: `${key}:init`, kind: "media", label: `Start uploading the ${m.aspect} video`, url: `${MEDIA_URL}/initialize`, body: { media_type: m.mime, total_bytes: bytes, media_category: "amplify_video" } });
  const one = `${MEDIA_URL}/${ref(opened)}`;
  const parts = Array.from({ length: Math.max(1, Math.ceil(bytes / PART_BYTES)) }, (_, i) => list.add({
    ...FILE, key: `${key}:append-${i}`, kind: "media", label: `Upload part ${i + 1} of the ${m.aspect} video`, url: `${one}/append`,
    body: { segment_index: i, media: bytes > PART_BYTES ? { ...filePart(m), bytes: [i * PART_BYTES, Math.min((i + 1) * PART_BYTES, bytes) - 1] } : filePart(m) }, dependsOn: [opened],
  }));
  const closed = list.add({ ...JSON_BODY, key: `${key}:finalize`, kind: "media", label: `Finish uploading the ${m.aspect} video`, url: `${one}/finalize`, body: null, dependsOn: [opened, ...parts] });
  return list.add({ method: "GET", contentType: "application/json", key, kind: "media", label: `Wait until X has processed the ${m.aspect} video`, url: `${MEDIA_URL}?command=STATUS&media_id=${ref(opened)}`, body: null, dependsOn: [opened, closed] });
}

const storeLink = (spec: LaunchSpec): string | null => (!spec.mapping.needsApp ? null : spec.appIds.ios ? iosStoreUrl(spec.appIds.ios) : spec.appIds.android ? androidStoreUrl(spec.appIds.android) : null);

/** The picture with its title and link. An app card has a button instead of a title. */
function card(spec: LaunchSpec, ad: LaunchAd, mediaKeys: string[]): Record<string, unknown> {
  const copy = ad.copy.platforms.x;
  const media = mediaKeys.length > 1 ? { type: "SWIPEABLE_MEDIA", media_keys: mediaKeys.map(ref) } : { type: "MEDIA", media_key: ref(mediaKeys[0] ?? "") };
  const { ios, android } = spec.appIds;
  const action = spec.mapping.needsApp
    ? {
      type: "BUTTON", label: { type: "ENUM", value: buttonWord(copy?.button ?? "", APP_BUTTONS, BUTTON_ALIASES, param(goalParams(spec, "creative"), "button") ?? "INSTALL") },
      destination: compact({ type: "APP", country_code: spec.groups[0]?.targeting.countries[0] ?? "US", iphone_app_id: ios?.replace(/^id/, ""), googleplay_app_id: android }),
    }
    : { type: "DETAILS", title: copy?.headline || spec.brandName, destination: { type: "WEBSITE", url: taggedLink(spec, ad) } };
  return { name: cut(ad.name, LIMITS.shortName), components: [media, action] };
}

export function buildRequests(spec: LaunchSpec): PlannedRequest[] {
  const { connection: c } = spec;
  const list = new StepList();
  list.add({ ...FORM, key: KEY.campaign, kind: "campaign", level: "campaign", label: "Create the campaign, paused", url: account(spec, "campaigns"), body: campaign(spec) });
  const targeted = new Map<string, string>();
  for (const g of spec.groups) {
    const key = KEY.group(g.groupId);
    list.add({ ...FORM, key, kind: "group", level: "group", groupId: g.groupId, label: `Create the ad group "${g.name}", paused`, url: account(spec, "line_items"), body: lineItem(spec, g), dependsOn: [KEY.campaign] });
    targeted.set(g.groupId, list.add({
      ...JSON_BODY, key: `${key}:targeting`, kind: "group", groupId: g.groupId, label: `Set who sees "${g.name}"`, url: `${config.baseUrl}/batch/accounts/${c.accountId}/targeting_criteria`, body: targeting(spec, g), dependsOn: [key],
    }));
  }
  for (const { ad, groupId } of allAds(spec)) {
    const video = pickMedia(ad.media, "video", VIDEO_ASPECTS), image = pickMedia(ad.media, "image", IMAGE_ASPECTS);
    const frames = ad.format === "carousel" ? framesOf(ad.media, IMAGE_ASPECTS) : [];
    const files = ad.format === "text" ? [] : frames.length > 1 ? frames : video ? [video] : image ? [image] : [];
    const mediaKeys = files.map((m) => upload(list, m));
    const key = KEY.creative(ad.adId);
    const cardKey = mediaKeys.length > 0
      ? list.add({ ...JSON_BODY, key: `${key}:card`, kind: "creative", groupId, adId: ad.adId, label: `Build the card for "${ad.name}"`, url: account(spec, "cards"), body: card(spec, ad, mediaKeys), dependsOn: mediaKeys })
      : null;
    const body = ad.copy.platforms.x?.body ?? "";
    list.add({
      ...FORM, key, kind: "creative", groupId, adId: ad.adId, label: `Write the post for "${ad.name}"`, url: account(spec, "tweet"), dependsOn: cardKey ? [cardKey] : [],
      // nullcast keeps the post off the account's own page. A post has a card or a link in its text, never both.
      body: form({ as_user_id: c.profileId, text: cardKey ? body : [body, storeLink(spec) ?? taggedLink(spec, ad)].filter(Boolean).join("\n\n"), card_uri: cardKey ? ref(cardKey) : null, nullcast: true, name: cut(ad.name, LIMITS.shortName) }),
    });
    const groupKey = KEY.group(groupId);
    list.add({
      ...FORM, key: KEY.ad(ad.adId), kind: "ad", level: "ad", groupId, adId: ad.adId, label: `Put "${ad.name}" in its ad group`, url: account(spec, "promoted_tweets"), body: form({ line_item_id: ref(groupKey), tweet_ids: ref(key) }),
      dependsOn: [groupKey, targeted.get(groupId) ?? groupKey, key],
    });
  }
  return list.steps;
}

const REQUIRED: Readonly<Record<string, readonly string[]>> = {
  campaigns: ["name", "daily_budget_amount_local_micro"], line_items: ["campaign_id", "objective", "product_type", "placements", "start_time", "end_time"], tweet: ["as_user_id", "text"], promoted_tweets: ["line_item_id", "tweet_ids"], cards: ["name", "components"],
};
const length = (v: unknown): number => [...text(v)].length;

/** The refusals X documents for these calls. */
export function checkRequest(step: PlannedRequest, sent: SentRequest, spec: LaunchSpec): RequestProblem | null {
  if (step.kind === "media") return null;
  const b = sent.body, call = step.url.split("/").at(-1) ?? "";
  const bad = (field: string, message: string): RequestProblem => ({ code: "INVALID_PARAMETER", field, message });
  if (call === "campaigns" && !at(b, "funding_instrument_id")) return { code: "FUNDING_INSTRUMENT_NOT_FOUND", field: "funding_instrument_id", message: "Funding instrument was not found" };
  const missing = firstMissing(b, REQUIRED[call] ?? []);
  if (missing) return { code: "MISSING_PARAMETER", field: missing, message: `"${missing}" is a required parameter` };
  if (call === "campaigns" || call === "line_items") {
    if (length(at(b, "name")) > LIMITS.name) return bad("name", `"name" must be ${LIMITS.name} characters or fewer`);
    if (!(Number(at(b, "daily_budget_amount_local_micro")) > 0)) return bad("daily_budget_amount_local_micro", `"daily_budget_amount_local_micro" must be greater than 0`);
  }
  if (call === "line_items") {
    if (Date.parse(spec.endsAt) <= Date.parse(spec.startsAt)) return bad("end_time", `"end_time" must be after "start_time"`);
    const pixelField = param(spec.mapping.params, "pixel_field");
    if (at(b, "goal") === "WEBSITE_CONVERSIONS" && pixelField && !at(b, pixelField)) return { code: "MISSING_PARAMETER", field: pixelField, message: `"${pixelField}" is required when goal is WEBSITE_CONVERSIONS` };
    if (spec.mapping.needsApp && !spec.appIds.ios && !spec.appIds.android) return { code: "MISSING_PARAMETER", field: "ios_app_store_identifier", message: "An app store identifier is required for this objective" };
  }
  if (call === "targeting_criteria" && !asArray(b).some((x) => at(x, "params.targeting_type") === "LOCATION")) return bad("targeting_value", "A location is required");
  if (call === "cards") {
    const [media, action] = asArray(at(b, "components"));
    const frames = asArray(at(media, "media_keys")).length, [least, most] = LIMITS.frames;
    if (at(media, "type") === "SWIPEABLE_MEDIA" && (frames < least || frames > most)) return bad("media_keys", `"media_keys" must hold ${least} to ${most} items`);
    if (at(action, "type") === "DETAILS" && (length(at(action, "title")) === 0 || length(at(action, "title")) > LIMITS.title)) return bad("title", `"title" must be between 1 and ${LIMITS.title} characters`);
  }
  if (call === "tweet" && length(text(at(b, "text")).replace(/https?:\/\/\S+/g, "x".repeat(LIMITS.linkInText))) > LIMITS.text) return bad("text", `"text" must be ${LIMITS.text} characters or fewer`);
  return null;
}
