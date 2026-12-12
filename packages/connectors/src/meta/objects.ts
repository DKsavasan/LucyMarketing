import type { EntityLevel } from "@marketone/core";
import {
  asArray, asObject, asText, at, chunk, compact, digits, hex, slug, text, zoned,
  type EntityChange, type EntityRef, type Exchange, type Phase, type PhaseRow, type RequestProblem, type SampleAccount, type SampleAccountInput, type StatusCall, type StatusReading, type StepReading, type StepResponseInput,
} from "../base/index.ts";
import type { Connection, PlannedRequest } from "../types.ts";
import { config, PLAIN } from "./config.ts";
import { budgetUnits } from "./requests.ts";

/** Campaign, ad set, creative and ad IDs are 18 digits from one sequence; media and Page IDs are shorter. */
export function idFormat(level: EntityLevel | PlannedRequest["kind"], seed: string, step?: PlannedRequest): string {
  if (level === "media") return step?.url.endsWith("/adimages") ? hex(seed, 32) : digits(seed, 16, "1");
  return digits(seed, 18, "12021");
}

export function sampleAccount(i: SampleAccountInput): SampleAccount {
  const id = (what: string, total: number, prefix: string): string => digits(`${i.seed}|${what}`, total, prefix);
  const page = id("page", 15, "10");
  return {
    accountId: `act_${id("account", 16, "1")}`, accountName: `${i.brandName} ad account`, currency: i.currency, timezone: i.timezone,
    pixelId: id("pixel", 16, "8"), pixelStatus: "active", profileId: page, profileName: i.brandName,
    extra: {
      pageId: page, instagramId: id("instagram", 17, "178414"), instagramHandle: slug(i.brandName).replace(/-/g, ""), fundingSourceId: id("funding", 16, "6"),
      applicationId: id("app", 16, "5"), businessId: id("business", 15, "2"), accountStatus: 1,
    },
  };
}

export function stepResponse({ step, sent, id, seed }: StepResponseInput): unknown {
  if (step.kind !== "media") return { id, success: true };
  if (!step.url.endsWith("/adimages")) return { id };
  const part = at(sent.body, "filename");
  const name = text(at(part, "file"), `${hex(seed, 8)}.jpg`);
  return { images: { [name]: { hash: id, url: text(at(part, "from")), name } } };
}

export function readStep(step: PlannedRequest, response: unknown): StepReading {
  const images = Object.values(asObject(at(response, "images")));
  const externalId = images.length > 0 ? asText(at(images[0], "hash")) : asText(at(response, "id"));
  return { externalId, relatedIds: {}, platformStatus: step.level ? "PAUSED" : null };
}

export function setStatus(_c: Connection, entity: EntityRef, on: boolean): Exchange {
  return { request: { method: "POST", url: `${config.baseUrl}/${entity.externalId}`, body: { status: on ? "ACTIVE" : "PAUSED" } }, response: { success: true }, platformStatus: on ? "IN_PROCESS" : "PAUSED" };
}

export function updateEntity(c: Connection, entity: EntityRef, change: EntityChange): Exchange {
  const ends = change.endsAt ? zoned(change.endsAt, c.timezone).replace(/:(\d{2})$/, "$1") : null;
  const body = compact({ name: change.name, daily_budget: change.dailyBudget === undefined ? null : budgetUnits(change.dailyBudget, c.currency), [entity.level === "campaign" ? "stop_time" : "end_time"]: ends });
  return { request: { method: "POST", url: `${config.baseUrl}/${entity.externalId}`, body }, response: { success: true }, platformStatus: null };
}

const FIELDS: Record<EntityLevel, string> = {
  campaign: "id,configured_status,effective_status,issues_info,stop_time",
  group: "id,configured_status,effective_status,issues_info,end_time,learning_stage_info",
  ad: "id,configured_status,effective_status,issues_info,ad_review_feedback,adset{end_time,learning_stage_info}",
};
const IDS_PER_CALL = 50;

