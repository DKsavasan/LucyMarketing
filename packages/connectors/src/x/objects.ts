import type { EntityLevel } from "@marketone/core";
import {
  asArray, asObject, asText, at, base36, chunk, compact, digits, micros, slug, text,
  type EntityChange, type EntityRef, type Exchange, type PhaseRow, type RequestProblem, type SampleAccount, type SampleAccountInput, type StatusCall, type StatusReading, type StepReading, type StepResponseInput,
} from "../base/index.ts";
import type { Connection, PlannedRequest, SentRequest } from "../types.ts";
import { config, OBJECT, PARENT_WORDS, PLAIN, POST_WORDS } from "./config.ts";
import { time } from "./requests.ts";

/** Short codes for everything in the ad account, long numbers for posts and files, card:// for cards, and a media key for a file that is ready. */
export function idFormat(level: EntityLevel | PlannedRequest["kind"], seed: string, step?: PlannedRequest): string {
  if (level === "media") { const id = digits(`x|media|${seed}`, 19, "19"); return step && !step.url.endsWith("/initialize") ? `3_${id}` : id; }
  if (level === "creative") return step?.url.endsWith("/cards") ? `card://${digits(`x|card|${seed}`, 19, "19")}` : digits(`x|post|${seed}`, 19, "19");
  return base36(`x|${level}|${seed}`, level === "ad" ? 6 : 5);
}

export function sampleAccount(i: SampleAccountInput): SampleAccount {
  const id = (what: string, size: number): string => base36(`${i.seed}|${what}`, size);
  const handle = slug(i.brandName).replace(/-/g, "").slice(0, 15);
  return {
    accountId: `18ce${id("account", 7)}`, accountName: `${i.brandName} ads`, currency: i.currency, timezone: i.timezone, pixelId: id("pixel", 5), pixelStatus: "active",
    profileId: digits(`${i.seed}|profile`, 19, "15"), profileName: `@${handle}`, extra: { fundingSourceId: id("funding", 5), accountStatus: "ACCEPTED" },
  };
}

const query = (url: string): Record<string, string> => Object.fromEntries(new URL(url).searchParams);
const VIDEO_KEY = "13_";

export function stepResponse({ step, sent, id }: StepResponseInput): unknown {
  const b = asObject(sent.body);
  if (step.kind === "media") {
    const file = query(sent.url).media_id ?? /\/upload\/(\d+)\//.exec(sent.url)?.[1];
    const expires_after_secs = 86_400;
    if (sent.url.endsWith("/append")) return { data: { expires_at: Math.floor(Date.now() / 1000) + expires_after_secs } };
    if (sent.url.endsWith("/initialize")) return { data: { id, expires_after_secs } };
    if (!file) return { data: { id: id.split("_")[1], media_key: id, expires_after_secs } };
    return { data: { id: file, media_key: `${VIDEO_KEY}${file}`, expires_after_secs, processing_info: step.method === "GET" ? { state: "succeeded", progress_percent: 100 } : { state: "pending", check_after_secs: 1 } } };
  }
  const answer = (data: unknown): unknown => ({ data, request: { params: Array.isArray(sent.body) ? sent.body : b } });
  if (Array.isArray(sent.body)) return answer(sent.body.map((x, i) => ({ id: i === 0 ? id : base36(`${id}|${i}`, 6), ...asObject(at(x, "params")), deleted: false })));
  if (sent.url.endsWith("/cards")) return answer({ card_uri: id, id: base36(id, 5), ...b });
  if (sent.url.endsWith("/tweet")) return answer(compact({ id_str: id, full_text: b.text, card_uri: b.card_uri, nullcast: true, user: { id_str: b.as_user_id }, name: b.name }));
  if (step.level === "ad") return answer([{ id, line_item_id: b.line_item_id, tweet_id: b.tweet_ids, entity_status: "ACTIVE", approval_status: "UNDER_REVIEW", deleted: false }]);
  return answer({ id, ...b, ...PARENT_WORDS.paused, deleted: false });
}

export function readStep(step: PlannedRequest, response: unknown): StepReading {
  const data = at(response, "data"), first = Array.isArray(data) ? data[0] : data;
  const reading = (externalId: string | null, platformStatus: string | null = null): StepReading => ({ externalId, relatedIds: {}, platformStatus });
  if (step.kind === "media") {
    // Sending and closing a file make nothing new. The step's own key stands in for an ID.
    if (/\/(append|finalize)$/.test(step.url)) return reading(step.key);
    const state = asText(at(first, "processing_info.state"));
    if (step.method === "GET" && state && state !== "succeeded") return reading(null);
    return reading(asText(at(first, step.url.endsWith("/initialize") ? "id" : "media_key")));
  }
  // A post's number is too long for JavaScript to hold exactly, so only its text form is used.
  if (step.kind === "creative") return reading(asText(at(first, step.url.endsWith("/cards") ? "card_uri" : "id_str")));
  return reading(asText(at(first, "id")), step.level === "ad" ? text(at(first, "approval_status"), "UNKNOWN") : step.level ? text(at(first, "entity_status"), "PAUSED") : null);
}

const object = (c: Connection, entity: EntityRef): string => `${config.baseUrl}/accounts/${c.accountId}/${OBJECT[entity.level].path}/${entity.externalId}`;
const put = (c: Connection, entity: EntityRef, params: Record<string, string>): SentRequest => ({ method: "PUT", url: `${object(c, entity)}?${new URLSearchParams(params)}`, body: null });

