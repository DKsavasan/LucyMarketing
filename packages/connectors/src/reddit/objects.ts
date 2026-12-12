import type { EntityLevel } from "@marketone/core";
import {
  asArray, asObject, asText, at, base36, chunk, compact, digits, micros, slug, text,
  type EntityChange, type EntityRef, type Exchange, type PhaseRow, type RequestProblem, type SampleAccount, type SampleAccountInput, type StatusCall, type StatusReading, type StepReading, type StepResponseInput,
} from "../base/index.ts";
import type { Connection, PlannedRequest, SentRequest } from "../types.ts";
import { config, OBJECT, PHASE_WORDS, PLAIN } from "./config.ts";

/** Long numbers for everything in the ad account, t3_ and a short code for the post. */
export const idFormat = (level: EntityLevel | PlannedRequest["kind"], seed: string, step?: PlannedRequest): string =>
  level === "creative" && step?.method === "GET" ? `t3_1${base36(`reddit|${seed}`, 6)}` : digits(`reddit|${level}|${seed}`, 19, level === "creative" ? "19" : "21");

export function sampleAccount(i: SampleAccountInput): SampleAccount {
  const id = (what: string, prefix: string): string => `${prefix}_${base36(`${i.seed}|${what}`, 10)}`;
  const accountId = id("account", "a2");
  return {
    accountId, accountName: `${i.brandName} ads`, currency: i.currency, timezone: i.timezone,
    // The pixel Reddit makes for an ad account carries the account's own ID.
    pixelId: accountId, pixelStatus: "active", profileId: id("profile", "t2"), profileName: `u/${slug(i.brandName).replace(/-/g, "_")}`,
    extra: { fundingSourceId: digits(`${i.seed}|funding`, 7, "1"), businessId: digits(`${i.seed}|business`, 19, "21"), accountStatus: "ACTIVE" },
  };
}

export function stepResponse({ step, sent, id }: StepResponseInput): unknown {
  const jobId = /\/structured_posts\/jobs\/([^/]+)$/.exec(sent.url)?.[1];
  const made = { created_at: new Date().toISOString(), modified_at: new Date().toISOString() };
  if (jobId) return { data: { id: jobId, status: "SUCCESS", post_id: id, error_message: null, ...made } };
  if (step.kind === "creative") return { data: { id, status: "QUEUED", ...made } };
  return { data: { id, ...asObject(at(sent.body, "data")), effective_status: "PAUSED" } };
}

export function readStep(step: PlannedRequest, response: unknown): StepReading {
  const data = at(response, "data");
  const isPost = step.kind === "creative" && step.method === "GET";
  return { externalId: asText(at(data, isPost ? "post_id" : "id")), relatedIds: {}, platformStatus: step.level ? text(at(data, "effective_status"), "PAUSED") : null };
}

const patch = (entity: EntityRef, data: Record<string, unknown>): SentRequest => ({ method: "PATCH", url: `${config.baseUrl}/${OBJECT[entity.level].path}/${entity.externalId}`, body: { data } });

export function setStatus(_c: Connection, entity: EntityRef, on: boolean): Exchange {
  const configured_status = on ? "ACTIVE" : "PAUSED";
  const effective_status = on ? (entity.level === "ad" ? "PROCESSING" : "ACTIVE") : "PAUSED";
  return { request: patch(entity, { configured_status }), response: { data: { id: entity.externalId, configured_status, effective_status } }, platformStatus: effective_status };
}

export function updateEntity(_c: Connection, entity: EntityRef, change: EntityChange): Exchange {
  const data = compact({ name: change.name, goal_value: change.dailyBudget === undefined ? null : micros(change.dailyBudget), end_time: change.endsAt ? `${new Date(change.endsAt).toISOString().slice(0, 19)}Z` : null });
  return { request: patch(entity, data), response: { data: { id: entity.externalId, ...data } }, platformStatus: null };
}

const IDS_PER_CALL = 200;
export function statusCalls(c: Connection, entities: EntityRef[]): StatusCall[] {
  return (["campaign", "group", "ad"] as const).flatMap((level) => chunk(entities.filter((e) => e.level === level), IDS_PER_CALL).map((part) => ({
    entities: part, request: { method: "GET", url: `${config.baseUrl}/ad_accounts/${c.accountId}/${OBJECT[level].path}?${new URLSearchParams({ id: part.map((e) => e.externalId).join(","), "page.size": String(IDS_PER_CALL) })}`, body: null },
  })));
}

const NO_MORE_PAGES = { next_url: null, previous_url: null };
export function writeStatus(_call: StatusCall, rows: PhaseRow[]): unknown {
  return {
    data: rows.map((r) => ({
      id: r.externalId, configured_status: r.phase === "paused" ? "PAUSED" : "ACTIVE", effective_status: PHASE_WORDS[r.phase], delivery_status: r.phase === "live" || r.phase === "learning" ? [] : [PHASE_WORDS[r.phase]],
      ...(r.level === "ad" ? { rejection_reason: r.phase === "rejected" ? r.reason ?? "CONTENT" : null } : {}),
    })),
    pagination: NO_MORE_PAGES,
  };
}

/** BROKEN_URL reads as "Broken url". Anything that is already a sentence stays as it is. */
const sentence = (reason: string): string => (/^[A-Z0-9_]+$/.test(reason) ? reason.charAt(0) + reason.slice(1).toLowerCase().replace(/_/g, " ") : reason);

export function readStatus(answers: { call: StatusCall; response: unknown }[]): StatusReading[] {
  return answers.flatMap(({ call, response }) => {
    const found = new Map(asArray(at(response, "data")).map(asObject).map((o) => [text(o.id), o]));
    return call.entities.flatMap(({ externalId, level }): StatusReading[] => {
      const o = found.get(externalId), word = asText(o?.effective_status);
      if (!o || !word) return [];
      const reason = asText(o.rejection_reason);
      return [{
        externalId, level, statusWord: word, plainStatus: PLAIN[word] ?? "error", reviewReason: word === "REJECTED" && reason ? sentence(reason) : null,
        platformStatus: compact({ effective_status: word, configured_status: o.configured_status, delivery_status: o.delivery_status, rejection_reason: reason }),
      }];
    });
  });
}

export const errorResponse = (p: RequestProblem): unknown =>
  ({ error: compact({ code: Number(p.code) || 400, message: p.code === "400" ? "The request body is not valid." : p.message, fields: p.field ? [{ field: p.field, message: p.message }] : null }) });

/** A post that could not be built comes back as a job that went wrong, not as an error. */
export function readError(response: unknown): { code: string; message: string } | null {
  const error = at(response, "error");
  if (error) {
    const fields = asArray(at(error, "fields")).map((f) => `${text(at(f, "field"))}: ${text(at(f, "message"))}`);
    return { code: text(at(error, "code"), "default"), message: [text(at(error, "message"), "Reddit could not complete this step."), ...fields].join(" ") };
  }
  const status = asText(at(response, "data.status"));
  if (status === "CLIENT_ERROR" || status === "SERVER_ERROR") return { code: status === "CLIENT_ERROR" ? "post" : "default", message: text(at(response, "data.error_message"), "Reddit could not build this post.") };
  return null;
}
