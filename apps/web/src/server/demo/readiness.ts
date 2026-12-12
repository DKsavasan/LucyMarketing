import "server-only";
import { z } from "zod";
import type { LineagePayload } from "@marketone/core";
import { IntegrationError, type Vendor } from "@marketone/integrations";
import { serverEnv } from "@/env.ts";
import { ok, serviceDb } from "@/server/db.ts";
import { integrationsFor, missingKeys } from "@/server/integrations.ts";
import { stableId } from "@/server/plan/save.ts";
import { reportError } from "@/server/report.ts";
import { doubled } from "./doubles.ts";

export type CheckState = "ready" | "attention" | "broken" | "unknown";
/** `fix` says what to do about it and is null when nothing needs doing. Safe to show: no keys, addresses or raw errors. */
export interface ReadinessCheck { key: "keys" | "writing" | "media" | "reading" | "design" | "memory" | "judge" | "figures"; label: string; state: CheckState; detail: string; fix: string | null }
export interface Readiness { checkedAt: string; ready: boolean; checks: ReadinessCheck[] }
type Outcome = Omit<ReadinessCheck, "key" | "label">;

const TIMEOUT_MS = 8_000;
/** A website scan, a few competitors and buyer research use roughly this many pages. */
const CREDITS_FOR_ONE_SCAN = 100;
const ready = (detail: string): Outcome => ({ state: "ready", detail, fix: null });
const broken = (detail: string, fix: string): Outcome => ({ state: "broken", detail, fix });

const STAND_IN = ready("A stand-in answers here, so nothing is charged and answers are made up.");

/** Whoever runs the app sees which setting is missing. Everyone else only that something is. */
async function keys(showNames: boolean): Promise<Outcome> {
  const missing = missingKeys();
  if (missing.length === 0) return ready("Every service has its key.");
  return broken(showNames ? `Not set: ${missing.join(", ")}.` : `${missing.length} ${missing.length === 1 ? "service has" : "services have"} no key yet.`, showNames ? "Add the missing settings and restart the app." : "Ask the person who runs the app to add them.");
}

const ago = (iso: string) => {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  return minutes < 1 ? "just now" : minutes < 60 ? `${minutes} min ago` : minutes < 48 * 60 ? `${Math.round(minutes / 60)} h ago` : `${Math.round(minutes / 1440)} days ago`;
};
/** These services do not tell a normal key its balance, so the last real answer is the best there is to know. */
async function lastAnswer(vendor: Vendor, name: string): Promise<Outcome> {
  if (doubled(vendor)) return STAND_IN;
  const last = ok(await serviceDb().from("usage_costs").select("ok, error, created_at").eq("vendor", vendor).eq("cached", false).order("created_at", { ascending: false }).limit(1))?.[0];
  if (!last) return { state: "unknown", detail: "Not used yet, so its balance is not known.", fix: `Check the balance on your ${name} account before you present.` };
  if (last.ok) return ready(`Last answer ${ago(last.created_at)}. The balance itself is only shown on the ${name} website.`);
  if (/balance|credit|locked|insufficient|quota|billing/i.test(last.error ?? "")) return broken(`Out of credit when last used, ${ago(last.created_at)}.`, `Top up your ${name} account.`);
  return { state: "attention", detail: `The last request failed, ${ago(last.created_at)}.`, fix: "Make one ad to see if it works now." };
}

