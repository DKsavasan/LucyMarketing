import { frameworkSlots } from "@marketone/core";
import { must } from "@marketone/core/db";
import { buildAd, lookAd } from "@/server/generation/ad.ts";
import { makeCampaign } from "@/server/generation/campaign.ts";
import type { GenDeps } from "@/server/generation/context.ts";
import { makeFilm } from "@/server/generation/film.ts";
import { makeGroup, type Crew, type GroupResult } from "@/server/generation/group.ts";
import { line } from "@/server/generation/run.ts";
import type { Steps } from "@/server/generation/steps.ts";
import { admin } from "../support/db.ts";
import { base, concepts } from "./answers.ts";
import type { Runner } from "./runner.ts";

let slots: Map<string, string[]> | null = null;
export async function answers(over: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  slots ??= new Map(must(await admin.from("frameworks").select("key, slots").eq("enabled", true)).map((f) => [f.key, frameworkSlots(f.slots).map((s) => s.key)]));
  return { ...base, concepts: concepts(slots), ...over };
}

/** The whole job wired the way the Inngest functions wire it, with every ad as its own little run. */
export const campaignJob = (runner: Runner, deps: GenDeps, job: { workspaceId: string; campaignId: string }, over: (crew: Crew) => Crew = (c) => c, /** Where the answer of a whole group can get lost. */ around: (groupId: string, run: () => Promise<GroupResult>) => Promise<GroupResult> = (_, run) => run()) => (steps: Steps) =>
  makeCampaign(deps, steps, (groupId) => {
    const s = runner.within(steps, groupId.slice(0, 4)), at = (adId: string) => ({ campaignId: job.campaignId, adId });
    const of = (part: string, id: string) => runner.within(s, `${part}:${id.slice(0, 6)}`);
    const crew: Crew = { look: (id) => lookAd(deps, of("look", id), at(id)), build: (id) => buildAd(deps, of("build", id), at(id)), film: (id) => makeFilm(line(deps, of("film", id), at(id))) };
    return around(groupId, () => makeGroup(deps, s, over(crew), { campaignId: job.campaignId, groupId }));
  }, job);

export async function stateOf(campaignId: string) {
  const [campaign, ads, concepts, assets, studies, scores, refs, progress] = await Promise.all([
    admin.from("campaigns").select("*").eq("id", campaignId).single().then(must), admin.from("ads").select("*").eq("campaign_id", campaignId).order("created_at").then(must), admin.from("concepts").select("*").eq("campaign_id", campaignId).order("position").then(must),
    admin.from("assets").select("*").eq("campaign_id", campaignId).then(must), admin.from("brox_studies").select("*").eq("campaign_id", campaignId).then(must), admin.from("judge_scores").select("*").eq("campaign_id", campaignId).then(must),
    admin.from("design_references").select("*").eq("campaign_id", campaignId).then(must), admin.from("progress_events").select("*").eq("subject_id", campaignId).order("id").then(must),
  ]);
  return { campaign, ads, concepts, assets, studies, scores, refs, progress };
}