export function statusCalls(_c: Connection, entities: EntityRef[]): StatusCall[] {
  return (["campaign", "group", "ad"] as const).flatMap((level) => chunk(entities.filter((e) => e.level === level), IDS_PER_CALL).map((part) => ({
    entities: part, request: { method: "GET", url: `${config.baseUrl}/?${new URLSearchParams({ ids: part.map((e) => e.externalId).join(","), fields: FIELDS[level] })}`, body: null },
  })));
}

const effective = (level: EntityLevel, phase: Phase): string => {
  if (phase === "paused") return "PAUSED";
  if (phase === "submitted") return "IN_PROCESS";
  // Only ads go through review on Meta. What holds them counts as still being processed until then.
  if (phase === "in_review") return level === "ad" ? "PENDING_REVIEW" : "IN_PROCESS";
  if (phase === "rejected" && level === "ad") return "DISAPPROVED";
  return "ACTIVE";
};

export function writeStatus(_call: StatusCall, rows: PhaseRow[], i: { connection: Connection; now: Date }): unknown {
  return Object.fromEntries(rows.map((r) => {
    const end = zoned(new Date(i.now.getTime() + (r.phase === "ended" ? -3_600_000 : 7 * 86_400_000)), i.connection.timezone).replace(/:(\d{2})$/, "$1");
    const learning = r.phase === "learning" ? { status: "LEARNING" } : r.phase === "live" ? { status: "SUCCESS" } : undefined;
    return [r.externalId, compact({
      id: r.externalId, configured_status: r.phase === "paused" ? "PAUSED" : "ACTIVE", effective_status: effective(r.level, r.phase),
      stop_time: r.level === "campaign" ? end : undefined, end_time: r.level === "group" ? end : undefined, learning_stage_info: r.level === "group" ? learning : undefined,
      adset: r.level === "ad" ? compact({ end_time: end, learning_stage_info: learning }) : undefined,
      ad_review_feedback: r.level === "ad" && r.phase === "rejected" ? { global: { "Advertising standards": r.reason ?? "This ad does not follow Meta's advertising standards." } } : undefined,
    })];
  }));
}

export function readStatus(answers: { call: StatusCall; response: unknown }[], now: Date): StatusReading[] {
  return answers.flatMap(({ call, response }) => call.entities.flatMap(({ externalId, level }): StatusReading[] => {
    const node = asObject(at(response, externalId));
    const word = asText(node.effective_status);
    if (!word) return [];
    const holder = level === "ad" ? asObject(node.adset) : node;
    const end = asText(holder.end_time) ?? asText(node.stop_time);
    const learning = asText(at(holder, "learning_stage_info.status"));
    const live = PLAIN[word] === "live";
    const ended = live && end !== null && Date.parse(end) <= now.getTime();
    const feedback = Object.values(asObject(at(node, "ad_review_feedback.global"))).map(String);
    const issues = asArray(node.issues_info).map((x) => asText(at(x, "error_message"))).filter((x) => x !== null);
    return [{
      externalId, level, statusWord: live && !ended && learning === "LEARNING" ? learning : word, plainStatus: ended ? "ended" : live && learning === "LEARNING" ? "learning" : PLAIN[word] ?? "error",
      platformStatus: compact({ effective_status: word, configured_status: node.configured_status, learning_stage: learning, end_time: end }),
      reviewReason: [...feedback, ...issues].join(" ") || null,
    }];
  }));
}

const TYPES: Record<string, string> = { "190": "OAuthException", "200": "OAuthException" };
export function errorResponse(p: RequestProblem, seed: string): unknown {
  return {
    error: compact({
      message: p.code === "100" ? "Invalid parameter" : p.message, type: TYPES[p.code] ?? "FacebookApiException", code: Number(p.code), error_data: JSON.stringify({ blame_field_specs: [[p.field]] }),
      error_subcode: p.subcode ? Number(p.subcode) : undefined, is_transient: config.errors[p.code]?.retryable ?? false, error_user_title: "Check this setting", error_user_msg: p.message, fbtrace_id: `A${hex(seed, 22)}`,
    }),
  };
}
export function readError(response: unknown): { code: string; message: string } | null {
  const error = at(response, "error");
  if (!error) return null;
  return { code: text(at(error, "code"), "default"), message: text(at(error, "error_user_msg"), text(at(error, "message"), "Meta could not complete this step.")) };
}
