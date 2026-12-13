import { InngestTestEngine } from "@inngest/test";
import type { InngestFunction } from "inngest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { functions } from "@/inngest/functions/brand.ts";
import { readCompetitorSafely } from "@/server/brand/read-competitor.ts";
import type { CompetitorJob } from "@/server/brand/steps.ts";
import { must } from "@/server/db.ts";
import { admin, hasLocalDb, makePerson, type Person } from "../support/db.ts";
import { removeAll } from "./cleanup.ts";

vi.mock("@/server/integrations.ts", async () => ({ integrationsFor: (await import("./support.ts")).integrationsFor }));

interface Op { id: string; op: string; displayName?: string; name?: string; opts?: { payload?: { data?: unknown } } }
interface Outcome { type: string; data?: unknown; error?: unknown; step?: Op & { data?: unknown; error?: unknown }; steps?: Op[] }
type Once = { individualExecution(o: object): Promise<{ result: Outcome }> };

/** Plays the part of the Inngest server: every step is started once, and the function is replayed from the top after each answer. */
async function play(id: string, name: string, data: object): Promise<{ result: unknown; ran: string[]; replays: number; twice: string[] }> {
  const fn = functions.find((f) => f.id() === id) as InngestFunction.Any;
  const engine = new InngestTestEngine({ function: fn, events: [{ name, data }] as never }) as unknown as Once;
  const known: { id: string; idIsHashed: true; handler: () => unknown }[] = [];
  const started = new Map<string, string>(), ran: string[] = [], twice: string[] = [];
  const running = new Set<Promise<void>>();
  let replays = 0;
  const answer = (op: Op, value: unknown) => { known.push({ id: op.id, idIsHashed: true, handler: () => value }); ran.push(op.displayName ?? op.id); };
  const start = async (op: Op) => {
    if (op.op === "InvokeFunction") return answer(op, JSON.parse(JSON.stringify(await readCompetitorSafely(op.opts?.payload?.data as CompetitorJob))));
    if (op.op !== "StepPlanned") return answer(op, null);
    const { result } = await engine.individualExecution({ steps: [...known], targetStepId: op.id, disableImmediateExecution: true });
    if (result.type !== "step-ran" || result.step?.error) throw new Error(`${op.displayName}: ${result.type} ${JSON.stringify(result.step?.error ?? result.error)}`);
    answer(op, result.step?.data);
  };
  for (;;) {
    const seen = known.length;
    const { result } = await engine.individualExecution({ steps: [...known], disableImmediateExecution: true });
    replays++;
    if (result.type === "function-resolved") return { result: result.data, ran, replays, twice };
    if (result.type === "function-rejected") throw result.error;
    for (const op of result.steps ?? []) {
      if (started.has(op.id)) continue;
      const label = op.displayName ?? op.id;
      if ([...started.values()].includes(label)) twice.push(label);
      started.set(op.id, label);
      const p: Promise<void> = start(op).finally(() => running.delete(p));
      running.add(p);
    }
    if (known.length > seen) continue; // an answer came in during this replay
    if (running.size === 0) throw new Error(`stuck after ${ran.join(", ")}`);
    await Promise.race(running);
  }
}

describe.skipIf(!hasLocalDb)("the same jobs as Inngest runs them", () => {
  let me: Person;
  let brandId: string;
  beforeAll(async () => {
    // The scan asks for the market by event. Sent for real, the app running on this machine would map the same brand at the same time
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => (/:\d+\/e\//.test(input instanceof Request ? input.url : String(input)) ? Promise.resolve(Response.json({ ids: ["kept-here"], status: 200 })) : real(input, init)));
    me = await makePerson("brand-jobs");
    brandId = must(await admin.from("brands").insert({ workspace_id: me.workspaceId, url: "https://kestrel-bottles.com" }).select("id").single()).id;
  });
  afterAll(() => removeAll(me?.workspaceId));

  it("finishes a scan over many replays, each step once and the card before the slow pages", async () => {
    const r = await play("brand-scan", "brand/scan.requested", { workspaceId: me.workspaceId, brandId, url: "https://kestrel-bottles.com", refresh: false });
    expect(r.result).toMatchObject({ status: "ready" });
    expect(r.twice).toEqual([]);
    expect(r.ran).toContain("start-market");
    expect(r.ran.indexOf("card")).toBeLessThan(r.ran.indexOf("finish"));
    expect(must(await admin.from("brands").select("status").eq("id", brandId).single()).status).toBe("ready");
  });

  it("finishes the market with one invoked job per competitor", async () => {
    const r = await play("brand-market", "brand/market.requested", { workspaceId: me.workspaceId, brandId });
    expect(r.result).toMatchObject({ reason: null });
    expect(r.twice).toEqual([]);
    const rivals = must(await admin.from("competitors").select("id, status").eq("brand_id", brandId));
    expect(rivals.length).toBeGreaterThan(0);
    expect(rivals.every((c) => r.ran.includes(`read-${c.id}`))).toBe(true);
    expect(must(await admin.from("personas").select("id").eq("brand_id", brandId)).length).toBeGreaterThanOrEqual(3);
  });
});
