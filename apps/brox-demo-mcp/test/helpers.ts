import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { BroxAudience, BroxItem, ModelTask } from "@marketone/core";
import { createLlmDouble, type CallContext, type IntegrationDeps, type LlmClient, type PromptTemplate, type UsageRecord } from "@marketone/integrations";
import { doubleAnswers } from "../src/double.ts";
import { createHttpServer } from "../src/http.ts";
import type { ImageLoader } from "../src/images.ts";
import { createBroxService, type BroxService, type ServiceOptions } from "../src/service.ts";
import { createMemoryStore, type MemoryStore } from "./memory-store.ts";

export const TOKEN = "test-token-for-the-demo-server";

/** The prompts as their author wrote them, so a renamed variable fails here. */
function promptFile(key: string): PromptTemplate {
  const text = readFileSync(new URL(`../../../supabase/prompts/creative/${key}.md`, import.meta.url), "utf8");
  const [, system = "", template = ""] = /^# System\n([\s\S]*?)^# Template\n([\s\S]*)$/m.exec(text) ?? [];
  if (!system || !template) throw new Error(`Cannot read the prompt ${key}`);
  return { key, version: 1, task: /^task: (\w+)$/m.exec(text)![1] as ModelTask, system, template };
}
export const usage: UsageRecord[] = [];
export const deps: IntegrationDeps = {
  async recordUsage(u) { usage.push(u); },
  cache: { async get() { return null; }, async set() {} },
  models: { async get(task) { return { task, provider: "double", modelId: "double", params: {}, price: { unit: "tokens", input: 0, output: 0 }, enabled: true }; } },
  prompts: { async get(key) { return promptFile(key); } },
};

export interface Call { promptKey: string; vars: Record<string, string>; images: number; ctx: CallContext }
/** A fake model that remembers what it was asked. `before` can slow it down or make it fail. */
export function fakeLlm(before: (call: Call) => unknown = () => undefined): { llm: LlmClient; calls: Call[]; peak(): number } {
  const inner = createLlmDouble({ llmProvider: "double", memoryUrl: "", memoryToken: "", broxUrl: "", broxToken: "" }, deps, { overrides: doubleAnswers });
  const calls: Call[] = [];
  let running = 0;
  let most = 0;
  const around = async <T>(i: { promptKey: string; vars: Record<string, string>; images?: unknown[]; ctx: CallContext }, run: () => Promise<T>): Promise<T> => {
    const call = { promptKey: i.promptKey, vars: i.vars, images: i.images?.length ?? 0, ctx: i.ctx };
    calls.push(call);
    if (i.promptKey === "twin_answer") most = Math.max(most, ++running);
    try { await before(call); return await run(); } finally { if (i.promptKey === "twin_answer") running--; }
  };
  return { calls, peak: () => most, llm: { object: (i) => around(i, () => inner.object(i)), text: (i) => around(i, () => inner.text(i)), stream: (i) => inner.stream(i) } };
}

export const audience = (over: Partial<BroxAudience> = {}): BroxAudience => ({
  key: "group-1", name: "Tired parents", description: "Parents of small children who sleep badly", ageMin: 25, ageMax: 44, countries: ["Germany", "France"], interests: ["sleep", "cooking", "running"], situation: "Up twice a night", sector: "fitness", ...over,
});
export const items = (count: number): BroxItem[] => Array.from({ length: count }, (_, i) => ({
  itemId: `ad_${i + 1}`, platform: i % 2 ? "tiktok" : "meta", headline: `Headline number ${i + 1}`, body: `Body text ${i + 1} with a reason to look`, offer: i % 2 ? null : "10 off the first order", button: "Shop now",
  visualDescription: `A kitchen table, version ${i + 1}`, imageUrls: [], script: null, intendedMessage: `You get thing ${i + 1} delivered`,
}));
export const study = (over: Record<string, unknown> = {}) => ({ round: 1 as const, campaign: { brand: "Acme", product: "a thing for the kitchen", goalAction: "buy" }, audience: audience(), context: null, items: items(4), panelSize: 12, ...over });

const FAST: Partial<ServiceOptions> = { retryMs: 1, heartbeatMs: 20, answerBudgetMs: 5_000, answerHardMs: 10_000, summaryMs: 3_000 };
const opened: (() => Promise<void>)[] = [];
export const closeAll = async () => { for (const close of opened.splice(0).reverse()) await close(); };

export interface Running { url: string; service: BroxService; store: MemoryStore; client(token?: string): Promise<Client>; call<T = Record<string, unknown>>(name: string, args?: Record<string, unknown>): Promise<T>; finished(studyId: string): Promise<Record<string, any>> }
export async function startServer(o: { llm: LlmClient; store?: MemoryStore; options?: Partial<ServiceOptions>; images?: ImageLoader }): Promise<Running> {
  const store = o.store ?? createMemoryStore();
  const service = createBroxService({ store, llm: o.llm, images: o.images ?? (async () => ({ byItem: new Map(), failed: [] })), options: { ...FAST, ...o.options } });
  const http = createHttpServer({ service, token: TOKEN, log: () => undefined });
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
  opened.push(async () => { await service.stop(); http.closeAllConnections(); await new Promise((r) => http.close(r)); });
  const url = `http://127.0.0.1:${(http.address() as AddressInfo).port}/mcp`;
  let shared: Promise<Client> | null = null;
  const connect = async (token = TOKEN) => {
    const client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
    opened.push(() => client.close());
    return client;
  };
  const call = async <T,>(name: string, args: Record<string, unknown> = {}): Promise<T> => {
    const client = await (shared ??= connect());
    // Listing first makes the client check every answer against the tool's output schema.
    await client.listTools();
    const r = await client.callTool({ name, arguments: args });
    if (r.isError) throw new Error((r.content as { text: string }[])[0]!.text);
    return r.structuredContent as T;
  };
  return {
    url, service, store, client: connect, call,
    async finished(studyId) {
      for (let i = 0; i < 500; i++) {
        const s = await call<Record<string, any>>("get_study", { studyId });
        if (s.status === "complete" || s.status === "failed") return s;
        await new Promise((r) => setTimeout(r, 20));
      }
      throw new Error("The study did not finish");
    },
  };
}
