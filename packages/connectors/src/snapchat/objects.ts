import type { EntityLevel, PlainStatus } from "@marketone/core";
import {
  asArray, asObject, asText, at, compact, micros, slug, text, uuid,
  type EntityChange, type EntityRef, type Exchange, type Phase, type PhaseRow, type RequestProblem, type SampleAccount, type SampleAccountInput, type StatusCall, type StatusReading, type StepReading, type StepResponseInput,
} from "../base/index.ts";
import type { Connection, PlannedRequest, SentRequest } from "../types.ts";
import { config, DELIVERY } from "./config.ts";

/** Everything on Snapchat has a UUID, the ad account and the files included. */
export const idFormat = (level: EntityLevel | PlannedRequest["kind"], seed: string): string => uuid(`snapchat|${level}|${seed}`);

export function sampleAccount(i: SampleAccountInput): SampleAccount {
  const id = (what: string): string => uuid(`${i.seed}|${what}`);
  return {
    accountId: id("account"), accountName: `${i.brandName} ads`, currency: i.currency, timezone: i.timezone, pixelId: id("pixel"), pixelStatus: "active", profileId: id("profile"), profileName: i.brandName,
    extra: { organizationId: id("organization"), fundingSourceId: id("funding"), profileHandle: slug(i.brandName).replace(/-/g, ""), appName: i.brandName, appIconMediaId: id("app icon"), accountStatus: "ACTIVE" },
  };
}

type Plural = "campaigns" | "adsquads" | "ads" | "creatives" | "media";
const OBJECT: Record<EntityLevel, { plural: Plural; single: string; parent: string }> = {
  campaign: { plural: "campaigns", single: "campaign", parent: "adaccounts" }, group: { plural: "adsquads", single: "adsquad", parent: "campaigns" }, ad: { plural: "ads", single: "ad", parent: "adsquads" },
};
const SINGLE: Record<Plural, string> = { campaigns: "campaign", adsquads: "adsquad", ads: "ad", creatives: "creative", media: "media" };
const isPlural = (key: string): key is Plural => key in SINGLE;

export const envelope = (seed: string, rest: Record<string, unknown>, status = "SUCCESS"): Record<string, unknown> => ({ request_status: status, request_id: uuid(`request|${seed}`).replace(/-/g, ""), ...rest });
const items = (plural: Plural, objects: Record<string, unknown>[], seed: string): Record<string, unknown> => envelope(seed, { [plural]: objects.map((o) => ({ sub_request_status: "SUCCESS", [SINGLE[plural]]: o })) });

const mediaIn = (url: string): string => /\/media\/([^/]+)\//.exec(url)?.[1] ?? "";
export function stepResponse({ step, sent, id, seed }: StepResponseInput): unknown {
  if (step.kind === "media" && !sent.url.endsWith("/media")) {
    const action = new URL(sent.url).searchParams.get("action"), media = mediaIn(sent.url);
    const next = (a: string): string => `/us/v1/media/${media}/multipart-upload-v2?action=${a}`;
    if (action === "INIT") return envelope(seed, { upload_id: id, add_path: next("ADD"), finalize_path: next("FINALIZE") });
    if (action === "ADD") return envelope(seed, {});
    return envelope(seed, { result: { id: media, media_status: "READY", file_name: at(sent.body, "file.file") } });
  }
  const [plural, sentItems] = Object.entries(asObject(sent.body))[0] ?? [];
  if (!plural || !isPlural(plural)) return envelope(seed, {});
  const state = plural === "media" ? { media_status: "PENDING_UPLOAD" } : plural === "creatives" ? { review_status: "PENDING_REVIEW", packaging_status: "PENDING" } : { delivery_status: ["INVALID_NOT_ACTIVE"] };
  return items(plural, asArray(sentItems).map((x) => ({ id, ...asObject(x), ...state, ...(plural === "ads" ? { review_status: "PENDING" } : {}) })), seed);
}

