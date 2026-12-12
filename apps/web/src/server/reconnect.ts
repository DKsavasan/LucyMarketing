import "server-only";
import { PRODUCT_NAME } from "@/lib/product.ts";
import { routes } from "@/lib/routes.ts";
import { must, ok, serviceDb } from "./db.ts";
import { notify } from "./notify.ts";
import { cached } from "./reference.ts";

const DAY = 86_400_000;
/** Remind while there are still two weekly reminders left. */
const REMIND_DAYS = 14;

const platformNames = () => cached("platform-names", async () => new Map(must(await serviceDb().from("platforms").select("key, name")).map((p) => [p.key, p.name])));

/** Marks connections that run out soon or already have, and reminds their workspace once a week. */
export async function remindToReconnect(now = new Date()): Promise<{ reminded: number }> {
  const db = serviceDb();
  const names = await platformNames();
  const rows = must(await db.from("ad_connections").select("id, workspace_id, platform, account_name, status, connection_expires_at")
    .in("status", ["connected", "expiring", "expired"]).not("connection_expires_at", "is", null).lte("connection_expires_at", new Date(now.getTime() + REMIND_DAYS * DAY).toISOString()));
  const week = Math.floor(now.getTime() / (7 * DAY));
  for (const row of rows) {
    const left = Math.ceil((new Date(row.connection_expires_at!).getTime() - now.getTime()) / DAY);
    const status = left <= 0 ? "expired" : "expiring";
    if (row.status !== status) ok(await db.from("ad_connections").update({ status }).eq("id", row.id));
    const name = names.get(row.platform) ?? row.platform;
    await notify({
      workspaceId: row.workspace_id, kind: "reconnect", href: routes.connections, email: true, dedupeKey: `reconnect:${row.id}:${week}`,
      title: left <= 0 ? `Reconnect ${name} to keep your ads up to date` : `${name} needs reconnecting in ${left} day${left === 1 ? "" : "s"}`,
      body: left <= 0
        ? `The connection to ${row.account_name} has run out. New ads and results for ${name} are paused in ${PRODUCT_NAME} until you reconnect. It takes about a minute.`
        : `The connection to ${row.account_name} runs out soon. Reconnect before then so publishing and results carry on without a break.`,
    });
  }
  return { reminded: rows.length };
}
