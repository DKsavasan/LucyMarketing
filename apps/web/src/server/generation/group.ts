import "server-only";
import { must, ok } from "@marketone/core/db";
import { progress } from "@/server/progress.ts";
import type { Built } from "./ad.ts";
import { bringBack, nextCall, planCalls, settleConcepts, writeConcepts } from "./concepts.ts";
import { groupOf, loadContext, type GenContext, type GenDeps } from "./context.ts";
import type { FilmResult } from "./film.ts";
import { finaliseGroup, releaseFilm } from "./finalise.ts";
import { runStudy } from "./judge.ts";
import { adItems, ideaItems, openAds, openEarly, openReplacements } from "./select.ts";
import { NOTHING_TO_SAY, NO_IDEA_HELD } from "./shortfall.ts";
import { isFinished, STOPPED } from "./stalled.ts";
import { attempt, type Attempt, type Steps } from "./steps.ts";

/** Who does the work on one ad. In the app each call is its own job, so one ad crashing never touches another. */
export interface Crew { look(adId: string): Promise<unknown>; build(adId: string): Promise<Built>; film(adId: string): Promise<FilmResult> }
export interface GroupResult { ready: number; stopped: string | null; plain: string | null }

/** Everything one audience group needs, from blank page to its best ads. Groups never wait for each other. */
export async function makeGroup(deps: GenDeps, steps: Steps, crew: Crew, job: { campaignId: string; groupId: string }): Promise<GroupResult> {
  const { campaignId, groupId } = job;
  const load = () => loadContext(deps, campaignId);
  const go = <T>(id: string, fn: (ctx: GenContext) => Promise<T>): Promise<Attempt<T>> => attempt(steps, id, async () => fn(await load()));
  const say = (ctx: GenContext, step: string, label: string, detail: Record<string, string | number> = {}, status: "running" | "done" | "info" = "running") =>
    progress({ workspaceId: ctx.workspace.id, subject: { type: "campaign", id: ctx.campaign.id }, step: `${step}:${groupId}`, label, status, detail: { groupId, ...detail } });

  // The first picture starts as soon as the first ideas are in, while the rest are still being written and tested
  let early: Promise<unknown> | null = null;
  const startEarly = () => { early ??= (async () => { const opened = await go("early", (ctx) => openEarly(deps, ctx, groupId)); if (opened.ok) await steps.parallel(opened.value.map((id) => () => crew.look(id).catch(() => null))); })(); };
  const ideas = await findIdeas(steps, go, deps, groupId, say, startEarly);
  if (!ideas.ok) {
    await early;
    await go("ideas:none", async () => { ok(await deps.db.from("ads").update({ status: "archived" }).eq("group_id", groupId).eq("status", "generating")); return null; });
    return { ready: 0, stopped: null, plain: ideas.plain };
  }
  await steps.parallel<unknown>([
    async () => {
      const open = await go("round1:open", async (ctx) => (await ideaItems(deps, ctx, groupId)).length);
      if (!open.ok || open.value > 0) await runStudy(deps, steps, "round1", load, { groupId, round: 1, items: async () => ideaItems(deps, await load(), groupId) }, ideas.value.waitSeconds).then((r) => testLine(go, say, 1, r));
    },
    async () => early,
  ]);

  const opened = await go("pick", async (ctx) => {
    const chosen = await openAds(deps, ctx, groupId);
    if (chosen.adIds.length) await say(ctx, "pick", `${chosen.adIds.length === 1 ? "One idea" : `${chosen.adIds.length} ideas`} for ${groupOf(ctx, groupId).row.name} ${chosen.adIds.length === 1 ? "is being made into an ad" : "are being made into ads"}`, { count: chosen.adIds.length });
    return chosen;
  });
  if (!opened.ok) return { ready: 0, stopped: null, plain: opened.plain };
  const { adIds, keep, wanted, stopped } = opened.value;
  let filmsWanted = opened.value.films;

  // Films run beside the rest and join at the end: nobody waits for a video to see the pictures
  const films: Promise<unknown>[] = [];
  const [result] = await steps.parallel([async (): Promise<GroupResult> => {
    const make = async (id: string): Promise<{ id: string; pass: boolean }> => {
      const built = await crew.build(id).catch(async (): Promise<Built> => {
        // The job around the ad got lost or took too long. If the ad itself is finished it still counts
        const seen = await go(`lost:${id}`, () => asBuilt(deps, id));
        return seen.ok ? seen.value : { grade: "fail", plain: null, film: false };
      });
      if (built.grade === "fail") await go(`left-out:${id}`, async () => { ok(await deps.db.from("ads").update({ status: "failed", error: built.plain ?? "This ad could not be finished." }).eq("id", id).eq("status", "generating")); return null; });
      else if (built.film) { filmsWanted--; films.push(crew.film(id).catch((): FilmResult => ({ ok: false, notice: null })).then((r) => go(`film:${id}`, (ctx) => releaseFilm(deps, ctx, id, r)))); }
      return { id, pass: built.grade === "pass" };
    };
    const made = await steps.parallel(adIds.map((id) => () => make(id)));
    const finished = [...keep, ...made.map((m) => m.id)];
    let passed = made.filter((m) => m.pass).length;
    // A film that was asked for and fell through gets one more idea, even when there are enough pictures
    const short = Math.max(0, wanted - passed - keep.length), filmsShort = Math.max(0, filmsWanted);
    if (!stopped && short + filmsShort > 0 && made.length) {
      const extra = await go("replace", async (ctx) => {
        const ids = await openReplacements(deps, ctx, groupId, short, filmsShort);
        if (ids.length) await say(ctx, "replace", `${ids.length === 1 ? "One idea did" : `${ids.length} ideas did`} not work out, so the next best ${ids.length === 1 ? "is" : "are"} being made`, { count: ids.length });
        return ids;
      });
      const more = await steps.parallel((extra.ok ? extra.value : []).map((id) => () => make(id)));
      finished.push(...more.map((m) => m.id));
      passed += more.filter((m) => m.pass).length;
    }
    const alive = await go("alive", async () => (finished.length ? must(await deps.db.from("ads").select("id").in("id", finished).in("status", ["generating", "ready", "runner_up"])).map((a) => a.id).sort() : []));
    const ids = alive.ok ? alive.value : [];
    if (ids.length > 1) await runStudy(deps, steps, "round2", load, { groupId, round: 2, items: async () => adItems(deps, await load(), ids) }, ideas.value.waitSeconds).then((r) => testLine(go, say, 2, r));
    const final = await go("final", (ctx) => finaliseGroup(deps, ctx, groupId, ids));
    if (!final.ok) return { ready: 0, stopped, plain: final.plain };
    return { ready: final.value.ready + final.value.waiting, stopped, plain: null };
  }]);
  await Promise.all(films);
  // A film and the final ranking can finish at the same moment; by now both are done, so nothing is left waiting
  if (films.length) await go("films:settle", async () => { ok(await deps.db.from("ads").update({ status: "ready" }).eq("group_id", groupId).eq("status", "generating").not("judge_rank", "is", null)); return null; });
  return result as GroupResult;
}

