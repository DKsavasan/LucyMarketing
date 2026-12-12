import { type BroxAdapter, type BroxStudy, type BroxStudyInput } from "@marketone/core";
import recorded from "./brox-tools.json" with { type: "json" };
import { isStudyReport, mapStudy, type BroxMapping } from "./judge-results.ts";
import { callVendor, hashKey } from "./lib/call.ts";
import { asText, buildArgs, createMcpConnection, loose, resolveTool, rowsOf, type McpTool } from "./lib/mcp.ts";
import { IntegrationError, type CallContext, type ErrorKind, type IntegrationConfig, type IntegrationDeps, type JudgeClient } from "./types.ts";

export { parseBroxImport, scoreItem, rankItems } from "./judge-results.ts";

type Job = keyof BroxMapping["tools"];
const DAY = 86_400;
const TIMEOUT_MS = 30_000;
const NO_CONTEXT: CallContext = { workspaceId: null };
export const defaultBroxMapping = recorded as BroxMapping;

/** Whose spending the server's own model calls belong to. Only a server with a `chargeTo` input gets it, which is our demo server: our ids mean nothing to Brox. */
const chargeTo = (ctx: CallContext) => (ctx.workspaceId ? { workspaceId: ctx.workspaceId, ...(ctx.campaignId ? { campaignId: ctx.campaignId } : {}) } : undefined);

const fail = (kind: ErrorKind, message: string, plain: string) => new IntegrationError({ vendor: "brox", kind, message, plain });

export function createJudge(config: IntegrationConfig, deps: IntegrationDeps, options: { mapping?: BroxMapping } = {}): JudgeClient {
  const adapter: BroxAdapter = config.judgeAdapter ?? "simulated";
  if (adapter === "brox_demo_import") return importOnly();
  const mapping = options.mapping ?? defaultBroxMapping;
  const mcp = createMcpConnection({ vendor: "brox", url: config.broxUrl, token: config.broxToken });

  let known: Promise<McpTool[]> | null = null;
  const toolFor = async (job: Job, ctx: CallContext): Promise<McpTool> => {
    known ??= callVendor(deps, { vendor: "brox", task: "tools", ctx, timeoutMs: TIMEOUT_MS, run: async (signal) => ({ value: await mcp.listTools(signal, TIMEOUT_MS) }) }).then((r) => r.value);
    const tools = await known.catch((e) => { known = null; throw e; });
    const tool = resolveTool(tools, mapping.tools[job], mapping.synonyms);
    if (!tool) throw fail("not_found", `No tool on the Brox server matches "${job}". Check brox-tools.json.`, "The audience test is not available right now.");
    return tool;
  };
  const call = async (job: Job, values: Record<string, unknown>, ctx: CallContext, cache?: { key: string; ttlSeconds: number }): Promise<unknown> => {
    if (!config.broxUrl) throw fail("not_configured", "BROX_MCP_URL is not set", adapter === "brox_live" ? "Brox is not connected yet. Add its address and token in settings." : "The audience test is not set up yet.");
    const tool = await toolFor(job, ctx);
    const { value } = await callVendor(deps, {
      vendor: "brox", task: job, ctx, timeoutMs: TIMEOUT_MS, cache,
      run: async (signal) => ({ value: await mcp.callTool(tool.name, buildArgs(tool, mapping.tools[job], structuredClone({ ...values, chargeTo: chargeTo(ctx) }), mapping.synonyms), signal, TIMEOUT_MS, job === "get" ? (data) => isStudyReport(data, mapping) : undefined) }),
    });
    return value;
  };
  const match = async (audience: BroxStudyInput["audience"], size: number, ctx: CallContext) => {
    const data = await call("match", { ...audience, audience, size }, ctx, { key: await hashKey("brox", config.broxUrl, "match", audience, size), ttlSeconds: 3_600 });
    const rows = rowsOf(data, "twins");
    const refs = rows.map((r) => asText(loose(r, ...mapping.fields.twinRef!))).filter((r): r is string => r !== null);
    const bare = loose(data, "twinRefs", "twins");
    const twins = refs.length ? refs : Array.isArray(bare) ? bare.filter((t): t is string => typeof t === "string") : [];
    const scores = rows.map((r) => Number(loose(r, "matchScore", "score", "match"))).filter(Number.isFinite);
    const matched = Number(loose(data, "matched", "count", "total") ?? twins.length);
    const quality = Number(loose(data, "matchQuality", "quality") ?? (scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0));
    return { twins, matched: Number.isFinite(matched) ? matched : twins.length, quality: Number.isFinite(quality) ? quality : 0 };
  };

  return {
    adapter,
    async matchPanel(audience, size, ctx = NO_CONTEXT) {
      const { matched, quality } = await match(audience, size, ctx);
      return { matched, quality };
    },
    async runStudy(input, idempotencyKey, ctx = NO_CONTEXT) {
      // A job that is retried after the study started must get the same study back, not pay for a second one.
      const key = await hashKey("brox", config.broxUrl, "run", idempotencyKey);
      const earlier = await deps.cache.get(key);
      if (typeof earlier === "string") return { studyId: earlier };
      const { twins } = await match(input.audience, input.panelSize, ctx);
      const { brand, product, goalAction } = input.campaign;
      const fill = (text: string) => text.replaceAll("{goal action}", goalAction).replaceAll("{N}", String(input.items.length));
      const data = await call("run", {
        twins, audience: input.audience, items: input.items, campaign: input.campaign, context: input.context, round: input.round, size: input.panelSize, sector: input.audience.sector, idempotencyKey,
        campaignDescription: `${brand} sells ${product}. The goal is for people to ${goalAction}.`,
        questions: mapping.questions.map((q) => ({ ...q, text: fill(q.text) })),
      }, ctx);
      const studyId = asText(typeof data === "string" ? data : loose(data, ...mapping.fields.studyId!));
      if (!studyId) throw fail("invalid_output", "run_study did not return a study id", "The audience test did not start.");
      await deps.cache.set(key, "brox", studyId, 7 * DAY);
      return { studyId };
    },
    async getStudy(studyId, ctx = NO_CONTEXT): Promise<BroxStudy> {
      const study = mapStudy(await call("get", { studyId }, ctx), mapping, { source: adapter, studyId });
      if (!study) throw fail("invalid_output", "get_study answered in a shape the adapter does not know", "The audience test gave an answer we could not read.");
      return study;
    },
    async askTwin({ studyId, twinRef, question, ctx = NO_CONTEXT }) {
      const data = await call("ask", { studyId, twinRef, question }, ctx);
      const answer = asText(typeof data === "string" ? data : loose(data, ...mapping.fields.answer!));
      if (!answer) throw fail("invalid_output", "ask_twin returned no answer", "That person did not answer. Try asking another way.");
      return { answer };
    },
  };
}

/** Results arrive as a file that parseBroxImport reads, so there is no server to call. */
function importOnly(): JudgeClient {
  const no = async (): Promise<never> => { throw fail("not_configured", "brox_demo_import has no server; use parseBroxImport on the uploaded file", "Upload the results file from Brox to use this option."); };
  return { adapter: "brox_demo_import", matchPanel: no, runStudy: no, getStudy: no, askTwin: no };
}
