import "server-only";
import type { Database, Json } from "@marketone/core/db";
import { requireWorkspace } from "@/server/access.ts";
import { plainError } from "@/server/action.ts";
import { audit } from "@/server/audit.ts";
import { must, serviceDb } from "@/server/db.ts";
import { rateLimit } from "@/server/limits.ts";
import { signedUrls } from "@/server/media.ts";

type Table = keyof Database["public"]["Tables"] | "campaign_reviews";
/** Everything the workspace made or was told, in the order a person would look for it. Left out: secrets, the inner workings of sample data, and queues. */
const TABLES: { table: Table; order: string[] }[] = [
  ...(["brands", "products", "facts", "phrases", "personas", "competitors", "brand_assets", "campaigns", "audience_groups", "concepts", "ads", "ad_edits", "assets"] as const).map((table) => ({ table, order: ["id"] })),
  { table: "campaign_platforms", order: ["campaign_id", "platform"] }, { table: "budget_allocations", order: ["group_id", "platform"] }, { table: "platform_entities", order: ["id"] }, { table: "metrics_daily", order: ["id"] },
  { table: "metric_breakdowns_daily", order: ["id"] }, { table: "metric_reach", order: ["entity_id", "range_key"] }, { table: "site_results_daily", order: ["ad_id", "platform", "date"] },
  ...(["outcomes", "brox_studies", "judge_scores", "judge_grades", "lessons"] as const).map((table) => ({ table, order: ["id"] })), { table: "campaign_reviews", order: ["campaign_id"] },
  ...(["digests", "insights", "suggested_actions", "notifications", "banned_phrases", "usage_costs", "audit_log"] as const).map((table) => ({ table, order: ["id"] })),
];
/** Columns that mean nothing outside this app. */
const HIDDEN = new Set(["embedding", "request_id", "cache_key", "workspace_id", "undo", "extras"]);
const PAGE = 1000, LINK_SECONDS = 7 * 86_400;

async function* parts(workspaceId: string): AsyncGenerator<string> {
  const db = serviceDb(), workspace = must(await db.from("workspaces").select("name, currency, timezone, created_at").eq("id", workspaceId).single());
  yield `{"exported_at":${JSON.stringify(new Date().toISOString())},"note":"Links to files work for 7 days.","workspace":${JSON.stringify(workspace)}`;
  for (const { table, order } of TABLES) {
    yield `,\n${JSON.stringify(table)}:[`;
    for (let from = 0; ; from += PAGE) {
      const base = db.from(table as "brands").select("*").eq("workspace_id", workspaceId).range(from, from + PAGE - 1);
      const rows = must(await order.reduce((q, column) => q.order(column as "id"), base)) as unknown as Record<string, Json>[];
      const links = table === "assets" || table === "brand_assets" ? await signedUrls(rows.map((r) => (typeof r.storage_path === "string" ? r.storage_path : null)), LINK_SECONDS) : {};
      const text = rows.map((r) => JSON.stringify({ ...Object.fromEntries(Object.entries(r).filter(([k]) => !HIDDEN.has(k))), ...(links[String(r.storage_path)] ? { link: links[String(r.storage_path)] } : {}) })).join(",\n");
      if (text) yield `${from ? "," : ""}\n${text}`;
      if (rows.length < PAGE) break;
    }
    yield "]";
  }
  yield "}\n";
}

/** GET handler: a JSON file with the workspace's data, for owners and admins. It is sent as it is read, so size does not matter. */
export async function exportWorkspace(): Promise<Response> {
  try {
    const { user, workspace } = await requireWorkspace("admin");
    const limit = await rateLimit(`workspace-export:${workspace.id}`, 5, 3600);
    if (!limit.allowed) return Response.json({ error: { message: "You have exported this a few times already. Try again in an hour." } }, { status: 429, headers: { "retry-after": String(limit.retryAfter) } });
    await audit({ workspaceId: workspace.id, actorId: user.id, action: "workspace.exported", targetType: "workspace", targetId: workspace.id });
    const encoder = new TextEncoder(), rows = parts(workspace.id);
    const body = new ReadableStream<Uint8Array>({
      async pull(c) { const next = await rows.next(); if (next.done) c.close(); else c.enqueue(encoder.encode(next.value)); },
      async cancel() { await rows.return(undefined); },
    });
    const name = workspace.name.normalize("NFKD").replace(/[^\w -]+/g, "").trim().replace(/\s+/g, "-").toLowerCase().slice(0, 60) || "workspace";
    return new Response(body, { headers: { "content-type": "application/json; charset=utf-8", "content-disposition": `attachment; filename="${name}-${new Date().toISOString().slice(0, 10)}.json"`, "cache-control": "private, no-store" } });
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e) throw e;
    const { message } = plainError(e, "workspace export");
    return Response.json({ error: { message } }, { status: 400 });
  }
}