/**
 * A promoted post has no switch on X: it runs while its ad group does. Switching it on only looks whether it is there,
 * and stopping one ad means taking it out of its ad group.
 */
export function setStatus(c: Connection, entity: EntityRef, on: boolean): Exchange {
  if (entity.level === "ad") {
    const base = compact({ id: entity.externalId, line_item_id: entity.parentExternalId });
    return on
      ? { request: { method: "GET", url: object(c, entity), body: null }, response: { data: { ...base, ...POST_WORDS.in_review, deleted: false }, request: { params: {} } }, platformStatus: "UNDER_REVIEW" }
      : { request: { method: "DELETE", url: object(c, entity), body: null }, response: { data: { ...base, ...POST_WORDS.paused, deleted: true }, request: { params: {} } }, platformStatus: "PAUSED" };
  }
  const entity_status = on ? "ACTIVE" : "PAUSED", words = PARENT_WORDS[on ? "submitted" : "paused"];
  return { request: put(c, entity, { entity_status }), response: { data: { id: entity.externalId, ...words, deleted: false }, request: { params: { entity_status } } }, platformStatus: on ? words.effective_status : "PAUSED" };
}

export function updateEntity(c: Connection, entity: EntityRef, change: EntityChange): Exchange {
  const params = Object.fromEntries(Object.entries(compact({
    name: change.name, daily_budget_amount_local_micro: change.dailyBudget === undefined ? null : micros(change.dailyBudget),
    // Only ad groups have dates on X.
    end_time: change.endsAt && entity.level === "group" ? time(change.endsAt) : null,
  })).map(([k, v]) => [k, String(v)]));
  const request = put(c, entity, params);
  if (entity.level === "ad") return { request, response: errorResponse({ code: "CANNOT_EDIT", field: "", message: "It is not possible to update promoted posts" }), platformStatus: null };
  return { request, response: { data: { id: entity.externalId, ...params }, request: { params } }, platformStatus: null };
}

const IDS_PER_CALL = 200;
export function statusCalls(c: Connection, entities: EntityRef[]): StatusCall[] {
  return (["campaign", "group", "ad"] as const).flatMap((level) => chunk(entities.filter((e) => e.level === level), IDS_PER_CALL).map((part) => {
    const params = new URLSearchParams({ [OBJECT[level].ids]: part.map((e) => e.externalId).join(","), count: String(IDS_PER_CALL), with_deleted: "true" });
    return { entities: part, request: { method: "GET", url: `${config.baseUrl}/accounts/${c.accountId}/${OBJECT[level].path}?${params}`, body: null } };
  }));
}

export const writeStatus = (call: StatusCall, rows: PhaseRow[]): unknown => ({
  request: { params: query(call.request.url) }, next_cursor: null,
  // X documents no field that says why a post was turned down. The demo adds one so the app can show what a reason looks like.
  data: rows.map((r) => ({ id: r.externalId, ...(r.level === "ad" ? POST_WORDS : PARENT_WORDS)[r.phase], ...(r.level === "ad" && r.phase === "rejected" && r.reason ? { review_reason: r.reason } : {}), deleted: false })),
});

const ORDER = Object.keys(PLAIN);
/** The strongest word X gives. A post that passed review has no word for running, so being accepted counts as that. */
function wordOf(o: Record<string, unknown>): string {
  const said = [o.approval_status, ...asArray(o.reasons_not_servable), o.effective_status, o.entity_status === "PAUSED" || o.deleted === true ? "PAUSED" : null, o.approval_status === "ACCEPTED" || o.servable === true ? "RUNNING" : null].map(String);
  return ORDER.find((word) => said.includes(word)) ?? "UNKNOWN";
}

export function readStatus(answers: { call: StatusCall; response: unknown }[]): StatusReading[] {
  return answers.flatMap(({ call, response }) => {
    const found = new Map(asArray(at(response, "data")).map(asObject).map((o) => [text(o.id), o]));
    return call.entities.flatMap(({ externalId, level }): StatusReading[] => {
      const o = found.get(externalId);
      if (!o) return [];
      const word = wordOf(o);
      return [{
        externalId, level, statusWord: word, plainStatus: PLAIN[word] ?? "error", reviewReason: word === "REJECTED" ? asText(o.review_reason) : null,
        platformStatus: compact({ entity_status: o.entity_status, effective_status: o.effective_status, approval_status: o.approval_status, servable: o.servable, reasons_not_servable: o.reasons_not_servable, deleted: o.deleted }),
      }];
    });
  });
}

export const errorResponse = (p: RequestProblem): unknown => ({ errors: [compact({ code: p.code, message: p.message, parameter: p.field || null })], request: { params: {} } });

const HTTP: Readonly<Record<string, string>> = { "401": "UNAUTHORIZED_ACCESS", "403": "UNAUTHORIZED_CLIENT_APPLICATION", "429": "TOO_MANY_REQUESTS" };
/** Campaign calls name their errors. Batches put them per item, and uploads only give a number and a sentence. */
export function readError(response: unknown): { code: string; message: string } | null {
  const errors = [...asArray(at(response, "errors")), ...asArray(at(response, "operation_errors")).flatMap(asArray)].map(asObject);
  const first = errors[0];
  if (first) return { code: text(first.code, HTTP[text(first.status)] ?? "default"), message: errors.map((e) => text(e.message ?? e.detail, "X could not complete this step.")).join(" ") };
  if (at(response, "data.processing_info.state") === "failed") return { code: "media", message: text(at(response, "data.processing_info.error.message"), "X could not process this file.") };
  return null;
}
