import type { z } from "zod";
import type { BroxAdapter, BroxStudy, BroxStudyInput, LineageResponse, JudgeGrade, LineagePayload, ModelRegistryRow, ModelTask, OutcomePayload, Platform, RecallRequest, RecallResponse } from "@marketone/core";

export type Vendor = "llm" | "fal" | "firecrawl" | "pano" | "memory" | "brox";

/** Who a call is for, so cost, latency and lineage land on the right rows. */
export interface CallContext { workspaceId: string | null; campaignId?: string | null; adId?: string | null }

export interface UsageRecord extends CallContext {
  vendor: Vendor; task: string | null; modelId: string | null; units: Record<string, number>; costUsd: number; latencyMs: number; cached: boolean; ok: boolean; error?: string;
}

/** Injected by the app, so this package never touches the database or the environment itself. */
export interface IntegrationDeps {
  recordUsage(record: UsageRecord): Promise<void>;
  /** Throws BudgetExceeded when the workspace has reached its monthly generation cap or the campaign its own cap. */
  assertBudget?(ctx: CallContext): Promise<void>;
  cache: { get(key: string): Promise<unknown | null>; set(key: string, vendor: Vendor, value: unknown, ttlSeconds: number | null): Promise<void> };
  models: { get(task: ModelTask): Promise<ModelRegistryRow> };
  prompts: { get(key: string): Promise<PromptTemplate> };
  /** US dollars for one unit of a service that is not a model, such as one Firecrawl credit or one PANO call. Without it, or with null, the units are still recorded and the cost stays 0. */
  unitPrice?(vendor: Vendor, unit: string): Promise<number | null>;
  now?: () => number;
}
export interface PromptTemplate { key: string; version: number; task: ModelTask; system: string; template: string }

export type ErrorKind = "not_configured" | "auth" | "quota" | "rate_limited" | "timeout" | "unavailable" | "invalid_input" | "invalid_output" | "refused" | "not_found" | "budget";
/** One error shape for every vendor. `plain` is safe to show to a user. */
export class IntegrationError extends Error {
  readonly vendor: Vendor; readonly kind: ErrorKind; readonly retryable: boolean; readonly plain: string; readonly status?: number;
  constructor(i: { vendor: Vendor; kind: ErrorKind; message: string; plain: string; retryable?: boolean; status?: number; cause?: unknown }) {
    super(i.message, { cause: i.cause });
    this.name = "IntegrationError"; this.vendor = i.vendor; this.kind = i.kind; this.plain = i.plain; this.status = i.status;
    this.retryable = i.retryable ?? (i.kind === "rate_limited" || i.kind === "timeout" || i.kind === "unavailable" || i.kind === "invalid_output");
  }
}

export interface ImageInput { data: Uint8Array | string; mediaType: string }
export interface LlmClient {
  /** Structured output checked against the schema. `promptKey` names a row in prompt_templates; `vars` fill its {{placeholders}}. */
  object<S extends z.ZodType>(i: { task: ModelTask; promptKey: string; vars: Record<string, string>; schema: S; schemaName: string; ctx: CallContext; cacheable?: string; images?: ImageInput[]; maxOutputTokens?: number; cacheSeconds?: number }): Promise<{ object: z.infer<S>; promptVersion: { templateKey: string; version: number }; modelId: string; costUsd: number }>;
  text(i: { task: ModelTask; promptKey: string; vars: Record<string, string>; ctx: CallContext; cacheable?: string; images?: ImageInput[]; maxOutputTokens?: number }): Promise<{ text: string; modelId: string; costUsd: number }>;
  /** Raw stream of text for chat edits. */
  stream(i: { task: ModelTask; promptKey: string; vars: Record<string, string>; ctx: CallContext; cacheable?: string }): Promise<{ textStream: AsyncIterable<string>; done: Promise<{ text: string; costUsd: number }> }>;
}

export interface FalSubmitInput {
  task: Extract<ModelTask, "image_draft" | "image_final" | "image_scene" | "video_standard" | "video_premium" | "voiceover" | "music" | "background_remove" | "upscale">;
  prompt?: string; imageUrls?: string[]; aspect?: string; durationSeconds?: number; seed?: number; text?: string; voice?: string; extra?: Record<string, unknown>; webhookUrl?: string; ctx: CallContext;
}
export interface FalSubmitted { requestId: string; modelId: string; statusUrl: string; responseUrl: string; estimatedCostUsd: number; input: Record<string, unknown> }
export interface FalMedia { url: string; contentType: string; width: number | null; height: number | null; durationSeconds: number | null; kind: "image" | "video" | "audio"; seed: number | null; timestamps?: { text: string; start: number; end: number }[] }
export interface FalClient {
  submit(i: FalSubmitInput): Promise<FalSubmitted>;
  status(s: Pick<FalSubmitted, "requestId" | "modelId" | "statusUrl" | "responseUrl">): Promise<{ state: "queued" | "running" | "done" | "failed"; position: number | null; error?: string }>;
  result(s: Pick<FalSubmitted, "requestId" | "modelId" | "statusUrl" | "responseUrl">): Promise<FalMedia[]>;
  /** Reads a webhook payload into the same media shape as result(). */
  parseWebhook(modelId: string, payload: unknown): FalMedia[];
  /** Makes a private file reachable by fal. Returns a URL. */
  upload(bytes: Uint8Array, mediaType: string): Promise<string>;
  download(url: string): Promise<{ bytes: Uint8Array; mediaType: string }>;
  verifyWebhook(headers: Headers, rawBody: Uint8Array): Promise<boolean>;
}

