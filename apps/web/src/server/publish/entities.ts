import "server-only";
import { formatMoney, type EntityLevel, type Platform } from "@marketone/core";
import type { Connection, StepResult } from "@marketone/connectors";
import type { Row } from "@marketone/core/db";
import { send } from "@/inngest/client.ts";
import { routes } from "@/lib/routes.ts";
import { audit } from "@/server/audit.ts";
import { workspaceNow } from "@/server/clock.ts";
import { connectionsFor, connectorFor, rulesFor } from "@/server/connectors.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { UserError } from "@/server/errors.ts";
import { notify } from "@/server/notify.ts";
import { convert } from "@/server/plan/fx.ts";
import { reportError } from "@/server/report.ts";
import { roundMoney } from "./budgets.ts";
import { floorOf } from "./floor.ts";
import { platformRows, ratesNow } from "./launch.ts";
import { rejectionsOf } from "./rejection.ts";
import { plainFailure } from "./words.ts";

export { publishAddedAd } from "./added.ts";

export type Actor = "user" | "autopilot" | "system";
/** Same shapes the results area stores on an action, so a change can be put back by running these in order. */
export type UndoStep =
  | { do: "budget"; campaignId: string; platform: Platform; groupId: string; dailyBudget: number }
  | { do: "pause"; adId: string; platforms: Platform[]; paused: boolean }
  | { do: "campaign"; campaignId: string; paused: boolean };
export interface Changed { changed: Platform[]; undo: UndoStep[]; /** Platforms that refused while others went through. */ failed?: { platform: Platform; message: string }[] }

type Entity = Row<"platform_entities">;
const CLOSED = ["created", "rejected", "ended", "error"];
const nameOf = async (platform: Platform) => (await platformRows()).find((p) => p.key === platform)?.name ?? platform;
const ref = (e: Entity) => ({ level: e.level as EntityLevel, externalId: e.external_id, parentExternalId: e.parent_external_id });

/** Sends one change for each object, platform by platform, and says in plain words which platform refused. */
async function each(workspaceId: string, entities: Entity[], call: (c: Awaited<ReturnType<typeof connectorFor>>, connection: Connection, e: Entity) => Promise<StepResult>, save: (e: Entity, r: StepResult) => Promise<void>): Promise<{ changed: Platform[]; failed: { platform: Platform; message: string }[] }> {
  const connections = await connectionsFor(workspaceId), changed = new Set<Platform>(), failed: { platform: Platform; message: string }[] = [];
  await Promise.all([...new Set(entities.map((e) => e.platform as Platform))].map(async (platform) => {
    const name = await nameOf(platform);
    try {
      const connector = await connectorFor(workspaceId, platform);
      await Promise.all(entities.filter((e) => e.platform === platform).map(async (e) => {
        const connection = connections.find((c) => c.id === e.connection_id);
        if (!connection) throw new UserError(`${name} is no longer connected. Reconnect it first.`);
        const r = await call(connector, connection, e);
        if (!r.ok) throw new UserError(r.error?.plain ?? `${name} did not accept the change.`);
        await save(e, r);
        changed.add(platform);
      }));
    } catch (e) { failed.push({ platform, message: plainFailure(e, name) }); }
  }));
  return { changed: [...changed], failed };
}

/** Switches one ad on or off, everywhere or on the platforms given. Ads a platform rejected stay as they are. */
export async function setAdPaused(i: { workspaceId: string; adId: string; platforms: Platform[] | null; paused: boolean; actor: Actor; actorId?: string | null }): Promise<Changed> {
  const db = serviceDb();
  let q = db.from("platform_entities").select("*").eq("workspace_id", i.workspaceId).eq("ad_id", i.adId).eq("level", "ad");
  if (i.platforms) q = q.in("platform", i.platforms);
  const targets = must(await q).filter((e) => !CLOSED.includes(e.plain_status) && (e.plain_status === "paused") !== i.paused);
  if (!targets.length) return { changed: [], undo: [] };
  const { changed, failed } = await each(i.workspaceId, targets, (c, connection, e) => (i.paused ? c.pause(connection, ref(e)) : c.resume(connection, ref(e))),
    async (e) => { ok(await db.from("platform_entities").update({ plain_status: i.paused ? "paused" : "live" }).eq("id", e.id)); });
  if (changed.length) await audit({ workspaceId: i.workspaceId, actor: i.actor, actorId: i.actorId, action: i.paused ? "ad.paused" : "ad.resumed", targetType: "ad", targetId: i.adId, detail: { platforms: changed } });
  if (failed[0] && !changed.length) throw new UserError(failed[0].message);
  return { changed, undo: changed.length ? [{ do: "pause", adId: i.adId, platforms: changed, paused: !i.paused }] : [], failed };
}

