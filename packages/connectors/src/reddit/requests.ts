import type { AudienceTargeting } from "@marketone/core";
import {
  allAds, allowedAudience, androidStoreUrl, asArray, asObject, at, buttonWord, compact, digits, fileName, firstMissing, framesOf, goalParams, iosStoreUrl, KEY, lookupId, micros, oneGender, param, pickMedia, ref, siteDomain, slug, StepList, storeOf, storeParams,
  taggedLink, text, type RequestProblem,
} from "../base/index.ts";
import type { LaunchAd, LaunchGroup, LaunchSpec, MediaFile, PlannedRequest, SentRequest } from "../types.ts";
import { ASPECTS, BUTTON_ALIASES, BUTTONS, config, LANGUAGES, LIMITS } from "./config.ts";

const POST = { method: "POST", contentType: "application/json" } as const;
const url = (path: string): string => `${config.baseUrl}${path}`;
const time = (iso: string): string => `${new Date(iso).toISOString().slice(0, 19)}Z`;

const appId = (spec: LaunchSpec): string | null => { const store = spec.mapping.needsApp ? storeOf(spec) : null; return store && spec.appIds[store]; };
/** App campaigns name the app on the campaign and again on each ad group. */
const appOn = (spec: LaunchSpec, object: "campaign" | "group"): string | null => (asArray(spec.mapping.params.app_id_on).includes(object) ? appId(spec) : null);

