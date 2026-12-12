import "server-only";
import { ok } from "@marketone/core/db";
import { IntegrationError, type FalSubmitInput } from "@marketone/integrations";
import { memo } from "@/server/memo.ts";
import { rpc } from "@/server/rpc.ts";
import type { GenContext, GenDeps } from "./context.ts";

export interface Budget { spent: number; cap: number; left: number }
export async function budgetOf(ctx: GenContext): Promise<Budget> {
  const [row] = await rpc("generation_spend", { p_workspace: ctx.workspace.id, p_campaign: ctx.campaign.id });
  const spent = Number(row?.campaign_total ?? 0), month = Number(row?.workspace_month ?? 0);
  return { spent, cap: ctx.capUsd, left: Math.max(0, Math.min(ctx.capUsd - spent, Number(ctx.workspace.monthly_generation_cap_usd) - month)) };
}
export const capNotice = (cap: number) => `This campaign reached its $${cap.toLocaleString("en-US", { maximumFractionDigits: 2 })} limit for making ads, so we stopped there. Raise the limit in settings to make more.`;

type Prices = Map<string, { unit: string; input: number; output: number }>;
const prices = memo<Prices>(60_000, 1);
const pricesOf = (deps: Pick<GenDeps, "db">) => prices.get("all", async () => new Map((ok(await deps.db.from("model_registry").select("task, price")) ?? []).map((r) => { const p = r.price as { unit?: string; input?: number; output?: number }; return [r.task, { unit: p.unit ?? "call", input: p.input ?? 0, output: p.output ?? 0 }]; })));
export interface JobSize { images?: number; seconds?: number; characters?: number }
/** What one job on fal is expected to cost, from the same price rows the bill is estimated with. */
export async function jobPrice(deps: Pick<GenDeps, "db">, task: FalSubmitInput["task"], size: JobSize = {}): Promise<number> {
  const p = (await pricesOf(deps)).get(task);
  if (!p) return 0;
  if (p.unit === "image") return p.output + (size.images ?? 0) * p.input;
  if (p.unit === "second") return p.output * (size.seconds ?? 5);
  if (p.unit === "minute") return p.output * Math.ceil((size.seconds ?? 5) / 60);
  return p.unit === "thousand_chars" ? (p.output * (size.characters ?? 0)) / 1000 : p.output;
}

/**
 * Stops a paid job that would take the campaign past its limit. Called once the job is claimed, so jobs being sent at the same
 * moment, this one included, are already counted and cannot slip past the limit together.
 */
export async function mustAfford(deps: GenDeps, ctx: GenContext): Promise<void> {
  const [b, held] = await Promise.all([budgetOf(ctx), deps.db.from("assets").select("cost_usd").eq("campaign_id", ctx.campaign.id).eq("status", "running").is("request_id", null).then(ok)]);
  const needed = (held ?? []).reduce((s, a) => s + Number(a.cost_usd), 0);
  if (needed > b.left) throw new IntegrationError({ vendor: "fal", kind: "budget", message: `Needs $${needed.toFixed(2)}, $${b.left.toFixed(2)} left`, plain: capNotice(b.cap), retryable: false });
}

/** Writing, checking and tagging one ad on the text models, measured on real runs and rounded up. */
export const TEXT_PER_AD = 0.3;
/** What one ad still needs from start to finish, for deciding how many ads the limit allows. */
export async function adPrice(deps: GenDeps, o: { masters: number; positions: number; withPhotos: boolean; ownOnly: boolean; videoSeconds: number; shots: number }): Promise<number> {
  if (o.masters === 0) return TEXT_PER_AD;
  const draft = o.ownOnly ? 0 : await jobPrice(deps, o.withPhotos ? "image_draft" : "image_scene", { images: 2 });
  const still = await jobPrice(deps, "image_draft", { images: 2 });
  const pictures = o.ownOnly ? 0 : draft * o.positions + (await jobPrice(deps, "image_final", { images: 3 })) + still * (o.masters - 1) * o.positions;
  const film = o.videoSeconds ? still * o.shots + (await jobPrice(deps, "video_standard", { seconds: o.videoSeconds })) + (await jobPrice(deps, "voiceover", { characters: o.videoSeconds * 16 })) + (await jobPrice(deps, "music", { seconds: o.videoSeconds })) : 0;
  return TEXT_PER_AD + pictures + film;
}