export function readStep(step: PlannedRequest, response: unknown): StepReading {
  const [plural, list] = Object.entries(asObject(response)).find(([k]) => isPlural(k)) ?? [];
  // Sending the bytes makes nothing new, because registering the file already gave it its ID. The step's own key stands in for one.
  const externalId = plural ? asText(at(list, `0.${SINGLE[plural as Plural]}.id`)) : asText(at(response, "upload_id")) ?? step.key;
  return { externalId, relatedIds: {}, platformStatus: step.level ? "PAUSED" : null };
}

/** Single edits go through the object's parent, as a list of changes. */
function patch(c: Connection, entity: EntityRef, changes: Record<string, unknown>): SentRequest {
  const { plural, parent } = OBJECT[entity.level];
  const holder = entity.level === "campaign" ? c.accountId : entity.parentExternalId;
  if (!holder) throw new Error(`Snapchat needs the ${entity.level === "ad" ? "ad squad" : "campaign"} that ${entity.externalId} sits in before it can be changed`);
  return { method: "PATCH", url: `${config.baseUrl}/${parent}/${holder}/${plural}/${entity.externalId}`, body: Object.entries(changes).map(([field, value]) => ({ op: "replace", path: `/${field}`, value })) };
}

export function setStatus(c: Connection, entity: EntityRef, on: boolean, seed: string): Exchange {
  const status = on ? "ACTIVE" : "PAUSED", isAd = entity.level === "ad";
  const delivery_status = [on ? (isAd ? "INVALID_PENDING_REVIEW_STATUS" : "VALID") : "INVALID_NOT_ACTIVE"];
  return {
    request: patch(c, entity, { status }), platformStatus: on ? (isAd ? "PENDING" : "VALID") : "PAUSED",
    response: items(OBJECT[entity.level].plural, [compact({ id: entity.externalId, status, delivery_status, review_status: isAd && on ? "PENDING" : null })], seed),
  };
}

export function updateEntity(c: Connection, entity: EntityRef, change: EntityChange, seed: string): Exchange {
  const changes = compact({ name: change.name, daily_budget_micro: change.dailyBudget === undefined ? null : micros(change.dailyBudget), end_time: change.endsAt ? new Date(change.endsAt).toISOString() : null });
  return { request: patch(c, entity, changes), response: items(OBJECT[entity.level].plural, [{ id: entity.externalId, ...changes }], seed), platformStatus: null };
}

const get = (path: string): SentRequest => ({ method: "GET", url: `${config.baseUrl}${path}`, body: null });
const NEWEST = "limit=1000&sort=updated_at-desc";
/** Campaigns and ads can be listed for the whole account. Ad squads are only listed per campaign, so each is asked for by itself. */
export function statusCalls(c: Connection, entities: EntityRef[]): StatusCall[] {
  const of = (level: EntityLevel): EntityRef[] => entities.filter((e) => e.level === level);
  const listed = (["campaign", "ad"] as const).filter((level) => of(level).length > 0).map((level) => ({ entities: of(level), request: get(`/adaccounts/${c.accountId}/${OBJECT[level].plural}?${NEWEST}`) }));
  return [...listed, ...of("group").map((e) => ({ entities: [e], request: get(`/adsquads/${e.externalId}`) }))];
}

const DELIVERY_WORD: Record<Phase, string[]> = {
  paused: ["INVALID_NOT_ACTIVE"], submitted: ["INVALID_START_TIME"], in_review: ["INVALID_PENDING_REVIEW_STATUS"], learning: ["VALID"], live: ["VALID"], rejected: ["INVALID_NOT_APPROVED_REVIEW_STATUS"], ended: ["INVALID_END_TIME"],
};
function state(r: PhaseRow): Record<string, unknown> {
  const status = r.phase === "paused" ? "PAUSED" : "ACTIVE";
  if (r.level !== "ad") return { status, delivery_status: r.level === "group" && r.phase === "learning" ? ["VALID", "LEARNING PHASE"] : DELIVERY_WORD[r.phase] };
  const review_status = r.phase === "rejected" ? "REJECTED" : r.phase === "submitted" || r.phase === "in_review" ? "PENDING" : "APPROVED";
  return compact({
    status, review_status, review_status_reasons: r.phase === "rejected" ? [r.reason ?? "This ad does not follow Snapchat's advertising policies."] : [],
    // Just after it is switched on, Snapchat has not worked out whether the ad can be shown yet.
    delivery_status: r.phase === "submitted" ? [] : DELIVERY_WORD[r.phase],
  });
}

