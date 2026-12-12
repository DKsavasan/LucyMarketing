import "server-only";
import { serviceDb, must } from "./db.ts";
import { serverEnv } from "@/env.ts";

/** The demo clock when the workspace runs on demo data, otherwise the real time. */
export async function workspaceNow(workspaceId: string): Promise<Date> {
  if ((await sourceFor(workspaceId)) === "live") return new Date();
  return new Date(must(await serviceDb().rpc("demo_now", { p_workspace: workspaceId })));
}

/** Which results this workspace looks at. Its own setting wins over the environment. */
export async function sourceFor(workspaceId: string): Promise<"demo" | "live"> {
  const row = must(await serviceDb().from("workspaces").select("ads_mode").eq("id", workspaceId).maybeSingle());
  return row.ads_mode === "live" || row.ads_mode === "demo" ? row.ads_mode : serverEnv().ADS_MODE;
}
