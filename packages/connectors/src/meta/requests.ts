import type { AudienceTargeting } from "@marketone/core";
import {
  allAds, allowedAudience, androidStoreUrl, asObject, at, buttonWord, categoryLimit, compact, declaredCategories, digits, fileName, filePart, firstMissing, framesOf, goalParams, iosStoreUrl, KEY, lookupId, minorUnits, oneGender, param, pickMedia, ref, siteDomain,
  StepList, storeParams, taggedLink, text, zoned, type RequestProblem,
} from "../base/index.ts";
import type { LaunchAd, LaunchGroup, LaunchSpec, MediaFile, PlannedRequest, SentRequest } from "../types.ts";
import { ADVANTAGE_AGE, BIDS_WITH_AMOUNT, BUTTON_ALIASES, BUTTONS, CAROUSEL_ASPECTS, config, DSA_COUNTRIES, PLACEMENTS, SINGLE_ASPECTS, SPECIAL_CATEGORIES, WHOLE_UNIT_CURRENCIES } from "./config.ts";

const JSON_BODY = { method: "POST", contentType: "application/json" } as const;

export const budgetUnits = (value: number, currency: string): number => (WHOLE_UNIT_CURRENCIES.has(currency) ? Math.round(value) : minorUnits(value, currency));
/** 2026-12-14T09:00:00+0300 */
const time = (iso: string, timezone: string): string => zoned(iso, timezone).replace(/:(\d{2})$/, "$1");
const pageId = (spec: LaunchSpec): string => text(spec.connection.extra.pageId, spec.connection.profileId ?? "");
const categories = (spec: LaunchSpec): string[] => declaredCategories(spec, SPECIAL_CATEGORIES);
/** Ads declared under this category also have to be marked as political one by one. */
const POLITICS = "ISSUES_ELECTIONS_POLITICS";
const tracksPixel = (spec: LaunchSpec): boolean => spec.mapping.needsPixel && spec.connection.pixelId !== null;

const storeLink = (spec: LaunchSpec): string | null =>
  spec.appIds.ios ? iosStoreUrl(spec.appIds.ios) : spec.appIds.android ? androidStoreUrl(spec.appIds.android) : null;
/** App ads have to open the store listing; everything else opens the tagged landing page. */
const destination = (spec: LaunchSpec, ad: LaunchAd): string => (spec.mapping.needsApp ? storeLink(spec) : null) ?? taggedLink(spec, ad);

/** What the ad set is paid to get more of: an event on the pixel, an install, or the Page itself. */
function promotedObject(spec: LaunchSpec): Record<string, string> | null {
  const { mapping, connection } = spec;
  const wanted = goalParams(spec, "group").promoted_object;
  if (mapping.needsPixel) return compact({ pixel_id: connection.pixelId ?? "", custom_event_type: param(asObject(wanted), "custom_event_type") ?? mapping.resultEvent?.toUpperCase() });
  if (mapping.needsApp) return compact({ application_id: text(connection.extra.applicationId), object_store_url: storeLink(spec) });
  return wanted === "page_id" ? { page_id: pageId(spec) } : null;
}

/** Meta widens the audience by itself when Advantage+ is on, so it stays off as soon as the plan asks for something stricter. */
function advantageAudience(spec: LaunchSpec, t: AudienceTargeting): 0 | 1 {
  const wanted = at(goalParams(spec, "group"), "targeting_automation.advantage_audience") === 1;
  const open = t.broad && !oneGender(t.genders) && t.ageMax >= ADVANTAGE_AGE.max && t.ageMin >= ADVANTAGE_AGE.minFrom && t.ageMin <= ADVANTAGE_AGE.minTo;
  return wanted && open ? 1 : 0;
}