const Credits = z.object({ data: z.object({ remainingCredits: z.number().optional(), remaining_credits: z.number().optional() }) });
/** Reading the number of credits left is free. */
async function reading(): Promise<Outcome> {
  if (doubled("firecrawl")) return STAND_IN;
  const key = serverEnv().FIRECRAWL_API_KEY;
  if (!key) return broken("No key is set, so websites cannot be read.", "Add the key, then check again.");
  const res = await fetch("https://api.firecrawl.dev/v2/team/credit-usage", { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  if (res.status === 401 || res.status === 403) return broken("The key was not accepted.", "Check the key on your Firecrawl account.");
  const { data } = res.ok ? (Credits.safeParse(await res.json().catch(() => null)).data ?? { data: {} }) : { data: {} };
  const left = data.remainingCredits ?? data.remaining_credits;
  if (left === undefined) return { state: "unknown", detail: "Firecrawl did not say how many credits are left.", fix: "Look it up on your Firecrawl account." };
  const text = `${Math.floor(left).toLocaleString("en-US")} page credits left.`;
  return left >= CREDITS_FOR_ONE_SCAN ? ready(text) : { state: left <= 0 ? "broken" : "attention", detail: text, fix: "Top up your Firecrawl account before you scan another website." };
}

async function design(workspaceId: string): Promise<Outcome> {
  const tools = await (await integrationsFor(workspaceId)).pano.tools();
  if (doubled("pano")) return STAND_IN;
  return tools.length ? ready(`Connected, ${tools.length} tools available.`) : broken("Connected, but it offers no tools.", "Check your PANO plan.");
}

/** Writes the recipe of a made-up ad, reads it back and clears it again, in a space of its own that no screen looks at. */
async function memory(workspaceId: string): Promise<Outcome> {
  const { memory: client } = await integrationsFor(workspaceId), space = stableId("readiness", workspaceId);
  const health = await client.health();
  if (!health.ok) return broken("The learning memory is not running.", "Start the memory service, then check again.");
  const id = (what: string) => stableId("readiness", workspaceId, what), adId = id(`ad-${Date.now()}`);
  const payload: LineagePayload = {
    adId, campaignId: id("campaign"), groupId: id("group"), brandId: id("brand"), version: 1, campaign: { name: "Readiness check", goal: "sales" }, group: { name: "Everyone", description: "Readiness check" },
    concept: { id: id("concept"), angle: "check", hook: "Readiness check", offer: "", visualIdea: "", explores: false },
    traits: { hookType: "question", format: "image", style: "graphic", angle: "check", framework: "check", hasPerson: false, hasPrice: false, hasProof: false, realProductPhoto: false, concreteOffer: false, wordCount: 2 },
    framework: { key: "check", name: "Check", version: 1 }, facts: [{ id: id("fact"), text: "Readiness check", sourceUrl: null }], phrases: [], references: [], prompts: [], assets: [], basedOnAdId: null,
  };
  await client.setMode(space, "demo");
  await client.send({ idempotencyKey: `readiness:${adId}`, workspaceId: space, source: "simulated", kind: "lineage", payload, occurredAt: new Date().toISOString() });
  const read = await client.lineage(space, adId);
  await client.resetDemo(space).catch((e) => reportError(e, "readiness", { workspaceId }));
  if (!read || read.nodes.length < 2) return broken("It saved a recipe but could not read it back.", "Restart the memory service, then check again.");
  return ready(`Saved a recipe and read it back, ${read.nodes.length} linked parts.`);
}

/** Only asks whether the server is up: starting a test group would cost money. */
async function judge(): Promise<Outcome> {
  if (doubled("brox")) return STAND_IN;
  const env = serverEnv();
  if (!env.BROX_MCP_TOKEN) return broken("No key is set for audience tests.", "Add the key, then check again.");
  const health = await fetch(new URL("/health", env.BROX_MCP_URL), { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  const body = z.object({ ok: z.boolean(), database: z.unknown(), source: z.string().optional() }).safeParse(await health.json().catch(() => null));
  if (body.success) return body.data.ok ? ready("Running with invented test buyers.") : broken("Running, but it cannot reach its data.", "Restart the audience test server.");
  return health.status < 500 ? ready("It answers.") : broken("It answers with an error.", "Restart the audience test server.");
}

/** The simulator cannot work without the reference figures. */
async function figures(): Promise<Outcome> {
  const db = serviceDb(), count = async (table: "benchmarks" | "fx_rates") => { const r = await db.from(table).select("*", { count: "exact", head: true }); ok(r); return r.count ?? 0; };
  const [benchmarks, rates] = await Promise.all([count("benchmarks"), count("fx_rates")]);
  return benchmarks && rates ? ready(`${benchmarks} benchmarks and ${rates} currencies loaded.`) : broken("The reference figures are not loaded, so sample results cannot be made.", "Load the seed files into the database.");
}

const failed = (e: unknown): Outcome => {
  if (e instanceof IntegrationError) return broken(e.plain, e.kind === "not_configured" || e.kind === "auth" ? "Check its key, then check again." : "Check that it is running, then check again.");
  return broken("It does not answer.", "Check that it is running, then check again.");
};

/** Everything a demo depends on, asked at the same time. Never makes a paid call. */
export async function checkReadiness(workspaceId: string, o: { showNames: boolean }): Promise<Readiness> {
  const jobs: [ReadinessCheck["key"], string, () => Promise<Outcome>][] = [
    ["keys", "Service keys", () => keys(o.showNames)], ["writing", "Writing", () => lastAnswer("llm", "AI model")], ["media", "Pictures and video", () => lastAnswer("fal", "fal")], ["reading", "Website reading", reading],
    ["design", "Design references", () => design(workspaceId)], ["memory", "Learning memory", () => memory(workspaceId)], ["judge", "Audience tests", judge], ["figures", "Reference figures", figures],
  ];
  const checks = await Promise.all(jobs.map(async ([key, label, run]): Promise<ReadinessCheck> => ({ key, label, ...(await run().catch((e) => { reportError(e, `readiness ${key}`, { workspaceId }); return failed(e); })) })));
  return { checkedAt: new Date().toISOString(), ready: checks.every((c) => c.state !== "broken"), checks };
}