/**
 * Sets the daily budget, in the campaign's currency, of one audience on one platform. Without a group the amount is for the whole platform and
 * is shared in the same proportions as now. Refuses anything below the platform's minimum, before anything is sent.
 */
export async function setDailyBudget(i: { workspaceId: string; campaignId: string; platform: Platform; groupId: string | null; dailyBudget: number; actor: Actor; actorId?: string | null }): Promise<Changed> {
  const db = serviceDb();
  if (!Number.isFinite(i.dailyBudget) || i.dailyBudget <= 0) throw new UserError("Enter a daily budget above zero.");
  const campaign = ok(await db.from("campaigns").select("currency, status").eq("id", i.campaignId).eq("workspace_id", i.workspaceId).maybeSingle());
  if (!campaign) throw new UserError("That campaign could not be found. It may have been removed.");
  if (campaign.status === "ended") throw new UserError("This campaign has finished, so its budget can no longer change.");
  let q = db.from("budget_allocations").select("group_id, daily_budget, audience_groups!inner (name, status)").eq("campaign_id", i.campaignId).eq("workspace_id", i.workspaceId).eq("platform", i.platform);
  q = i.groupId ? q.eq("group_id", i.groupId) : q.eq("audience_groups.status", "active").gt("daily_budget", 0);
  const [rows, name, rules, rates, connections] = await Promise.all([q.then(must), nameOf(i.platform), rulesFor(i.platform), ratesNow(), connectionsFor(i.workspaceId)]);
  if (!rows.length) throw new UserError(`This campaign has no budget on ${name}.`);
  const account = connections.find((c) => c.platform === i.platform)?.currency ?? campaign.currency, { currency } = campaign;
  const now = rows.reduce((s, r) => s + Number(r.daily_budget), 0);
  const wanted = shares(rows.map((r) => Number(r.daily_budget)), now, i.dailyBudget, currency).map((daily, n) => ({ groupId: rows[n]!.group_id, name: rows[n]!.audience_groups.name, from: Number(rows[n]!.daily_budget), daily }));

  const floor = floorOf(rules, account, currency, rates, new Date().toISOString().slice(0, 10));
  const entities = must(await db.from("platform_entities").select("*").eq("workspace_id", i.workspaceId).eq("campaign_id", i.campaignId).eq("platform", i.platform).eq("level", "group").not("plain_status", "in", "(ended,error)").order("created_at"));
  for (const w of wanted) {
    const least = (floor ?? 0) * Math.max(1, entities.filter((e) => e.group_id === w.groupId).length);
    if (w.daily < least - 1e-9 && w.daily < w.from - 1e-9) throw new UserError(`${name} needs at least ${formatMoney(least, currency)} a day for ${rows.length === 1 ? "each audience" : `"${w.name}"`}.`);
  }
  const todo = wanted.filter((w) => Math.abs(w.daily - w.from) > 1e-9 || entities.some((e) => e.group_id === w.groupId && e.daily_budget === null));
  if (!todo.length) return { changed: [], undo: [] };
  const amount = (e: Entity): number => {
    const w = todo.find((x) => x.groupId === e.group_id)!, parts = entities.filter((x) => x.group_id === e.group_id).length;
    const own = convert(w.daily / parts, currency, account, rates);
    if (own === null) throw new UserError(`There is no exchange rate from ${currency} to ${account}, so the budget was left as it is.`);
    return roundMoney(own, account);
  };
  const parts = entities.filter((e) => todo.some((w) => w.groupId === e.group_id));
  const before = entities.reduce((s, e) => s + Number(e.daily_budget ?? 0), 0), after = entities.reduce((s, e) => s + (parts.includes(e) ? amount(e) : Number(e.daily_budget ?? 0)), 0);
  const top = await cappedCampaign(i.campaignId, i.platform);
  const cap = async () => {
    if (!top) return;
    const { failed } = await each(i.workspaceId, [top], (c, connection, e) => c.update(connection, ref(e), { dailyBudget: roundMoney(after, account) }), async () => undefined);
    if (failed[0]) throw new UserError(failed[0].message);
  };
  // The limit on top moves first on the way up and last on the way down, so it is never the tighter one
  if (after > before) await cap();
  const { failed } = await each(i.workspaceId, parts, (c, connection, e) => c.update(connection, ref(e), { dailyBudget: amount(e) }),
    async (e) => { ok(await db.from("platform_entities").update({ daily_budget: amount(e) }).eq("id", e.id)); });
  if (failed[0]) throw new UserError(failed[0].message);
  if (after < before) await cap();
  for (const w of todo) ok(await db.from("budget_allocations").update({ daily_budget: w.daily, updated_at: new Date().toISOString() }).eq("campaign_id", i.campaignId).eq("group_id", w.groupId).eq("platform", i.platform));
  await audit({ workspaceId: i.workspaceId, actor: i.actor, actorId: i.actorId, action: "budget.changed", targetType: "campaign", targetId: i.campaignId, detail: { platform: i.platform, currency, groups: todo.map((w) => ({ groupId: w.groupId, from: w.from, to: w.daily })) } });
  return { changed: [i.platform], undo: todo.map((w) => ({ do: "budget", campaignId: i.campaignId, platform: i.platform, groupId: w.groupId, dailyBudget: w.from })) };
}