export function targeting(spec: LaunchSpec, planned: AudienceTargeting): Record<string, unknown> {
  const c = spec.connection;
  const t = allowedAudience(spec, planned);
  const gender = oneGender(t.genders);
  const radius = categoryLimit(spec)?.min_radius_km;
  const around = typeof radius === "number" ? { radius, distance_unit: "kilometer" } : {};
  const interests = t.interests.map((name) => ({ id: lookupId(c, "interests", name, () => digits(`meta|interest|${name}`, 13, "6003")), name }));
  const excluded = Array.isArray(spec.advanced.excludedAudiences) ? spec.advanced.excludedAudiences.map((id) => ({ id: String(id) })) : [];
  return compact({
    // Meta refuses overlapping places, so named cities replace the country around them.
    geo_locations: t.cities.length > 0
      ? { cities: t.cities.map((name) => ({ key: lookupId(c, "cities", name, () => digits(`meta|city|${name}`, 7, "2")), name, ...around })), location_types: ["home", "recent"] }
      : { countries: t.countries, location_types: ["home", "recent"] },
    age_min: t.ageMin, age_max: t.ageMax,
    genders: gender ? [gender === "male" ? 1 : 2] : null,
    locales: t.languages.length > 0 ? t.languages.map((name) => Number(lookupId(c, "languages", name, () => digits(`meta|locale|${name}`, 2, "1")))) : null,
    flexible_spec: interests.length > 0 ? [{ interests }] : null,
    excluded_custom_audiences: excluded.length > 0 ? excluded : null,
    user_os: storeParams(spec).user_os,
    ...asObject(goalParams(spec, "group").targeting),
    targeting_automation: { advantage_audience: advantageAudience(spec, t) },
  });
}

/** "7d_click_1d_view" to the list Meta wants on the ad set. */
export function attributionSpec(setting: string): { event_type: string; window_days: number }[] {
  return [...setting.matchAll(/(\d+)d_(click|view)/g)].map((m) => ({ event_type: m[2] === "view" ? "VIEW_THROUGH" : "CLICK_THROUGH", window_days: Number(m[1]) }));
}

function adSet(spec: LaunchSpec, g: LaunchGroup): Record<string, unknown> {
  const { connection: c, mapping, advanced } = spec;
  const { promoted_object: _, targeting: __, targeting_automation: ___, attribution_spec: attribution, ...extra } = goalParams(spec, "group");
  const inEu = g.targeting.countries.some((x) => DSA_COUNTRIES.has(x));
  const legalName = spec.advertiserLegalName ?? spec.brandName;
  const chosenWindow = param(advanced, "attributionWindow");
  const cap = typeof advanced.frequencyCap === "number" && mapping.optimization === "REACH" ? advanced.frequencyCap : null;
  // Without a strategy Meta assumes a bid cap and then asks for the bid.
  const strategy = param(advanced, "bidStrategy") ?? param(extra, "bid_strategy") ?? "LOWEST_COST_WITHOUT_CAP";
  const bid = BIDS_WITH_AMOUNT.has(strategy) && typeof advanced.bidAmount === "number" && advanced.bidAmount > 0 ? budgetUnits(advanced.bidAmount, c.currency) : null;
  return compact({
    name: g.name, campaign_id: ref(KEY.campaign), status: "PAUSED", daily_budget: budgetUnits(g.dailyBudget, c.currency),
    billing_event: mapping.billingEvent, optimization_goal: mapping.optimization,
    start_time: time(spec.startsAt, c.timezone), end_time: time(spec.endsAt, c.timezone),
    ...extra,
    bid_strategy: strategy, bid_amount: bid,
    targeting: targeting(spec, g.targeting), promoted_object: promotedObject(spec),
    attribution_spec: tracksPixel(spec) ? (chosenWindow ? attributionSpec(chosenWindow) : attribution ?? attributionSpec(config.defaultAttribution)) : null,
    frequency_control_specs: cap === null ? null : [{ event: "IMPRESSIONS", interval_days: 7, max_frequency: cap }],
    dsa_beneficiary: inEu ? text(c.extra.dsaBeneficiary, legalName) : null, dsa_payor: inEu ? text(c.extra.dsaPayor, legalName) : null,
  });
}

interface Slot { label: string; file: MediaFile; spec: Record<string, readonly string[]> | null }
/** Meta's own way of writing "everyone else": a rule that only names the full age range. */
const EVERYWHERE_ELSE = { age_min: 13, age_max: ADVANTAGE_AGE.max };

/** One file per group of placements. Groups that would show the same file are folded into the catch-all. */
export function slotsFor(media: MediaFile[], kind: "image" | "video"): Slot[] {
  const slots: Slot[] = [];
  const fallback = pickMedia(media, kind, PLACEMENTS.at(-1)?.preferred ?? SINGLE_ASPECTS);
  for (const p of PLACEMENTS) {
    const file = p.spec === null ? fallback : p.preferred.map((a) => media.find((m) => m.kind === kind && m.aspect === a)).find(Boolean);
    if (file && (p.spec === null || file.assetId !== fallback?.assetId)) slots.push({ label: p.label, file, spec: p.spec });
  }
  return slots;
}

