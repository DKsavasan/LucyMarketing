import type { EntityLevel, Goal, PlainStatus, Platform, ReportRequest } from "@marketone/core";
import type { Connection, DemoBackend, LaunchSpec, PlannedRequest, PlatformError, RawReport, SentRequest, SimRow, StepKind } from "../types.ts";

/** Where an object is in a launch. The demo backend reports these; each platform turns them into its own status words. */
export type Phase = Awaited<ReturnType<DemoBackend["status"]>>[number]["phase"];
export interface EntityRef { level: EntityLevel; externalId: string; parentExternalId: string | null }
export interface EntityChange { dailyBudget?: number; name?: string; endsAt?: string }

export interface RateLimit { calls: number; perMs: number }
export interface ErrorHint { plain: string; retryable: boolean; userAction: PlatformError["userAction"] }

/** Platform facts that also live in the `platforms` table. Pass the row's values to createConnector and they win over these. */
export interface PlatformFacts { correctionWindowDays: number; connectionLastsDays: number | null; defaultAttribution: string }

export interface PlatformConfig extends PlatformFacts {
  platform: Platform;
  /** Has to match platforms.api_version and metric_map.api_version. */
  apiVersion: string;
  baseUrl: string;
  /** Every host this platform's API answers on. no-live-calls.test.ts blocks all of them. */
  apiHosts: readonly string[];
  scopes: readonly string[];
  tokenLastsDays: number | null;
  rateLimits: { write: RateLimit; read: RateLimit; report: RateLimit };
  /** Rows per report page, or null when the platform answers in one piece. */
  reportPageSize: number | null;
  /** Report fields the platform leaves out when the number is zero. Anything else that is missing stays null. */
  zeroWhenAbsent: readonly string[];
  errors: Readonly<Record<string, ErrorHint>>;
}

export interface SampleAccountInput { workspaceName: string; brandName: string; currency: string; timezone: string; seed: string; now: Date }
export type SampleAccount = Pick<Connection, "accountId" | "accountName" | "currency" | "timezone" | "pixelId" | "pixelStatus" | "profileId" | "profileName" | "extra">;

/** Something the platform would refuse. `code` is the platform's own error code. */
export interface RequestProblem { code: string; field: string; message: string; subcode?: string }
export interface Exchange { request: SentRequest; response: unknown; platformStatus: string | null }

export interface StepReading { externalId: string | null; relatedIds: Record<string, string>; platformStatus: string | null }
export interface StepResponseInput { step: PlannedRequest; sent: SentRequest; id: string; spec: LaunchSpec; seed: string }

export interface StatusCall { request: SentRequest; entities: EntityRef[] }
export interface PhaseRow { externalId: string; level: EntityLevel; phase: Phase; reason: string | null }
export interface StatusReading { externalId: string; level: EntityLevel; platformStatus: Record<string, unknown>; statusWord: string; plainStatus: PlainStatus; reviewReason: string | null }

export interface ReportCall { request: SentRequest; since: string; until: string; externalIds: string[] | null }
export type FilledReportRequest = ReportRequest & { attribution: string; externalIds: string[] };
export interface ReportPage { number: number; size: number; totalRows: number; totalPages: number }
export interface ReportWriteInput { connection: Connection; req: FilledReportRequest; call: ReportCall; rows: SimRow[]; page: ReportPage; seed: string }
/** One row read back out of a platform's report. `fields` is what metric_map source fields are looked up in. */
export interface ReportRecord { externalId: string; date: string; hour: number | null; breakdownValue: string | null; fields: Record<string, unknown>; isFinal?: boolean }

/**
 * Everything that makes one platform different. The base turns it into a demo connector and a live stub, so a platform
 * module holds only its own bodies, words and shapes.
 */
export interface PlatformDefinition {
  config: PlatformConfig;
  /** An ID in the platform's own format. The same level and seed always give the same ID, so a retry returns the same object. */
  idFormat(level: EntityLevel | StepKind, seed: string, step?: PlannedRequest): string;
  sampleAccount(i: SampleAccountInput): SampleAccount;

  buildRequests(spec: LaunchSpec): PlannedRequest[];
  /** What the platform would refuse about a filled-in request, or null when it would accept it. */
  checkRequest(step: PlannedRequest, sent: SentRequest, spec: LaunchSpec): RequestProblem | null;
  stepResponse(i: StepResponseInput): unknown;
  readStep(step: PlannedRequest, response: unknown): StepReading;

  /** The call that switches an object on or off, with the platform's answer. */
  setStatus(c: Connection, entity: EntityRef, on: boolean, seed: string): Exchange;
  updateEntity(c: Connection, entity: EntityRef, change: EntityChange, seed: string): Exchange;

  statusCalls(c: Connection, entities: EntityRef[]): StatusCall[];
  writeStatus(call: StatusCall, rows: PhaseRow[], i: { connection: Connection; now: Date; seed: string }): unknown;
  readStatus(answers: { call: StatusCall; response: unknown }[], now: Date): StatusReading[];

  reportCalls(c: Connection, req: FilledReportRequest): ReportCall[];
  /** The request for a later page. Only needed with reportPageSize. */
  pageRequest?(call: ReportCall, page: ReportPage): SentRequest;
  writeReport(i: ReportWriteInput): unknown;
  readReport(raw: RawReport, goal: Goal): ReportRecord[];

  errorResponse(problem: RequestProblem, seed: string): unknown;
  /** The platform's error inside a response, or null when the call worked. */
  readError(response: unknown): { code: string; message: string } | null;
}
