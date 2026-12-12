"use server";
import { z } from "zod";
import { Platform } from "@marketone/core";
import { send } from "@/inngest/client.ts";
import { action, UserError } from "@/server/action.ts";
import { modeFor } from "@/server/connectors.ts";
import { must } from "@/server/db.ts";
import { notify } from "@/server/notify.ts";
import { reportError } from "@/server/report.ts";
import { routes } from "@/lib/routes.ts";
import { platformRows } from "./budgets.ts";
import { chooseOnAccount, connectDemoAccount, disconnectAccount, ownConnection, saveProgress, setupGuide } from "./connections.ts";

const platform = Platform;
const connectionId = z.uuid("That connection is no longer there. Refresh the page.");
const key = z.string().trim().regex(/^[\w-]{1,80}$/, "Refresh the page and try again.");
/** Ids are copied from the platforms by hand, so spaces around them are fine and anything else odd is not. */
const platformId = z.string().trim().regex(/^[\w.:-]{2,120}$/, "That does not look like an ID. Copy it again from the platform.").optional();

export const saveSetupAnswers = action({ name: "connection.setup_answers", input: z.object({ platform, answers: z.record(key, z.string().trim().max(120)).refine((a) => Object.keys(a).length <= 20, "Too many answers.") }) }, async (i, { workspace, brand }) => {
  const guide = await setupGuide(workspace.id, brand, i.platform);
  const known = new Map((guide?.questions ?? []).map((q) => [q.key, new Set(q.options.map((o) => o.value))]));
  const answers = Object.fromEntries(Object.entries(i.answers).filter(([k, v]) => known.get(k)?.has(v)));
  await saveProgress(workspace.id, i.platform, { answers, skipped: false });
  return { guide: await setupGuide(workspace.id, brand, i.platform) };
});

export const markSetupStep = action({ name: "connection.setup_step", input: z.object({ platform, step: key, done: z.boolean() }) }, async (i, { workspace, brand }) => {
  await saveProgress(workspace.id, i.platform, { done: i.done ? { add: [i.step] } : { remove: [i.step] } });
  return { guide: await setupGuide(workspace.id, brand, i.platform) };
});

/** The person does not want this platform for now. It stays in the list and can be picked up later. */
export const skipPlatform = action({ name: "connection.skip", input: z.object({ platform, skipped: z.boolean() }) }, async (i, { workspace }) => {
  await saveProgress(workspace.id, i.platform, { skipped: i.skipped });
  return {};
});

/** Signs in to a sample account. Also used to reconnect: the same account comes back with a new token and everything chosen before. */
export const connectDemo = action({ name: "connection.connect", input: z.object({ platform }), minRole: "admin", limit: { max: 40, seconds: 600 } }, async (i, { db, workspace, brand, user }) => {
  const row = await connectDemoAccount(workspace, brand, i.platform, user.id);
  const name = (await platformRows()).find((p) => p.key === i.platform)?.name ?? i.platform;
  await notify({ workspaceId: workspace.id, kind: "connected", title: `${name} is connected`, body: `Sample account: ${row.account_name}.`, href: routes.connections, dedupeKey: `connected:${row.id}:${row.connected_at.slice(0, 10)}` });
  // An established sample account comes with past campaigns, so Results is not empty on the first visit. Made once per workspace
  const { history_seeded } = must(await db.from("demo_settings").select("history_seeded").eq("workspace_id", workspace.id).maybeSingle());
  if (brand && !history_seeded && modeFor(workspace, i.platform) === "demo") await send("demo/history.requested", { workspaceId: workspace.id, brandId: brand.id }, { id: `demo-history:${workspace.id}` }).catch((e) => reportError(e, "demo history"));
  return { connectionId: row.id };
});

export const reconnect = action({ name: "connection.reconnect", input: z.object({ connectionId }), minRole: "admin", limit: { max: 40, seconds: 600 } }, async (i, { workspace, brand, user }) => {
  const had = await ownConnection(workspace.id, i.connectionId);
  if (had.status === "disconnected") throw new UserError("That account was disconnected. Connect it again from its card.");
  const row = await connectDemoAccount(workspace, brand, Platform.parse(had.platform), user.id);
  return { connectionId: row.id };
});

/** Stops publishing to and reading from this account. Results so far stay. */
export const disconnect = action({ name: "connection.disconnect", input: z.object({ connectionId }), minRole: "admin" }, async (i, { workspace }) => {
  await disconnectAccount(await ownConnection(workspace.id, i.connectionId));
  return {};
});

/** Which page, profile, pixel or payment method to use. Pass only what changes. */
export const updateConnection = action({
  name: "connection.update", minRole: "admin",
  input: z.object({ connectionId, profileId: platformId, profileName: z.string().trim().min(1).max(120).optional(), pixelId: platformId, pageId: platformId, instagramId: platformId, fundingSourceId: platformId }),
}, async ({ connectionId: id, ...change }, { workspace }) => {
  const row = await ownConnection(workspace.id, id);
  if (row.status === "disconnected") throw new UserError("Connect this account again first.");
  await chooseOnAccount(row, change);
  return {};
});
