import { parseResults } from "@/lib/results-params.ts";
import { requireWorkspace } from "@/server/access.ts";
import { plainError } from "@/server/action.ts";
import { userDb } from "@/server/db.ts";
import { rateLimit } from "@/server/limits.ts";
import { csvName, csvStream } from "@/server/results/csv.ts";
import { exportRows } from "@/server/results/export.ts";
import { loadResults } from "@/server/results/load.ts";

/** The table on screen as a CSV file: same filters, same columns, same order, with every row. Takes the same address as /results. */
export async function GET(request: Request): Promise<Response> {
  try {
    const { user, workspace } = await requireWorkspace();
    const limit = await rateLimit(`results-export:${user.id}`, 30, 600);
    if (!limit.allowed) return Response.json({ error: { message: "That is a lot of exports in a short time. Try again in a few minutes." } }, { status: 429, headers: { "retry-after": String(limit.retryAfter) } });
    const view = await loadResults({ workspace, db: await userDb(), state: parseResults(new URL(request.url)), allRows: true, thumbnails: false });
    return new Response(csvStream(exportRows(view)), {
      headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${csvName([view.title, view.table.kind, view.range.since, "to", view.range.until])}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" },
    });
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e) throw e;
    return Response.json({ error: plainError(e, "results export") }, { status: 500 });
  }
}
