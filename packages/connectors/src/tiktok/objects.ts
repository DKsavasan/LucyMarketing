import type { EntityLevel, PlainStatus } from "@marketone/core";
import {
  amount, asArray, asObject, asText, at, chunk, compact, digits, hex, slug, text, upperAlnum, uuid,
  type EntityChange, type EntityRef, type Exchange, type PhaseRow, type RequestProblem, type SampleAccount, type SampleAccountInput, type StatusCall, type StatusReading, type StepReading, type StepResponseInput,
} from "../base/index.ts";
import type { Connection, PlannedRequest, SentRequest } from "../types.ts";
import { config, PHASE_WORDS, PLAIN, STATUS_PREFIX } from "./config.ts";
import { isSmart } from "./requests.ts";

/**
 * Smart+ objects have their own update, status and review calls, but pause and update are only given an ID. In the demo the
 * last digit carries it: odd for Smart+, even for everything else. A live connection has to look the campaign up instead.
 */
export const isSmartId = (c: Pick<Connection, "mode">, id: string): boolean => c.mode === "demo" && Number(id.at(-1)) % 2 === 1;

export function idFormat(level: EntityLevel | PlannedRequest["kind"], seed: string, step?: PlannedRequest): string {
  if (level === "media") {
    if (step?.url.includes("/file/video/")) return `v10033g50000${hex(seed, 20)}`;
    if (step?.url.includes("/file/music/")) return digits(seed, 19, "7");
    return `ad-site-i18n-sg/${hex(seed, 32)}`;
  }
  if (level === "creative") return step?.url.includes("/cta/recommend/") ? digits(seed, 6, "20") : digits(seed, 19, "7");
  const id = digits(seed, 19, "18");
  const last = Number(id.at(-1));
  return id.slice(0, -1) + String(last - (last % 2) + (step && isSmart(step.url) ? 1 : 0));
}

export function sampleAccount(i: SampleAccountInput): SampleAccount {
  const id = (what: string): string => digits(`${i.seed}|${what}`, 19, "7");
  return {
    accountId: id("account"), accountName: `${i.brandName} ads`, currency: i.currency, timezone: i.timezone, pixelId: id("pixel"), pixelStatus: "active",
    profileId: uuid(`${i.seed}|identity`), profileName: i.brandName,
    extra: {
      identityType: "BC_AUTH_TT", identityBcId: id("business center"), identityHandle: slug(i.brandName).replace(/-/g, ""), pixelCode: `C${upperAlnum(`${i.seed}|pixel code`, 19)}`,
      appIds: { ios: id("ios app"), android: id("android app") }, accountStatus: "STATUS_ENABLE", fundingSourceId: id("funding"),
    },
  };
}

const envelope = (data: unknown, seed: string, problem?: { code: number; message: string }): Record<string, unknown> =>
  ({ code: problem?.code ?? 0, message: problem?.message ?? "OK", request_id: `20261212${upperAlnum(`request|${seed}`, 26)}`, data });

export function stepResponse({ step, sent, id, seed }: StepResponseInput): unknown {
  const b = sent.body;
  if (step.kind === "campaign") return envelope({ campaign_id: id, campaign_name: at(b, "campaign_name"), objective_type: at(b, "objective_type"), operation_status: "DISABLE" }, seed);
  if (step.kind === "group") return envelope({ adgroup_id: id, campaign_id: at(b, "campaign_id"), adgroup_name: at(b, "adgroup_name"), operation_status: "DISABLE" }, seed);
  if (step.kind === "ad") return isSmart(step.url) ? envelope({ smart_plus_ad_id: id, adgroup_id: at(b, "adgroup_id"), operation_status: "DISABLE" }, seed) : envelope({ ad_ids: [id], need_audit: true }, seed);
  if (step.url.includes("/file/video/")) return envelope([{ video_id: id, file_name: at(b, "file_name"), displayable: true }], seed);
  if (step.url.includes("/file/image/")) return envelope({ image_id: id, file_name: at(b, "file_name"), is_carousel_usable: true, displayable: true }, seed);
  if (step.url.includes("/file/music/")) return envelope({ musics: [{ music_id: id, name: "Commercial library track", duration: 30 }], page_info: { page: 1, page_size: 10, total_number: 1, total_page: 1 } }, seed);
  if (step.url.includes("/cta/recommend/")) return envelope({ recommend_assets: [{ asset_content: "Learn more", asset_ids: [id] }] }, seed);
  return envelope({ creative_portfolio_id: id }, seed);
}

