import "server-only";
import { InsightTexts, unknownNumbers, type InsightDraft } from "@marketone/core";
import { integrationsFor } from "@/server/integrations.ts";
import { reportError } from "@/server/report.ts";

export interface Wording { what: string; why: string; actionLabel: string }
const own = (d: InsightDraft): Wording => ({ what: d.what, why: d.why, actionLabel: d.actionLabel });
const source = (d: InsightDraft) => [d.what, d.why, d.actionLabel, ...d.evidence.flatMap((e) => [e.label, e.value])].join("\n");

/**
 * Keeps the model's sentences only when they say the same thing: no number that was not worked out by the app, and none of the finding's own
 * numbers left out. Anything else falls back to the sentences the app wrote itself.
 */
export function checkWording(draft: InsightDraft, written: Wording): Wording {
  const from = source(draft);
  const fine = (text: string, max: number) => text.trim().length > 0 && text.length <= max && !text.includes("—") && unknownNumbers(from, text).length === 0;
  const complete = unknownNumbers(`${written.what}\n${written.why}`, `${draft.what}\n${draft.why}`).length === 0;
  if (!complete || !fine(written.what, 320) || !fine(written.why, 320)) return own(draft);
  return { what: written.what.trim(), why: written.why.trim(), actionLabel: draft.actionLabel && fine(written.actionLabel, 60) && unknownNumbers(written.actionLabel, draft.actionLabel).length === 0 ? written.actionLabel.trim() : draft.actionLabel };
}

/** One call for all new insights. Never throws: the app's own sentences are always good enough to show. */
export async function wordInsights(i: { workspaceId: string; campaignId: string | null; brandName: string; drafts: InsightDraft[] }): Promise<Wording[]> {
  if (i.drafts.length === 0) return [];
  try {
    const { llm } = await integrationsFor(i.workspaceId);
    const insights = i.drafts.map((d, n) => [
      `id: ${n + 1}`, `kind: ${d.kind.replaceAll("_", " ")}`, `what happened: ${d.what}`, `why it matters: ${d.why}`, `action: ${d.actionLabel || "None."}`, `numbers: ${d.evidence.map((e) => `${e.label} ${e.value}`).join("; ") || "None."}`,
    ].join("\n")).join("\n\n");
    const { object } = await llm.object({ task: "insight_text", promptKey: "insight_text", vars: { brandName: i.brandName, insights }, schema: InsightTexts, schemaName: "InsightTexts", ctx: { workspaceId: i.workspaceId, campaignId: i.campaignId } });
    const byId = new Map(object.insights.map((t) => [t.id.trim(), t]));
    return i.drafts.map((d, n) => { const t = byId.get(String(n + 1)); return t ? checkWording(d, t) : own(d); });
  } catch (e) {
    reportError(e, "insight wording", { workspaceId: i.workspaceId });
    return i.drafts.map(own);
  }
}
