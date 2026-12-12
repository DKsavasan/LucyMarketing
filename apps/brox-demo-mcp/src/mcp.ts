import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { BroxAudience, BroxQuestionKey, BroxStudy, BroxStudyInput } from "@marketone/core";
import { IntegrationError } from "@marketone/integrations";
import type { BroxService } from "./service.ts";
import { ChargeTo, ToolError, type Log } from "./types.ts";

const Source = z.literal("simulated").describe("Every answer from this server comes from invented people");
const Counts = z.array(z.object({ name: z.string(), count: z.number().int() }));

const Charge = ChargeTo.optional().describe("The workspace and campaign that the model calls are counted towards");

export const RunStudyInput = BroxStudyInput.extend({
  twinRefs: z.array(z.string().max(64)).min(1).max(50).optional().describe("From match_twins. Left out, the server matches the audience itself"),
  questions: z.array(z.object({ key: BroxQuestionKey, text: z.string(), scored: z.boolean().optional() })).optional().describe("The fixed set of ten. This server always asks all ten"),
  campaignDescription: z.string().optional(),
  sector: z.string().optional().describe("Defaults to the sector of the audience"),
  idempotencyKey: z.string().min(1).max(300).optional().describe("The same key always gives the same study back. A failed study is started again and keeps the answers it has"),
  chargeTo: Charge,
});
export const GetStudyOutput = BroxStudy.extend({ source: Source });

export function buildMcpServer(service: BroxService, log: Log): McpServer {
  const server = new McpServer({ name: "brox-demo", version: "1.0.0" }, {
    instructions: "A demo of audience testing on digital twins. The twins are invented people played by a language model, and every result is marked as simulated. Call match_twins with an audience, run_study with the twins it returns and the ads to test, then get_study every few seconds until it is complete.",
  });

  const answer = <T extends object>(tool: string, run: () => Promise<T>, say: (value: T) => string) => async (): Promise<CallToolResult> => {
    try {
      const value = await run();
      return { structuredContent: value as Record<string, unknown>, content: [{ type: "text", text: say(value) }] };
    } catch (e) {
      const known = e instanceof ToolError ? e.message : e instanceof IntegrationError ? e.plain : null;
      if (!(e instanceof ToolError)) log("tool_failed", { tool, reason: e instanceof Error ? e.message : String(e) });
      return { isError: true, content: [{ type: "text", text: known ?? "The audience test service had a problem. Try again in a moment." }] };
    }
  };

  server.registerTool("list_panels", {
    title: "List panels", description: "Which twin panels exist, with how many people by country, age band and interest.",
    inputSchema: z.object({}),
    outputSchema: z.object({ source: Source, panels: z.array(z.object({ key: z.string(), name: z.string(), sector: z.string(), twins: z.number().int(), ready: z.number().int().describe("How many are already written"), countries: Counts, ageBands: Counts, interests: Counts })) }),
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async () => answer("list_panels", () => service.listPanels(), (r) => `${r.panels.length} panels.`)());

  server.registerTool("match_twins", {
    title: "Match twins", description: "Takes an audience (age range, countries, interests, situation) and returns twin references, each with a match score from 0 to 1. The same audience key always returns the same people.",
    inputSchema: z.object({ audience: BroxAudience, size: z.number().int().min(1).max(50).default(40), chargeTo: Charge }),
    outputSchema: z.object({
      source: Source, panelKey: z.string(), requested: z.number().int(), matched: z.number().int(), matchQuality: z.number(),
      twins: z.array(z.object({ twinRef: z.string(), matchScore: z.number(), age: z.number().int(), country: z.string(), interests: z.array(z.string()) })),
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async ({ audience, size, chargeTo }) => answer("match_twins", () => service.matchTwins(audience, size, chargeTo), (r) => `${r.matched} of ${r.requested} people matched, quality ${r.matchQuality}.`)());

  server.registerTool("run_study", {
    title: "Run a study", description: "Starts a test: each twin looks at all the ads alone and answers ten questions. Returns a study id at once. Ask get_study for progress and results.",
    inputSchema: RunStudyInput,
    outputSchema: z.object({ source: Source, studyId: z.string(), status: BroxStudy.shape.status, panel: BroxStudy.shape.panel }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async ({ questions: _questions, campaignDescription: _description, ...study }) => answer("run_study", () => service.runStudy(study), (r) => `Study ${r.studyId} is ${r.status}.`)());

  server.registerTool("get_study", {
    title: "Get a study", description: "Progress, then the results: the answers per twin, a score and rank per ad, grouped reasons and objections, a confidence and any caveats. Results so far are included while it runs. A study that failed says why in error.",
    inputSchema: z.object({ studyId: z.string() }),
    outputSchema: GetStudyOutput,
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ studyId }) => answer("get_study", () => service.getStudy(studyId), (s) => `Study ${s.studyId} is ${s.status}, ${Math.round(s.progress * 100)}% done.${s.error ? ` ${s.error}` : ""}`)());

  server.registerTool("ask_twin", {
    title: "Ask a twin", description: "One follow-up question to one twin inside a study, such as what put them off the headline. The twin answers in their own voice.",
    inputSchema: z.object({ studyId: z.string(), twinRef: z.string(), question: z.string().trim().min(2).max(600), chargeTo: Charge }),
    outputSchema: z.object({ source: Source, studyId: z.string(), twinRef: z.string(), question: z.string(), answer: z.string() }),
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async (args) => answer("ask_twin", () => service.askTwin(args), (r) => r.answer)());

  return server;
}