/** The campaign object, when the platform keeps a daily budget on it that limits the audiences below. The request it was made with says so. */
async function cappedCampaign(campaignId: string, platform: Platform): Promise<Entity | null> {
  const db = serviceDb();
  const [step] = must(await db.from("publish_steps").select("request, entity_id").eq("campaign_id", campaignId).eq("platform", platform).eq("level", "campaign").neq("kind", "activate").eq("status", "done").order("finished_at", { ascending: false }).limit(1));
  if (!step?.entity_id || !/"[a-z_]*daily_budget[a-z_]*":\s*"?[1-9]/.test(JSON.stringify(step.request))) return null;
  return ok(await db.from("platform_entities").select("*").eq("id", step.entity_id).not("plain_status", "in", "(ended,error)").maybeSingle());
}

/** Splits a total in the proportions of the parts, with the rounding difference on the largest. */
export function shares(parts: number[], sum: number, total: number, currency: string): number[] {
  const out = parts.map((p) => roundMoney(sum > 0 ? (total * p) / sum : total / parts.length, currency));
  const top = out.indexOf(Math.max(...out));
  out[top] = roundMoney(out[top]! + total - out.reduce((a, b) => a + b, 0), currency);
  return out;
}

/** Stops or restarts the whole campaign on every platform. Ads that were paused one by one stay paused after a restart. */
export async function setCampaignPaused(i: { workspaceId: string; campaignId: string; paused: boolean; actor: Actor; actorId?: string | null }): Promise<Changed> {
  const db = serviceDb(), from = i.paused ? "live" : "paused", to = i.paused ? "paused" : "live";
  const campaign = ok(await db.from("campaigns").select("status, name").eq("id", i.campaignId).eq("workspace_id", i.workspaceId).maybeSingle());
  if (!campaign) throw new UserError("That campaign could not be found. It may have been removed.");
  if (campaign.status === to) return { changed: [], undo: [] };
  if (campaign.status !== from) throw new UserError(i.paused ? "Only a live campaign can be paused." : "Only a paused campaign can be started again.");
  const { changed, failed } = await switchCampaign(i, i.paused);
  if (failed[0] && (i.paused || !changed.length)) {
    // Half paused is worse than not knowing: what could be stopped stays stopped, and the person hears which platform still runs
    if (changed.length) await audit({ workspaceId: i.workspaceId, actor: i.actor, actorId: i.actorId, action: "campaign.partly_paused", targetType: "campaign", targetId: i.campaignId, detail: { platforms: changed } });
    throw new UserError(`${failed[0].message}${changed.length ? " The other platforms were paused." : ""}`);
  }
  ok(await db.from("campaigns").update({ status: to }).eq("id", i.campaignId).eq("status", from));
  await audit({ workspaceId: i.workspaceId, actor: i.actor, actorId: i.actorId, action: i.paused ? "campaign.paused" : "campaign.resumed", targetType: "campaign", targetId: i.campaignId, detail: { platforms: changed } });
  return { changed, undo: [{ do: "campaign", campaignId: i.campaignId, paused: !i.paused }], failed };
}

/** Switches the campaign itself on or off, on every platform or on one. */
export async function switchCampaign(i: { workspaceId: string; campaignId: string; platform?: Platform }, off: boolean) {
  const db = serviceDb();
  const top = must(await db.from("platform_entities").select("*").eq("workspace_id", i.workspaceId).eq("campaign_id", i.campaignId).eq("level", "campaign")).filter((e) => (!i.platform || e.platform === i.platform) && !["created", "ended", "error"].includes(e.plain_status) && (e.plain_status === "paused") !== off);
  return each(i.workspaceId, top, (c, connection, e) => (off ? c.pause(connection, ref(e)) : c.resume(connection, ref(e))), async (e) => {
    ok(await db.from("platform_entities").update({ plain_status: off ? "paused" : "live" }).eq("id", e.id));
    ok(await db.from("campaign_platforms").update({ status: off ? "paused" : "live", updated_at: new Date().toISOString() }).eq("campaign_id", i.campaignId).eq("platform", e.platform).in("status", off ? ["live", "in_review"] : ["paused"]));
  });
}

/** Ends a campaign before its last day, or one that was sent and never got to run. Everything is switched off first, and the closing work starts once. */
export async function endCampaign(i: { workspaceId: string; campaignId: string; actor: Actor; actorId?: string | null }): Promise<{ ended: boolean }> {
  const db = serviceDb();
  const campaign = ok(await db.from("campaigns").select("status, name").eq("id", i.campaignId).eq("workspace_id", i.workspaceId).maybeSingle());
  if (!campaign) throw new UserError("That campaign could not be found. It may have been removed.");
  if (campaign.status === "ended") return { ended: false };
  if (campaign.status === "publishing" || campaign.status === "failed") return stopLaunch(i);
  if (campaign.status !== "live" && campaign.status !== "paused") throw new UserError("Only a campaign that has been live can be ended.");
  const { failed } = await switchCampaign(i, true);
  if (failed[0]) throw new UserError(`${failed[0].message} The campaign was not ended.`);
  const won = must(await db.from("campaigns").update({ status: "ended", ended_at: (await workspaceNow(i.workspaceId)).toISOString() }).eq("id", i.campaignId).in("status", ["live", "paused"]).select("id"));
  if (!won.length) return { ended: false };
  // The results area sends the same id when the last day passes, so the closing work runs once
  try { await send("campaign/ended", { workspaceId: i.workspaceId, campaignId: i.campaignId }, { id: `campaign-ended-${i.campaignId}` }); }
  catch (e) {
    // Without this event nobody learns from the campaign. Everything is switched off already, so it waits as paused
    ok(await db.from("campaigns").update({ status: "paused", ended_at: null }).eq("id", i.campaignId));
    reportError(e, "publish end campaign", { campaignId: i.campaignId });
    throw new UserError("All ads are paused, but the campaign could not be closed. Try again in a moment.");
  }
  ok(await db.from("campaign_platforms").update({ status: "ended", updated_at: new Date().toISOString() }).eq("campaign_id", i.campaignId).in("status", ["live", "in_review", "paused"]));
  await audit({ workspaceId: i.workspaceId, actor: i.actor, actorId: i.actorId, action: "campaign.ended", targetType: "campaign", targetId: i.campaignId, detail: {} });
  await notify({ workspaceId: i.workspaceId, kind: "campaign_ended", title: `${campaign.name} has finished`, body: "The final numbers can still change for a few days.", href: routes.campaignResults(i.campaignId), dedupeKey: `ended:${i.campaignId}` });
  return { ended: true };
}

/** No ad of this campaign ever ran, so there is nothing to learn from and no number to wait for: it is switched off and closed. */
async function stopLaunch(i: { workspaceId: string; campaignId: string; actor: Actor; actorId?: string | null }): Promise<{ ended: boolean }> {
  const db = serviceDb();
  const runs = must(await db.from("publish_runs").select("status, rejection").eq("campaign_id", i.campaignId).eq("workspace_id", i.workspaceId).not("status", "in", "(preflight,needs_answer)"));
  if (!runs.length) throw new UserError("This campaign has not been published, so there is nothing to stop.");
  if (runs.some((r) => r.status === "publishing" || rejectionsOf(r).some((x) => x.status === "replacing"))) throw new UserError("This campaign is being sent right now. Wait a moment, then stop it.");
  const { failed } = await switchCampaign(i, true);
  if (failed[0]) throw new UserError(`${failed[0].message} The campaign was not stopped.`);
  const won = must(await db.from("campaigns").update({ status: "ended", ended_at: (await workspaceNow(i.workspaceId)).toISOString(), error: null }).eq("id", i.campaignId).in("status", ["publishing", "failed"]).select("id"));
  if (!won.length) return { ended: false };
  ok(await db.from("campaign_platforms").update({ status: "ended", error: null, updated_at: new Date().toISOString() }).eq("campaign_id", i.campaignId).neq("status", "excluded"));
  await audit({ workspaceId: i.workspaceId, actor: i.actor, actorId: i.actorId, action: "campaign.stopped", targetType: "campaign", targetId: i.campaignId, detail: {} });
  return { ended: true };
}