export interface ScrapedPage { url: string; title: string | null; description: string | null; markdown: string; screenshotUrl: string | null; images: string[]; links: string[]; branding: unknown | null; products: unknown[]; json: unknown | null; language: string | null; statusCode: number | null; /** The picture the page gives to sites that link to it. Missing on pages read before this was kept. */ socialImage?: string | null }
export interface SearchHit { url: string; title: string; snippet: string; markdown: string | null }
export interface FirecrawlClient {
  map(i: { url: string; limit?: number; search?: string; ctx: CallContext }): Promise<{ url: string; title: string | null; description: string | null }[]>;
  scrape(i: { url: string; formats: ("markdown" | "branding" | "product" | "screenshot" | "images" | "links")[]; maxAgeMs?: number; ctx: CallContext }): Promise<ScrapedPage>;
  startBatch(i: { urls: string[]; formats: ("markdown" | "branding" | "product" | "screenshot" | "images" | "links")[]; webhookUrl?: string; metadata?: Record<string, string>; maxAgeMs?: number; ctx: CallContext }): Promise<{ jobId: string }>;
  /** Pass ctx, or the credits the batch used are recorded for no workspace and count towards no cap. */
  batchResult(jobId: string, ctx?: CallContext): Promise<{ status: "running" | "done" | "failed"; completed: number; total: number; pages: ScrapedPage[] }>;
  search(i: { query: string; limit?: number; includeDomains?: string[]; recency?: "day" | "week" | "month" | "year"; country?: string; read?: boolean; ctx: CallContext }): Promise<SearchHit[]>;
  verifyWebhook(headers: Headers, rawBody: Uint8Array): Promise<boolean>;
}

export interface DesignReference { id: string; title: string; url: string | null; summary: string; styles: string[]; colors: string[]; typography: string[]; moods: string[]; industries: string[]; category: string | null; layout: string | null; hierarchy: string | null; takeaway: string | null; palette: string[] }
export interface PanoClient {
  facets(ctx: CallContext): Promise<{ categories: string[]; styles: string[]; colors: string[]; typography: string[]; moods: string[]; industries: string[] }>;
  search(i: { query: string; category?: string; styles?: string[]; colors?: string[]; typography?: string[]; moods?: string[]; industries?: string[]; limit?: number; ctx: CallContext }): Promise<DesignReference[]>;
  describe(id: string, ctx: CallContext): Promise<DesignReference>;
  similar(id: string, ctx: CallContext): Promise<DesignReference[]>;
  palette(hexes: string[], ctx: CallContext): Promise<{ notes: string; pairings: { hex: string; role: string }[] }>;
  /** Raw tools/list, used to check or refresh docs/pano-tools.json. */
  tools(): Promise<{ name: string; description: string; inputSchema: unknown }[]>;
}

export interface MemoryClient {
  send(i: { idempotencyKey: string; workspaceId: string; source: "real" | "simulated"; kind: string; payload: unknown; occurredAt: string }): Promise<{ applied: boolean; commit: string | null }>;
  recall(req: RecallRequest): Promise<RecallResponse>;
  lineage(workspaceId: string, adId: string): Promise<LineageResponse | null>;
  gradeJudge(i: { workspaceId: string; sector: string; campaignId: string }): Promise<JudgeGrade[]>;
  setMode(workspaceId: string, branch: "demo" | "main"): Promise<void>;
  /** Empties the active branch so a demo starts clean. Refuses on main. */
  resetDemo(workspaceId: string): Promise<void>;
  embed(texts: string[]): Promise<number[][]>;
  health(): Promise<{ ok: boolean; turingdb: boolean; detail: string }>;
}

/**
 * The pre-launch judge. Switching simulated twins for real Brox is a new adapter behind this interface.
 * Pass ctx wherever it is known: the demo Brox server charges its own model calls to that workspace and campaign.
 */
export interface JudgeClient {
  readonly adapter: BroxAdapter;
  matchPanel(audience: BroxStudyInput["audience"], size: number, ctx?: CallContext): Promise<{ matched: number; quality: number }>;
  runStudy(input: BroxStudyInput, idempotencyKey: string, ctx?: CallContext): Promise<{ studyId: string }>;
  getStudy(studyId: string, ctx?: CallContext): Promise<BroxStudy>;
  askTwin(i: { studyId: string; twinRef: string; question: string; ctx?: CallContext }): Promise<{ answer: string }>;
}

export type { LineagePayload, OutcomePayload, Platform };
export interface Integrations { llm: LlmClient; fal: FalClient; firecrawl: FirecrawlClient; pano: PanoClient; memory: MemoryClient; judge: JudgeClient }
export interface IntegrationConfig {
  llmProvider: string; anthropicApiKey?: string; falKey?: string; firecrawlApiKey?: string; firecrawlWebhookSecret?: string; panoApiKey?: string;
  memoryUrl: string; memoryToken: string; broxUrl: string; broxToken: string; judgeAdapter?: BroxAdapter;
  /** Test doubles instead of paid services: true for every vendor, or just the ones listed. Never set in production. */
  doubles?: boolean | Vendor[];
}
