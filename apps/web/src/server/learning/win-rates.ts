import "server-only";
import type { Db, Json, Row } from "@marketone/core/db";
import { must, ok, serviceDb } from "@/server/db.ts";
import { pickPlaybook } from "@/server/generation/context.ts";
import { cached } from "@/server/reference.ts";
import { learningRpc } from "./tables.ts";

export interface WinRate { key: string; name: string; ads: number; wins: number; rate: number | null; index: number | null }
export interface WinRates { frameworks: WinRate[]; playbooks: WinRate[] }

export const frameworkRows = () => cached("learning:framework-rows", async () => must(await serviceDb().from("frameworks").select("*").order("name")));
export const playbookRows = () => cached("learning:playbook-rows", async () => must(await serviceDb().from("playbooks").select("*").order("label")));

/** How often ads built on each framework beat the brand's average, and the same for the playbook each campaign followed. Only ads that spent enough count. */
export async function winRates(i: { workspaceId: string; source: "demo" | "live"; brand: Pick<Row<"brands">, "id" | "positioning"> }, db: Db = serviceDb()): Promise<WinRates> {
  const [rows, frameworks, playbooks] = await Promise.all([learningRpc(db, "framework_results", { p_workspace: i.workspaceId, p_source: i.source, p_brand: i.brand.id }), frameworkRows(), playbookRows()]);
  return {
    frameworks: total(rows.map((r) => ({ ...r, key: r.framework })), frameworks.map((f) => ({ key: f.key, name: f.name }))),
    playbooks: total(rows.map((r) => ({ ...r, key: pickPlaybook(playbooks.filter((p) => p.enabled), i.brand.positioning as Json, r.goal)?.key ?? "" })), playbooks.map((p) => ({ key: p.key, name: p.label }))).filter((p) => p.ads > 0),
  };
}

function total(rows: { key: string; ads: number; wins: number; avg_index: number }[], names: { key: string; name: string }[]): WinRate[] {
  return names.map(({ key, name }) => {
    const own = rows.filter((r) => r.key === key), ads = own.reduce((s, r) => s + Number(r.ads), 0), wins = own.reduce((s, r) => s + Number(r.wins), 0);
    return { key, name, ads, wins, rate: ads ? wins / ads : null, index: ads ? Math.round((own.reduce((s, r) => s + Number(r.avg_index) * Number(r.ads), 0) / ads) * 100) / 100 : null };
  }).sort((a, b) => Number(b.ads > 0) - Number(a.ads > 0) || (b.index ?? 0) - (a.index ?? 0));
}

/** For the admin screen: every workspace on the same kind of data added together. Counts only, nothing that names a customer. */
export async function allFrameworkRates(source: "demo" | "live", db: Db = serviceDb()): Promise<WinRate[]> {
  const workspaces = ok(await db.from("workspaces").select("id").limit(1000)) ?? [];
  const [lists, frameworks] = await Promise.all([Promise.all(workspaces.map((w) => learningRpc(db, "framework_results", { p_workspace: w.id, p_source: source }))), frameworkRows()]);
  return total(lists.flat().map((r) => ({ ...r, key: r.framework })), frameworks.map((f) => ({ key: f.key, name: f.name })));
}