function creative(spec: LaunchSpec, ad: LaunchAd, upload: (m: MediaFile) => string): Record<string, unknown> {
  const copy = ad.copy.platforms.meta;
  const link = destination(spec, ad);
  const button = param(goalParams(spec, "ad"), "call_to_action") ?? copy?.button ?? "";
  const call_to_action = { type: buttonWord(button, BUTTONS, BUTTON_ALIASES, "LEARN_MORE"), value: { link } };
  const identity = compact({ page_id: pageId(spec), instagram_user_id: spec.connection.extra.instagramId as string | undefined });
  const words = { message: copy?.body ?? "", name: copy?.headline ?? "" };
  const common = {
    name: ad.name, ...(categories(spec).includes(POLITICS) ? { authorization_category: "POLITICAL" } : {}),
    // Meta turns these on by default, and both change an ad after the user approved it.
    contextual_multi_ads: { enroll_status: "OPT_OUT" },
    degrees_of_freedom_spec: { creative_features_spec: { product_extensions: { enroll_status: "OPT_OUT" }, adapt_to_placement: { enroll_status: "OPT_OUT" } } },
  };

  const frames = ad.format === "carousel" ? framesOf(ad.media, CAROUSEL_ASPECTS) : [];
  if (frames.length > 1) {
    const child_attachments = frames.map((f) => ({ link, image_hash: ref(upload(f)), name: words.name, call_to_action }));
    return { ...common, object_story_spec: { ...identity, link_data: compact({ link, message: words.message, caption: copy?.displayUrl, child_attachments, multi_share_optimized: false, call_to_action }) } };
  }

  const kind = ad.media.some((m) => m.kind === "video") ? "video" : "image";
  const slots = slotsFor(ad.media, kind);
  const poster = (m: MediaFile): string | null => { const p = pickMedia(ad.media, "poster", [m.aspect]); return p ? ref(upload(p)) : null; };
  if (slots.length > 1) {
    const asset = (s: Slot): Record<string, unknown> => kind === "video"
      ? compact({ video_id: ref(upload(s.file)), thumbnail_hash: poster(s.file), adlabels: [{ name: s.label }] })
      : { hash: ref(upload(s.file)), adlabels: [{ name: s.label }] };
    return {
      ...common,
      object_story_spec: identity,
      asset_feed_spec: {
        ad_formats: [kind === "video" ? "SINGLE_VIDEO" : "SINGLE_IMAGE"], optimization_type: "PLACEMENT",
        [kind === "video" ? "videos" : "images"]: slots.map(asset),
        bodies: [{ text: words.message }], titles: [{ text: words.name }],
        link_urls: [compact({ website_url: link, display_url: copy?.displayUrl })], call_to_action_types: [call_to_action.type],
        asset_customization_rules: slots.map((s, i) => ({ priority: i + 1, customization_spec: s.spec ?? EVERYWHERE_ELSE, [kind === "video" ? "video_label" : "image_label"]: { name: s.label } })),
      },
    };
  }

  const file = slots[0]?.file;
  if (file && kind === "video") {
    return { ...common, object_story_spec: { ...identity, video_data: compact({ video_id: ref(upload(file)), image_hash: poster(file), title: words.name, message: words.message, call_to_action }) } };
  }
  return { ...common, object_story_spec: { ...identity, link_data: compact({ link, ...words, caption: copy?.displayUrl, image_hash: file ? ref(upload(file)) : null, call_to_action }) } };
}

