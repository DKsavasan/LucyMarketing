import type { AdConnector, Connection, DemoBackend, LaunchSpec, PlannedRequest, PlatformError, RawReport, SentRequest, SimRow, StepResult } from "../types.ts";
import type { EntityRef, Exchange, PlatformDefinition, PlatformFacts, RateLimit, RequestProblem } from "./definition.ts";
import { hex } from "./ids.ts";
import { fillRefs, MissingRefError, parentKey } from "./refs.ts";
import { latencyFor, processWide, realSleep, Throttle, type Latency, type Sleep } from "./throttle.ts";
import { chunk } from "./time.ts";

export interface DemoOptions {
  backend: DemoBackend;
  sleep: Sleep;
  latency: Latency | null;
  /** Rehearse a failure: return a problem to make the platform refuse this request in its own words. */
  simulateError?: (step: PlannedRequest, spec: LaunchSpec) => RequestProblem | null;
}
type Transport = Omit<AdConnector, "platform" | "mode" | "apiVersion" | "validate" | "buildRequests" | "normalise">;

const DAY_MS = 86_400_000;
const inDays = (from: Date, days: number | null): string | null => (days === null ? null : new Date(from.getTime() + days * DAY_MS).toISOString());

/** Same seed for the same campaign and step, so sending a step twice gives back the same object instead of a second one. */
export const stepSeed = (spec: Pick<LaunchSpec, "platform" | "campaignId">, key: string): string => `${spec.platform}|${spec.campaignId}|${key}`;

export function platformError(def: PlatformDefinition, response: unknown): PlatformError | null {
  const error = def.readError(response);
  if (!error) return null;
  const hint = def.config.errors[error.code] ?? def.config.errors.default;
  return { code: error.code, raw: response, plain: hint?.plain ?? error.message, retryable: hint?.retryable ?? false, userAction: hint?.userAction ?? null };
}

const failed = (request: SentRequest, response: unknown, error: PlatformError): StepResult =>
  ({ ok: false, externalId: null, parentExternalId: null, relatedIds: {}, request, response, platformStatus: null, plainStatus: "error", error });

/** Where every object of a launch sits, worked out from the plan. Lets status calls name the parent some platforms need. */
function parentsOf(def: PlatformDefinition, spec: LaunchSpec): Map<string, string | null> {
  const ids = new Map(def.buildRequests(spec).filter((s) => s.level).map((s) => [s.key, { step: s, id: def.idFormat(s.level ?? s.kind, stepSeed(spec, s.key), s) }]));
  return new Map([...ids.values()].map(({ step, id }) => [id, ids.get(parentKey(step) ?? "")?.id ?? null]));
}

const anything = (r: SimRow): boolean => r.impressions > 0 || r.spend > 0 || r.results > 0 || r.clicks > 0;

/**
 * Answers every call the way the platform would, in its own envelope, without sending anything. It keeps no state:
 * IDs come from the campaign and step, and status and performance come from the injected backend.
 */