async function asBuilt(deps: GenDeps, adId: string): Promise<Built> {
  const ad = must(await deps.db.from("ads").select("copy, traits, format, critic").eq("id", adId).single());
  if (!isFinished(ad)) return { grade: "fail", plain: STOPPED, film: false };
  return { grade: (ad.critic as { pass?: boolean } | null)?.pass === false ? "weak" : "pass", plain: null, film: ad.format === "video" };
}

type Go = <T>(id: string, fn: (ctx: GenContext) => Promise<T>) => Promise<Attempt<T>>;
type Say = (ctx: GenContext, step: string, label: string, detail?: Record<string, string | number>, status?: "running" | "done" | "info") => Promise<void>;

const testLine = (go: Go, say: Say, round: 1 | 2, r: Attempt<unknown>) => go(`round${round}:line`, async (ctx) => {
  await say(ctx, `test:${round}`, r.ok ? `${round === 1 ? "Ideas" : "Finished ads"} tested with the audience` : `The audience test did not finish, so ${round === 1 ? "ideas were" : "ads were"} ranked without it`, {}, r.ok ? "done" : "info");
  return null;
});

/** Writes ideas side by side, drops the ones that repeat something, and writes more until there are enough. */
async function findIdeas(steps: Steps, go: Go, deps: GenDeps, groupId: string, say: Say, firstIn: () => void): Promise<Attempt<{ waitSeconds: number }>> {
  const plan = await go("ideas:plan", async (ctx) => {
    await say(ctx, "ideas", `Writing ideas for ${groupOf(ctx, groupId).row.name}`);
    const calls = planCalls(ctx);
    return { calls, next: await nextCall(deps, groupId, calls.length), facts: ctx.brand.facts.length, waitSeconds: ctx.settings.judgeWaitSeconds };
  });
  if (!plan.ok) return plan;
  const { calls, next, facts, waitSeconds } = plan.value;
  const wrote = await steps.parallel(calls.map((c) => async () => {
    const done = await go(`ideas:write:${c.call}`, (ctx) => writeConcepts(deps, ctx, groupId, { ...c, calls: calls.length }));
    if (done.ok && done.value.saved) firstIn();
    return done;
  }));
  const broken = wrote.find((w) => !w.ok);
  if (broken && wrote.every((w) => !w.ok)) return broken as Extract<typeof broken, { ok: false }>;
  let left = await go("ideas:settle:0", (ctx) => settleConcepts(deps, ctx, groupId));
  for (let n = 0; n < 2 && left.ok && (left.value.missing > 0 || left.value.missingNew > 0); n++) {
    const { missing, missingNew } = left.value;
    const count = Math.max(missing, missingNew);
    const more = await go(`ideas:more:${n}`, (ctx) => writeConcepts(deps, ctx, groupId, { call: next + n, calls: 1, count, explores: missingNew }));
    if (!more.ok) break;
    left = await go(`ideas:settle:${n + 1}`, (ctx) => settleConcepts(deps, ctx, groupId));
  }
  if (left.ok && left.value.short > 0 && left.value.repeats > 0) { const back = await go("ideas:back", (ctx) => bringBack(deps, ctx, groupId)); if (back.ok) left = back; }
  if (!left.ok) return left;
  const { kept, repeats } = left.value;
  if (!kept) return { ok: false, kind: "invalid_output", plain: facts ? NO_IDEA_HELD : NOTHING_TO_SAY };
  await go("ideas:line", async (ctx) => { await say(ctx, "ideas", `${kept} ${kept === 1 ? "idea" : "ideas"} for ${groupOf(ctx, groupId).row.name}${repeats ? `, ${repeats} dropped for repeating another` : ""}`, { count: kept, repeats }, "done"); return null; });
  return { ok: true, value: { waitSeconds } };
}
