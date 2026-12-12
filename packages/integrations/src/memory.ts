import { JudgeGrade, LineageResponse, MemoryKind, RecallResponse } from "@marketone/core";
import { z } from "zod";
import { callVendor } from "./lib/call.ts";
import { IntegrationError, type CallContext, type IntegrationConfig, type IntegrationDeps, type MemoryClient } from "./types.ts";

const TIMEOUT_MS = 30_000;
const EMBED_BATCH = 64;
const WriteResult = z.object({ applied: z.boolean(), commit: z.string().nullish() });
const HealthResult = z.object({ ok: z.boolean(), turingdb: z.boolean().default(false), detail: z.string().default("") });
const ANYTHING = z.unknown();

export const MEMORY_PATHS: Record<MemoryKind, string> = {
  lineage: "/lineage", platform_ads: "/platform-ads", brand: "/brand", outcome: "/outcome", brox_run: "/brox-run", insight: "/insight", edit: "/edit",
};

interface Request<S extends z.ZodType> { task: string; method?: "GET" | "POST"; path: string; query?: [string, string][]; body?: unknown; reply: S; workspaceId: string | null; timeoutMs?: number; retries?: number }

export function createMemory(config: IntegrationConfig, deps: IntegrationDeps): MemoryClient {
  const base = config.memoryUrl.replace(/\/+$/, "");

  async function call<S extends z.ZodType>(r: Request<S>): Promise<z.infer<S>> {
    if (!base || !config.memoryToken) throw new IntegrationError({ vendor: "memory", kind: "not_configured", message: "The memory service URL or token is not set", plain: "The learning memory is not set up yet." });
    const ctx: CallContext = { workspaceId: r.workspaceId };
    const { value } = await callVendor(deps, {
      vendor: "memory", task: r.task, ctx, timeoutMs: r.timeoutMs ?? TIMEOUT_MS, retries: r.retries,
      run: async (signal) => {
        const query = r.query?.length ? `?${new URLSearchParams(r.query)}` : "";
        const res = await fetch(`${base}${r.path}${query}`, {
          method: r.method ?? "POST", signal, cache: "no-store", body: r.body === undefined ? undefined : JSON.stringify(r.body),
          headers: { Authorization: `Bearer ${config.memoryToken}`, Accept: "application/json", ...(r.body === undefined ? {} : { "Content-Type": "application/json" }) },
        });
        const text = await res.text();
        if (!res.ok) throw Object.assign(new Error(`${r.path} answered ${res.status}: ${text.slice(0, 300)}`), { status: res.status });
        const parsed = r.reply.safeParse(parse(text));
        if (!parsed.success) throw new IntegrationError({ vendor: "memory", kind: "invalid_output", retryable: false, message: `${r.path} answered in an unexpected shape: ${z.prettifyError(parsed.error).slice(0, 300)}`, plain: "The learning memory gave an answer we could not read." });
        return { value: parsed.data as z.infer<S> };
      },
    });
    return value;
  }

  return {
    async send({ kind, ...message }) {
      const known = MemoryKind.safeParse(kind);
      if (!known.success) throw new IntegrationError({ vendor: "memory", kind: "invalid_input", message: `Unknown memory kind "${kind}"`, plain: "The request was not accepted." });
      const { workspaceId, source, idempotencyKey, occurredAt, payload } = message;
      const r = await call({ task: known.data, path: MEMORY_PATHS[known.data], body: { workspaceId, source, idempotencyKey, occurredAt, payload }, reply: WriteResult, workspaceId });
      return { applied: r.applied, commit: r.commit ?? null };
    },
    recall: (req) => call({ task: "recall", method: "GET", path: "/recall", query: recallQuery(req), reply: RecallResponse, workspaceId: req.workspaceId }),
    async lineage(workspaceId, adId) {
      try {
        return await call({ task: "lineage_read", method: "GET", path: `/lineage/${encodeURIComponent(adId)}`, query: [["workspace_id", workspaceId]], reply: LineageResponse, workspaceId });
      } catch (e) { if (e instanceof IntegrationError && e.kind === "not_found") return null; throw e; }
    },
    async gradeJudge(i) {
      const r = await call({ task: "grade_judge", path: "/grade-judge", body: i, reply: z.union([z.array(JudgeGrade), z.object({ grades: z.array(JudgeGrade) })]), workspaceId: i.workspaceId });
      return Array.isArray(r) ? r : r.grades;
    },
    async setMode(workspaceId, branch) { await call({ task: "mode", path: "/mode", body: { workspaceId, branch }, reply: ANYTHING, workspaceId }); },
    async resetDemo(workspaceId) { await call({ task: "reset_demo", path: "/reset-demo", body: { workspaceId }, reply: ANYTHING, workspaceId, timeoutMs: 60_000 }); },
    async embed(texts) {
      const vectors: number[][] = [];
      for (let at = 0; at < texts.length; at += EMBED_BATCH) {
        const batch = texts.slice(at, at + EMBED_BATCH);
        // The first call after a restart loads the model, which can take longer than a normal request.
        const r = await call({ task: "embed", path: "/embed", body: { texts: batch }, reply: z.object({ vectors: z.array(z.array(z.number())).length(batch.length) }), workspaceId: null, timeoutMs: 60_000 });
        vectors.push(...r.vectors);
      }
      return vectors;
    },
    async health() {
      try { return await call({ task: "health", method: "GET", path: "/health", reply: HealthResult, workspaceId: null, timeoutMs: 5_000, retries: 0 }); }
      catch (e) { return { ok: false, turingdb: false, detail: e instanceof IntegrationError ? e.plain : "The learning memory is not answering." }; }
    },
  };
}

function recallQuery(req: Parameters<MemoryClient["recall"]>[0]): [string, string][] {
  const query: [string, string][] = [["workspace_id", req.workspaceId], ["brand_id", req.brandId]];
  if (req.audience) query.push(["audience", req.audience]);
  if (req.platforms.length) query.push(["platforms", req.platforms.join(",")]);
  if (req.goal) query.push(["goal", req.goal]);
  return query;
}

const parse = (text: string): unknown => { if (!text) return null; try { return JSON.parse(text); } catch { return text; } };