/** Reddit has no age setting on an ad group, so the ages in the plan cannot be sent. */
function targeting(spec: LaunchSpec, planned: AudienceTargeting): Record<string, unknown> {
  const c = spec.connection;
  const t = allowedAudience(spec, planned);
  const languages = [...new Set(t.languages.map((l) => l.slice(0, 2).toUpperCase()))].filter((l) => LANGUAGES.has(l));
  const excluded = spec.advanced.excludedAudiences;
  return compact({
    geolocations: t.cities.length > 0 ? t.cities.map((name) => lookupId(c, "cities", name, () => `${t.countries[0] ?? "US"}:${digits(`reddit|city|${name}`, 7, "5")}`)) : t.countries,
    communities: t.communities.length > 0 ? t.communities.map((x) => x.replace(/^\/?r\//, "")) : null,
    interests: t.interests.length > 0 ? t.interests.map((name) => lookupId(c, "interests", name, () => `${slug(name).replace(/-/g, "_")}_v2`)) : null,
    keywords: t.keywords.length > 0 ? t.keywords : null, gender: oneGender(t.genders)?.toUpperCase(), languages: languages.length > 0 ? languages : null,
    excluded_custom_audience_ids: Array.isArray(excluded) && excluded.length > 0 ? excluded.map(String) : null, expand_targeting: t.broad, ...asObject(storeParams(spec).targeting),
  });
}

function adGroup(spec: LaunchSpec, g: LaunchGroup): Record<string, unknown> {
  const { connection: c, mapping } = spec;
  const { targeting: own, ...extra } = goalParams(spec, "group");
  const body = compact({
    campaign_id: ref(KEY.campaign), name: g.name, configured_status: "PAUSED", bid_type: mapping.billingEvent, ...extra, goal_value: micros(g.dailyBudget), start_time: time(spec.startsAt), end_time: time(spec.endsAt),
    conversion_pixel_id: c.pixelId ?? "", app_id: appOn(spec, "group"), targeting: { ...targeting(spec, g.targeting), ...asObject(own) },
  });
  // Awareness has no goal event, and Reddit wants that said as null.
  return { ...body, optimization_goal: mapping.optimization || null };
}

const wordKey = (label: string): string => label.toUpperCase().replace(/[^A-Z0-9]+/g, "_");
const LABELS = new Map(BUTTONS.map((b) => [wordKey(b), b]));
const buttonLabel = (button: string): string => LABELS.get(buttonWord(button, [...LABELS.keys()], BUTTON_ALIASES, "LEARN_MORE")) ?? "Learn More";

const storeLink = (spec: LaunchSpec): string | null => (!spec.mapping.needsApp ? null : spec.appIds.ios ? iosStoreUrl(spec.appIds.ios) : spec.appIds.android ? androidStoreUrl(spec.appIds.android) : null);
const destination = (spec: LaunchSpec, ad: LaunchAd): string => storeLink(spec) ?? taggedLink(spec, ad);
/** Reddit fetches files from a link, so there is nothing to upload first. */
const asset = (m: MediaFile): Record<string, unknown> => ({ name: fileName(m), media: { type: "URL", url: m.url } });

function creative(spec: LaunchSpec, ad: LaunchAd): Record<string, unknown> {
  const copy = ad.copy.platforms.reddit;
  const link = destination(spec, ad);
  const headline = copy?.headline ?? "", body = copy?.body ?? "";
  const video = pickMedia(ad.media, "video", ASPECTS);
  const image = pickMedia(ad.media, "image", ASPECTS);
  // A text post has no link of its own, so the link goes into the words.
  if (ad.format === "text" || (!video && !image)) return { type: "TEXT", headline, body: [body, link].filter(Boolean).join("\n\n"), text_format: "PLAIN_TEXT" };
  const shown = copy?.displayUrl && !storeLink(spec) && copy.displayUrl.includes(siteDomain(ad.link)) ? copy.displayUrl : null;
  const to = compact({ type: "URL", url: link, display_url: shown, call_to_action: param(goalParams(spec, "creative"), "call_to_action") ?? buttonLabel(copy?.button ?? "") });
  const words = compact({ headline, body: body || null, text_format: body ? "PLAIN_TEXT" : null });
  if (video) {
    const cover = pickMedia(ad.media, "poster", [video.aspect]) ?? image;
    return compact({ type: "VIDEO", ...words, video: asset(video), thumbnail: cover ? asset(cover) : null, destination: to });
  }
  const frames = ad.format === "carousel" ? framesOf(ad.media, ASPECTS) : [];
  if (frames.length > 1) return { type: "CAROUSEL", ...words, carousel: frames.map((f) => ({ image: asset(f), destination: to })) };
  return compact({ type: "IMAGE", ...words, image: image ? asset(image) : null, destination: to });
}

export function buildRequests(spec: LaunchSpec): PlannedRequest[] {
  const { connection: c, mapping } = spec;
  const account = `/ad_accounts/${c.accountId}`;
  const list = new StepList();
  list.add({
    ...POST, key: KEY.campaign, kind: "campaign", level: "campaign", label: "Create the campaign, paused", url: url(`${account}/campaigns`),
    body: { data: compact({ name: spec.name, configured_status: "PAUSED", objective: mapping.objective, funding_instrument_id: param(c.extra, "fundingSourceId"), app_id: appOn(spec, "campaign"), ...goalParams(spec, "campaign") }) },
  });
  for (const g of spec.groups) {
    list.add({ ...POST, key: KEY.group(g.groupId), kind: "group", level: "group", groupId: g.groupId, label: `Create the ad group "${g.name}", paused`, url: url(`${account}/ad_groups`), body: { data: adGroup(spec, g) }, dependsOn: [KEY.campaign] });
  }
  for (const { ad, groupId } of allAds(spec)) {
    const post = creative(spec, ad);
    const key = KEY.creative(ad.adId);
    const job = list.add({
      ...POST, key: `${key}:job`, kind: "creative", groupId, adId: ad.adId, label: `Ask Reddit to build the post for "${ad.name}"`, url: url(`/profiles/${c.profileId ?? ""}/structured_posts/jobs`),
      body: { data: { allow_comments: goalParams(spec, "creative").allow_comments === true, creative: post } },
    });
    list.add({ method: "GET", contentType: "application/json", key, kind: "creative", groupId, adId: ad.adId, label: `Collect the post for "${ad.name}"`, url: url(`/structured_posts/jobs/${ref(job)}`), body: null, dependsOn: [job] });
    list.add({
      ...POST, key: KEY.ad(ad.adId), kind: "ad", level: "ad", groupId, adId: ad.adId, label: `Create the ad "${ad.name}", paused`, url: url(`${account}/ads`),
      // For anything but a text post, the click link has to match the link in the post.
      body: { data: compact({ ad_group_id: ref(KEY.group(groupId)), name: ad.name, configured_status: "PAUSED", post_id: ref(key), click_url: post.type === "TEXT" ? null : destination(spec, ad) }) }, dependsOn: [KEY.group(groupId), key],
    });
  }
  return list.steps;
}

const REQUIRED: Partial<Record<PlannedRequest["kind"], readonly string[]>> = {
  campaign: ["name", "configured_status", "objective"],
  group: ["campaign_id", "name", "bid_strategy", "bid_type", "conversion_pixel_id", "goal_type", "goal_value", "start_time"],
  creative: ["creative.type", "creative.headline"],
  ad: ["ad_group_id", "name", "configured_status", "post_id"],
};
const CREATIVE_PARTS: Readonly<Record<string, readonly string[]>> = {
  IMAGE: ["image.media.url", "destination.url"], VIDEO: ["video.media.url", "thumbnail.media.url"], CAROUSEL: ["carousel.0.image.media.url", "carousel.0.destination.url"], TEXT: ["body", "text_format"],
};
const length = (v: unknown): number => [...text(v)].length;

/** The refusals Reddit documents for these calls. */
export function checkRequest(step: PlannedRequest, sent: SentRequest, spec: LaunchSpec): RequestProblem | null {
  if (sent.method === "GET") return null;
  const b = at(sent.body, "data");
  const bad = (field: string, message: string): RequestProblem => ({ code: "400", field, message });
  const missing = firstMissing(b, REQUIRED[step.kind] ?? []);
  if (missing) return bad(missing, "This field is required.");
  if (step.level) {
    const size = length(at(b, "name"));
    if (size > LIMITS.name || (step.kind !== "ad" && size < LIMITS.nameMin)) return bad("name", `Must be between ${LIMITS.nameMin} and ${LIMITS.name} characters.`);
  }
  if (step.kind === "group") {
    if (!(Number(at(b, "goal_value")) > 0)) return bad("goal_value", "Must be greater than 0.");
    if (Date.parse(spec.endsAt) <= Date.parse(spec.startsAt)) return bad("end_time", "Must be after start_time.");
    if (/^(CONVERSIONS|APP_INSTALLS)$/.test(spec.mapping.objective) && !at(b, "optimization_goal")) return bad("optimization_goal", "This field is required for the campaign's objective.");
  }
  if (step.kind !== "ad" && step.kind !== "creative" && spec.mapping.needsApp && !at(b, "app_id")) return bad("app_id", "This field is required for app install campaigns.");
  if (step.kind === "creative") {
    const post = at(b, "creative");
    const gap = firstMissing(post, CREATIVE_PARTS[text(at(post, "type"))] ?? []);
    if (gap) return bad(`creative.${gap}`, "This field is required.");
    if (length(at(post, "headline")) > LIMITS.headline) return bad("creative.headline", `Must be at most ${LIMITS.headline} characters.`);
    if (length(at(post, "body")) > LIMITS.body) return bad("creative.body", `Must be at most ${LIMITS.body} characters.`);
  }
  return null;
}
