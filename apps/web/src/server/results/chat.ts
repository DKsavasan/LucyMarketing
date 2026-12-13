import "server-only";
import type { Db } from "@marketone/core/db";
import { brandContext } from "@/server/brand/context.ts";
import { sourceFor } from "@/server/clock.ts";
import type { WorkspaceAccess } from "@/server/contract.ts";
import { must, serviceDb } from "@/server/db.ts";
import { plainError, UserError } from "@/server/action.ts";
import { integrationsFor } from "@/server/integrations.ts";
import { branchOf } from "@/server/learning/branch.ts";
import type { ResultsState } from "@/lib/results-params.ts";
import { describeInsights, describeMeanings, describeView } from "./describe.ts";
import { loadResults } from "./load.ts";

export interface ChatTurn { role: "user" | "assistant"; text: string }
const LESSONS = 8;

/** Answers one question about the numbers on screen. The same view is loaded again here, so the browser never supplies a number. */
export async function askAboutResults(i: { access: WorkspaceAccess; db: Db; state: ResultsState; question: string; history: ChatTurn[] }): Promise<ReadableStream<string>> {
  const { workspace, brand } = i.access;
  if (!brand) throw new UserError("Set up your brand first, so there is something to ask about.");
  const [view, about, lessons, { llm }] = await Promise.all([
    loadResults({ workspace, db: i.db, state: { ...i.state, cols: null }, thumbnails: false }), brandContext(workspace.id, brand.id),
    serviceDb().from("lessons").select("text").eq("workspace_id", workspace.id).eq("brand_id", brand.id).eq("enabled", true).eq("branch", branchOf(await sourceFor(workspace.id))).order("created_at", { ascending: false }).limit(LESSONS).then(must), integrationsFor(workspace.id),
  ]);
  const { textStream } = await llm.stream({
    task: "chat", promptKey: "dashboard_chat", cacheable: about.text, ctx: { workspaceId: workspace.id, campaignId: view.state.campaign },
    vars: {
      brandContext: "Given in the context above.", metricMeanings: describeMeanings(view), view: describeView(view), insights: describeInsights(view), lessons: lessons.map((l) => `- ${l.text}`).join("\n") || "None.",
      history: i.history.map((t) => `${t.role === "user" ? "Owner" : "You"}: ${t.text}`).join("\n") || "None.", question: i.question,
    },
  });
  return toStream(textStream);
}

/** If the answer breaks off half way the person is told so in plain words, after the part that did arrive. */
function toStream(text: AsyncIterable<string>): ReadableStream<string> {
  const parts = text[Symbol.asyncIterator]();
  return new ReadableStream<string>({
    async pull(controller) {
      try {
        const next = await parts.next();
        if (next.done) controller.close(); else controller.enqueue(next.value);
      } catch (e) { controller.enqueue(`\n\n${plainError(e, "dashboard chat").message}`); controller.close(); }
    },
    async cancel() { await parts.return?.(); },
  });
}