const WHERE_THE_ID_IS = [
  "campaign_id", "smart_plus_ad_id", "ad_ids.0", "adgroup_id", "0.video_id", "image_id", "musics.0.music_id", "recommend_assets.0.asset_ids.0", "creative_portfolio_id",
] as const;
export function readStep(step: PlannedRequest, response: unknown): StepReading {
  const data = at(response, "data");
  const own = step.kind === "group" ? "adgroup_id" : step.kind === "campaign" ? "campaign_id" : WHERE_THE_ID_IS.find((p) => p !== "campaign_id" && asText(at(data, p)));
  return { externalId: own ? asText(at(data, own)) : null, relatedIds: {}, platformStatus: step.level ? `${STATUS_PREFIX[step.level]}_DISABLE` : null };
}

const OBJECT: Record<EntityLevel, { path: string; id: string }> = { campaign: { path: "campaign", id: "campaign_id" }, group: { path: "adgroup", id: "adgroup_id" }, ad: { path: "ad", id: "ad_id" } };
const idName = (level: EntityLevel, smart: boolean): string => (smart && level === "ad" ? "smart_plus_ad_id" : OBJECT[level].id);
const url = (smart: boolean, path: string): string => `${config.baseUrl}${smart ? "/smart_plus" : ""}/${path}/`;

export function setStatus(c: Connection, entity: EntityRef, on: boolean, seed: string): Exchange {
  const smart = isSmartId(c, entity.externalId);
  const operation_status = on ? "ENABLE" : "DISABLE";
  const ids = { [`${idName(entity.level, smart)}s`]: [entity.externalId] };
  const request: SentRequest = { method: "POST", url: url(smart, `${OBJECT[entity.level].path}/status/update`), body: { advertiser_id: c.accountId, ...ids, operation_status } };
  const word = `${STATUS_PREFIX[entity.level]}_${on ? (entity.level === "ad" ? PHASE_WORDS.submitted.secondary : "ENABLE") : "DISABLE"}`;
  return { request, response: envelope({ ...ids, status: operation_status }, seed), platformStatus: word };
}

/** Budgets have their own call. Anything else on an ad group is a full update, so a live connector has to send the saved body again with the change in it. */
export function updateEntity(c: Connection, entity: EntityRef, change: EntityChange, seed: string): Exchange {
  const smart = isSmartId(c, entity.externalId);
  const id = { [idName(entity.level, smart)]: entity.externalId };
  const budget = change.dailyBudget === undefined ? undefined : amount(change.dailyBudget, c.currency);
  const budgetOnly = entity.level === "group" && budget !== undefined && !change.name && !change.endsAt;
  const ends = change.endsAt ? new Date(change.endsAt).toISOString().slice(0, 19).replace("T", " ") : undefined;
  const body = budgetOnly
    ? { advertiser_id: c.accountId, budget: [{ ...id, budget }] }
    : entity.level === "ad" && !smart
      ? { advertiser_id: c.accountId, adgroup_id: entity.parentExternalId, patch_update: true, creatives: [compact({ ...id, ad_name: change.name })] }
      : compact({ advertiser_id: c.accountId, ...id, [`${OBJECT[entity.level].path}_name`]: change.name, budget, schedule_end_time: ends });
  return { request: { method: "POST", url: url(smart, `${OBJECT[entity.level].path}/${budgetOnly ? "budget/update" : "update"}`), body }, response: envelope(id, seed), platformStatus: null };
}