export function demoTransport(def: PlatformDefinition, facts: PlatformFacts, o: DemoOptions): Transport {
  const { config } = def;
  const throttle = o.sleep === realSleep ? new Throttle(o.sleep, Date.now, processWide) : new Throttle(o.sleep);
  const wait = async (c: Connection, kind: keyof typeof config.rateLimits, seed: string): Promise<void> => {
    const limit: RateLimit = config.rateLimits[kind];
    await throttle.take(`${config.platform}|${kind}|${c.accountId}`, limit);
    if (o.latency) await o.sleep(latencyFor(seed, o.latency));
  };
  const token = (seed: string): string => `demo_${config.platform}_${hex(`token|${seed}`, 40)}`;

  const change = async (c: Connection, entity: EntityRef, seed: string, run: () => Exchange, plain: StepResult["plainStatus"]): Promise<StepResult> => {
    await wait(c, "write", seed);
    const { request, response, platformStatus } = run();
    const error = platformError(def, response);
    if (error) return { ...failed(request, response, error), externalId: entity.externalId };
    return { ok: true, externalId: entity.externalId, parentExternalId: entity.parentExternalId, relatedIds: {}, request, response, platformStatus, plainStatus: plain, error: null };
  };

  return {
    async connect(i) {
      if (!("seed" in i)) throw new Error(`${config.platform} runs on demo data, so it has no sign-in code to exchange.`);
      const now = new Date();
      const seed = `${config.platform}|${i.seed}|${i.workspaceName}|${i.brandName}`;
      if (o.latency) await o.sleep(latencyFor(seed, o.latency));
      return {
        platform: config.platform, mode: "demo", ...def.sampleAccount({ workspaceName: i.workspaceName, brandName: i.brandName, currency: i.currency, timezone: i.timezone, seed, now }),
        scopes: [...config.scopes], connectionExpiresAt: inDays(now, facts.connectionLastsDays), token: token(seed), tokenExpiresAt: inDays(now, config.tokenLastsDays),
      };
    },
    async refreshToken(c) {
      await wait(c, "read", `refresh|${c.id}`);
      const now = new Date();
      return { token: token(`${c.id}|${now.toISOString()}`), expiresAt: inDays(now, config.tokenLastsDays) };
    },
    async listAccounts(c) {
      await wait(c, "read", `accounts|${c.id}`);
      return [{ id: c.accountId, name: c.accountName, currency: c.currency, timezone: c.timezone }];
    },

    async create(step, refs, spec) {
      const seed = stepSeed(spec, step.key);
      await wait(spec.connection, "write", seed);
      let sent: SentRequest;
      try { sent = fillRefs(step, refs); }
      catch (e) {
        if (!(e instanceof MissingRefError)) throw e;
        const request = { method: step.method, url: step.url, body: step.body };
        return failed(request, null, { code: "missing_step", raw: { key: e.key }, plain: "An earlier step has not finished, so this one could not be sent. Try again.", retryable: true, userAction: "retry" });
      }
      const problem = o.simulateError?.(step, spec) ?? def.checkRequest(step, sent, spec);
      const response = problem ? def.errorResponse(problem, seed) : def.stepResponse({ step, sent, id: def.idFormat(step.level ?? step.kind, seed, step), spec, seed });
      const error = platformError(def, response);
      if (error) return failed(sent, response, error);
      const reading = def.readStep(step, response);
      const parent = parentKey(step);
      return {
        ok: true, externalId: reading.externalId, parentExternalId: parent ? refs[parent] ?? null : null, relatedIds: reading.relatedIds,
        request: sent, response, platformStatus: reading.platformStatus, plainStatus: step.level ? "created" : null, error: null,
      };
    },

    async activate(spec, entities) {
      const parents = parentsOf(def, spec);
      const out: StepResult[] = [];
      for (const level of ["campaign", "group", "ad"] as const) {
        for (const e of entities.filter((x) => x.level === level)) {
          const entity: EntityRef = { ...e, parentExternalId: parents.get(e.externalId) ?? null };
          const seed = `on|${spec.runId}|${e.externalId}`;
          out.push(await change(spec.connection, entity, seed, () => def.setStatus(spec.connection, entity, true, seed), "submitted"));
        }
      }
      return out;
    },
    pause: (c, entity) => change(c, entity, `off|${entity.externalId}`, () => def.setStatus(c, entity, false, `off|${entity.externalId}`), "paused"),
    resume: (c, entity) => change(c, entity, `on|${entity.externalId}`, () => def.setStatus(c, entity, true, `on|${entity.externalId}`), "live"),
    update: (c, entity, values) => change(c, entity, `edit|${entity.externalId}|${JSON.stringify(values)}`, () => def.updateEntity(c, entity, values, `edit|${entity.externalId}`), null),

    async syncStatus(c, entities) {
      if (entities.length === 0) return [];
      const [now, phases] = await Promise.all([o.backend.now(c.workspaceId), o.backend.status(c.workspaceId, config.platform, entities.map((e) => e.externalId))]);
      const known = new Set(phases.map((p) => p.externalId));
      const calls = def.statusCalls(c, entities.filter((e) => known.has(e.externalId)).map((e) => ({ ...e, parentExternalId: null })));
      const answers = [];
      for (const call of calls) {
        const ids = new Set(call.entities.map((e) => e.externalId));
        const seed = `status|${now.toISOString()}|${call.request.url}`;
        await wait(c, "read", seed);
        answers.push({ call, response: def.writeStatus(call, phases.filter((p) => ids.has(p.externalId)), { connection: c, now, seed }) });
      }
      return def.readStatus(answers, now);
    },

    async report(c, req) {
      const [now, all] = await Promise.all([o.backend.now(c.workspaceId), o.backend.performance(c.workspaceId, config.platform, req)]);
      const rows = all.filter(anything);
      const filled = { ...req, attribution: req.attribution ?? facts.defaultAttribution, externalIds: req.externalIds ?? [...new Set(rows.map((r) => r.externalId))] };
      const out: RawReport[] = [];
      if (filled.externalIds.length === 0) return out;
      for (const call of def.reportCalls(c, filled)) {
        const mine = rows.filter((r) => (!call.externalIds || call.externalIds.includes(r.externalId)) && (req.granularity === "total" || (r.date >= call.since && r.date <= call.until)));
        const size = config.reportPageSize ?? Math.max(mine.length, 1);
        const pages = mine.length > 0 ? chunk(mine, size) : [[]];
        for (const [i, pageRows] of pages.entries()) {
          const page = { number: i + 1, size, totalRows: mine.length, totalPages: pages.length };
          const request = i > 0 && def.pageRequest ? def.pageRequest(call, page) : call.request;
          const seed = `report|${request.url}|${JSON.stringify(request.body)}`;
          await wait(c, "report", seed);
          out.push({
            platform: config.platform, apiVersion: config.apiVersion, request, level: req.level, granularity: req.granularity, breakdown: req.breakdown ?? null, attribution: filled.attribution,
            currency: c.currency, fetchedAt: now.toISOString(), response: def.writeReport({ connection: c, req: filled, call: { ...call, request }, rows: pageRows, page, seed }),
          });
        }
      }
      return out;
    },
  };
}