export function buildRequests(spec: LaunchSpec): PlannedRequest[] {
  const { connection: c, mapping } = spec;
  const account = `${config.baseUrl}/${c.accountId}`;
  const list = new StepList();
  const special = categories(spec);

  list.add({
    ...JSON_BODY, key: KEY.campaign, kind: "campaign", level: "campaign", label: "Create the campaign, paused", url: `${account}/campaigns`,
    body: compact({
      name: spec.name, objective: mapping.objective, status: "PAUSED",
      special_ad_categories: special, special_ad_category_country: special.length > 0 ? [...new Set(spec.groups.flatMap((g) => g.targeting.countries))] : null,
      // Budgets sit on the ad sets, so the campaign carries none and does not share them out.
      is_adset_budget_sharing_enabled: false, ...goalParams(spec, "campaign"),
      promoted_object: storeParams(spec).promoted_object_level === "campaign" ? promotedObject(spec) : null,
    }),
  });
  for (const g of spec.groups) {
    list.add({ ...JSON_BODY, key: KEY.group(g.groupId), kind: "group", level: "group", groupId: g.groupId, label: `Create the ad set "${g.name}", paused`, url: `${account}/adsets`, body: adSet(spec, g), dependsOn: [KEY.campaign] });
  }
  for (const { ad, groupId } of allAds(spec)) {
    const uploads: string[] = [];
    const upload = (m: MediaFile): string => {
      const key = KEY.media(m.assetId);
      const name = fileName(m);
      list.add(m.kind === "video"
        ? { ...JSON_BODY, key, kind: "media", label: `Upload the ${m.aspect} video`, url: `${account}/advideos`, body: { name, file_url: m.url } }
        : { method: "POST", contentType: "multipart/form-data", key, kind: "media", label: `Upload the ${m.aspect} ${m.kind === "poster" ? "video cover" : "image"}`, url: `${account}/adimages`, body: { filename: filePart(m) } });
      if (!uploads.includes(key)) uploads.push(key);
      return key;
    };
    const body = creative(spec, ad, upload);
    list.add({ ...JSON_BODY, key: KEY.creative(ad.adId), kind: "creative", groupId, adId: ad.adId, label: `Build the creative for "${ad.name}"`, url: `${account}/adcreatives`, body, dependsOn: uploads });
    list.add({
      ...JSON_BODY, key: KEY.ad(ad.adId), kind: "ad", level: "ad", groupId, adId: ad.adId, label: `Create the ad "${ad.name}", paused`, url: `${account}/ads`,
      body: compact({
        name: ad.name, adset_id: ref(KEY.group(groupId)), creative: { creative_id: ref(KEY.creative(ad.adId)) }, status: "PAUSED",
        conversion_domain: tracksPixel(spec) ? siteDomain(ad.link) : null,
        tracking_specs: tracksPixel(spec) ? [{ "action.type": ["offsite_conversion"], fb_pixel: [c.pixelId] }] : null,
      }),
      dependsOn: [KEY.group(groupId), KEY.creative(ad.adId)],
    });
  }
  return list.steps;
}

const REQUIRED: Partial<Record<PlannedRequest["kind"], readonly string[]>> = {
  campaign: ["name", "objective", "status"],
  group: ["name", "campaign_id", "billing_event", "optimization_goal", "targeting.geo_locations", "targeting.targeting_automation.advantage_audience"],
  creative: ["name", "object_story_spec.page_id"],
  ad: ["name", "adset_id", "creative.creative_id", "status"],
};

/** The refusals Meta documents for these calls. */
export function checkRequest(step: PlannedRequest, sent: SentRequest, spec: LaunchSpec): RequestProblem | null {
  const b = sent.body;
  const bad = (field: string, message: string, subcode?: string): RequestProblem => ({ code: "100", field, message, ...(subcode ? { subcode } : {}) });
  const missing = firstMissing(b, REQUIRED[step.kind] ?? []);
  if (missing) return bad(missing, `The parameter ${missing} is required.`);
  if (step.kind === "campaign" && !Array.isArray(at(b, "special_ad_categories"))) return bad("special_ad_categories", "The parameter special_ad_categories is required.");
  if (step.kind === "group") {
    const budget = Number(at(b, "daily_budget"));
    if (!(budget > 0)) return bad("daily_budget", "The budget must be more than zero.");
    if (BIDS_WITH_AMOUNT.has(text(at(b, "bid_strategy"))) && !at(b, "bid_amount")) return bad("bid_amount", "This bid strategy needs an amount.");
    if (Date.parse(spec.endsAt) <= Date.parse(spec.startsAt)) return { code: "1487033", field: "end_time", message: "The end date must be after the start date." };
    const eu = spec.groups.find((g) => g.groupId === step.groupId)?.targeting.countries.some((x) => DSA_COUNTRIES.has(x));
    if (eu && !at(b, "dsa_beneficiary")) return bad("dsa_beneficiary", "Say who benefits from ads shown in the EU.", "3858081");
    if (eu && !at(b, "dsa_payor")) return bad("dsa_payor", "Say who pays for ads shown in the EU.", "3858079");
    const pixelGap = spec.mapping.needsPixel ? firstMissing(b, ["promoted_object.pixel_id", "promoted_object.custom_event_type"]) : null;
    if (pixelGap) return bad(pixelGap, "Conversion ad sets need a pixel and an event.");
    const appGap = spec.mapping.needsApp ? firstMissing(b, ["promoted_object.application_id", "promoted_object.object_store_url"]) : null;
    if (appGap) return bad(appGap, "App ad sets need the app and its store link.");
  }
  if (step.kind === "creative") {
    const story = at(b, "object_story_spec");
    const call = at(story, "link_data.call_to_action.value.link");
    if (call !== undefined && call !== at(story, "link_data.link")) return bad("object_story_spec.link_data.link", "The link must match the button's link.");
  }
  return null;
}