export const writeStatus = (_call: StatusCall, rows: PhaseRow[], i: { seed: string }): unknown => items(OBJECT[rows[0]?.level ?? "campaign"].plural, rows.map((r) => ({ id: r.externalId, ...state(r) })), i.seed);

const ORDER = Object.keys(DELIVERY);
function reading(level: EntityLevel, o: Record<string, unknown>): { statusWord: string; plainStatus: PlainStatus } {
  const review = asText(o.review_status), delivery = asArray(o.delivery_status).map(String);
  if (level === "ad" && review === "REJECTED") return { statusWord: review, plainStatus: "rejected" };
  if (o.status === "PAUSED") return { statusWord: "PAUSED", plainStatus: "paused" };
  const known = ORDER.find((word) => delivery.includes(word));
  if (known) return { statusWord: known, plainStatus: DELIVERY[known] ?? "error" };
  if (delivery.length > 0) return { statusWord: delivery[0] ?? "", plainStatus: "error" };
  return review ? { statusWord: review, plainStatus: review === "APPROVED" ? "live" : "submitted" } : { statusWord: text(o.status, "ACTIVE"), plainStatus: "submitted" };
}

export function readStatus(answers: { call: StatusCall; response: unknown }[]): StatusReading[] {
  return answers.flatMap(({ call, response }) => {
    const [plural, list] = Object.entries(asObject(response)).find(([k]) => isPlural(k)) ?? [];
    const found = new Map(asArray(list).map((x) => asObject(at(x, SINGLE[plural as Plural]))).map((o) => [text(o.id), o]));
    return call.entities.flatMap(({ externalId, level }): StatusReading[] => {
      const o = found.get(externalId);
      if (!o) return [];
      const read = reading(level, o);
      return [{
        externalId, level, ...read, platformStatus: compact({ status: o.status, delivery_status: o.delivery_status, review_status: o.review_status }),
        reviewReason: read.plainStatus === "rejected" ? asArray(o.review_status_reasons).map(String).join(" ") || null : null,
      }];
    });
  });
}

/** A refusal of the whole call has a code at the top. A refusal of one object is a sentence beside that object. */
export function errorResponse(p: RequestProblem, seed: string): unknown {
  const plural = p.field.split(".")[0] ?? "";
  if (p.code !== "refused") return envelope(seed, { debug_message: p.message, display_message: "We're sorry, but something went wrong with this request", error_code: p.code }, "ERROR");
  return envelope(seed, { [isPlural(plural) ? plural : "campaigns"]: [{ sub_request_status: "ERROR", sub_request_error_reason: p.message }] }, "ERROR");
}
export function readError(response: unknown): { code: string; message: string } | null {
  const worked = (v: unknown): boolean => v === undefined || text(v).toUpperCase() === "SUCCESS";
  const refused = Object.values(asObject(response)).flatMap(asArray).find((x) => !worked(at(x, "sub_request_status")));
  if (refused) {
    const message = text(at(refused, "sub_request_error_reason"), "Snapchat did not say why.");
    const code = /\bE\d{4}\b/.exec(message)?.[0];
    return { code: code && config.errors[code] ? code : "refused", message };
  }
  if (worked(at(response, "request_status"))) return null;
  return { code: text(at(response, "error_code"), "default"), message: text(at(response, "debug_message"), text(at(response, "display_message"), "Snapchat could not complete this step.")) };
}