const IDS_PER_CALL = 100;
export function statusCalls(c: Connection, entities: EntityRef[]): StatusCall[] {
  return (["campaign", "group", "ad"] as const).flatMap((level) => [false, true].flatMap((smart) =>
    chunk(entities.filter((e) => e.level === level && isSmartId(c, e.externalId) === smart), IDS_PER_CALL).flatMap((part) => {
      const ids = JSON.stringify(part.map((e) => e.externalId));
      const name = idName(level, smart);
      const own = smart && level === "ad";
      const list = new URLSearchParams({ advertiser_id: c.accountId, filtering: `{"${name}s":${ids}}`, fields: JSON.stringify([name, "operation_status", "secondary_status"]), page_size: String(IDS_PER_CALL) });
      const call = (path: string, params: URLSearchParams): StatusCall => ({ entities: part, request: { method: "GET", url: `${url(own, path)}?${params}`, body: null } });
      const reviews = level === "ad" ? [call("ad/review_info", new URLSearchParams({ advertiser_id: c.accountId, [`${name}s`]: ids }))] : [];
      return [call(`${OBJECT[level].path}/get`, list), ...reviews];
    })));
}

const isReview = (call: StatusCall): boolean => call.request.url.includes("/review_info/");

export function writeStatus(call: StatusCall, rows: PhaseRow[], i: { connection: Connection; seed: string }): unknown {
  if (isReview(call)) {
    return envelope({
      ad_review_map: Object.fromEntries(rows.map((r) => {
        const denied = r.phase === "rejected";
        return [r.externalId, {
          id: r.externalId, is_approved: r.phase === "live" || r.phase === "learning" || r.phase === "ended", review_status: denied ? "UNAVAILABLE" : "ALL_AVAILABLE",
          reject_info: denied ? [{ reasons: [r.reason ?? "This ad does not follow TikTok's advertising policies."], suggestion: "Change the ad and submit it again." }] : [],
        }];
      })),
    }, i.seed);
  }
  const list = rows.map((r) => {
    const words = PHASE_WORDS[r.phase];
    const delivering = words.secondary === "DELIVERY_OK";
    const ending = r.level === "campaign" && delivering ? "ENABLE" : r.level !== "ad" && r.phase === "ended" ? "TIME_DONE" : words.secondary;
    return { [idName(r.level, isSmartId(i.connection, r.externalId))]: r.externalId, operation_status: r.phase === "paused" ? "DISABLE" : "ENABLE", primary_status: words.primary, secondary_status: `${STATUS_PREFIX[r.level]}_${ending}` };
  });
  return envelope({ list, page_info: { page: 1, page_size: IDS_PER_CALL, total_number: list.length, total_page: 1 } }, i.seed);
}

export function readStatus(answers: { call: StatusCall; response: unknown }[]): StatusReading[] {
  const reasons = new Map<string, string>();
  for (const { response } of answers.filter((a) => isReview(a.call))) {
    for (const [id, review] of Object.entries(asObject(at(response, "data.ad_review_map")))) {
      const told = asArray(at(review, "reject_info")).flatMap((x) => asArray(at(x, "reasons")).map(String));
      if (told.length > 0) reasons.set(id, told.join(" "));
    }
  }
  return answers.filter((a) => !isReview(a.call)).flatMap(({ call, response }) => asArray(at(response, "data.list")).flatMap((item): StatusReading[] => {
    const entity = call.entities.find((e) => [idName(e.level, false), idName(e.level, true)].some((k) => asText(at(item, k)) === e.externalId));
    const word = asText(at(item, "secondary_status"));
    if (!entity || !word) return [];
    const plainStatus: PlainStatus = PLAIN[word.slice(STATUS_PREFIX[entity.level].length + 1)] ?? "error";
    return [{
      externalId: entity.externalId, level: entity.level, statusWord: word, plainStatus, reviewReason: plainStatus === "rejected" ? reasons.get(entity.externalId) ?? null : null,
      platformStatus: compact({ secondary_status: word, primary_status: at(item, "primary_status"), operation_status: at(item, "operation_status") }),
    }];
  }));
}

/** TikTok answers 200 even when it refuses something; only `code` tells. */
export const errorResponse = (p: RequestProblem, seed: string): unknown => envelope({}, seed, { code: Number(p.code), message: p.message });
export function readError(response: unknown): { code: string; message: string } | null {
  const code = at(response, "code");
  return code === undefined || code === 0 ? null : { code: String(code), message: text(at(response, "message"), "TikTok could not complete this step.") };
}
