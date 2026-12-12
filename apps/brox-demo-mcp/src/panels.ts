import { TwinProfilesLlm, twinFromLlm, type BroxAudience } from "@marketone/core";
import type { CallContext, LlmClient } from "@marketone/integrations";
import { BACKGROUND, BACKGROUND_KEYS, PANEL_MAX, PANEL_MIN } from "./bank.ts";
import type { Limit } from "./limit.ts";
import { audienceSheet, mixSheet, planLine, planTwins, withPlan } from "./plan.ts";
import type { Log, ReadyTwin, Store, Twin } from "./types.ts";

const BATCH = 5;
const ROUNDS = 3;

export interface Panels {
  /** The people for this audience. Made on first use, topped up when more are asked for, never replaced. */
  ensure(audience: BroxAudience, size: number): Promise<Twin[]>;
  /** A promise per person, so whoever is written first can start answering first. Writing someone new is charged to `ctx`. */
  ready(twins: Twin[], audience: BroxAudience, ctx: CallContext): Promise<Map<string, Promise<ReadyTwin>>>;
}

const isReady = (t: Twin): t is ReadyTwin => t.profile !== null;
const fingerprint = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export function createPanels(o: { store: Store; llm: LlmClient; limit: Limit; log: Log }): Panels {
  const writing = new Map<string, Promise<ReadyTwin>>();

  async function writeBatch(batch: Twin[], others: Twin[], audience: BroxAudience, kind: string, ctx: CallContext, settle: Map<string, { resolve(t: ReadyTwin): void; reject(e: unknown): void }>): Promise<void> {
    let missing = batch;
    let problem: unknown = new Error("The model left this person out");
    for (let round = 1; round <= ROUNDS && missing.length; round++) {
      try {
        const around = [...others, ...batch.filter((t) => !missing.includes(t))];
        const { object } = await o.limit(() => o.llm.object({
          task: "twin_profile", promptKey: "twin_profile", schema: TwinProfilesLlm, schemaName: "TwinProfilesLlm", ctx,
          vars: {
            count: String(missing.length), audience: audienceSheet(audience), sector: kind, mix: mixSheet(missing.map((t) => t.plan)),
            questions: BACKGROUND.map((b) => `${b.key}: ${b.question}`).join("\n"), alreadyMade: around.map((t) => `- ${planLine(t.plan)}`).join("\n") || "None.",
          },
        }));
        const lives = new Set<string>();
        const left: Twin[] = [];
        for (const [at, twin] of missing.entries()) {
          const made = object.twins[at];
          // Two people with the same life are one person counted twice, so the copy is written again.
          if (!made?.life.trim() || lives.has(fingerprint(made.life))) { left.push(twin); continue; }
          lives.add(fingerprint(made.life));
          const profile = withPlan(twinFromLlm(made, { ageMin: twin.plan.age, ageMax: twin.plan.age, questions: BACKGROUND_KEYS }), twin.plan);
          const saved = await o.store.saveProfile(twin.ref, profile);
          settle.get(twin.ref)!.resolve({ ...saved, profile: saved.profile ?? profile });
        }
        missing = left;
      } catch (e) {
        problem = e;
        o.log("twin_profile_failed", { round, people: missing.length, reason: e instanceof Error ? e.message : String(e) });
        if (!(e as { retryable?: boolean }).retryable) break;
      }
    }
    for (const t of missing) settle.get(t.ref)!.reject(problem);
  }

  return {
    async ensure(audience, size) {
      const wanted = Math.min(PANEL_MAX, Math.max(PANEL_MIN, size));
      const panel = await o.store.panel(audience.key);
      const taken = new Set(panel.map((t) => t.plan.position));
      const open = Array.from({ length: wanted }, (_, i) => i).filter((i) => !taken.has(i));
      if (!open.length) return panel;
      await o.store.addTwins(planTwins(audience, open));
      return o.store.panel(audience.key);
    },

    async ready(twins, audience, ctx) {
      const out = new Map<string, Promise<ReadyTwin>>();
      const fresh: Twin[] = [];
      for (const t of twins) {
        if (isReady(t)) out.set(t.ref, Promise.resolve(t));
        else if (writing.has(t.ref)) out.set(t.ref, writing.get(t.ref)!);
        else fresh.push(t);
      }
      if (!fresh.length) return out;
      const settle = new Map<string, { resolve(t: ReadyTwin): void; reject(e: unknown): void }>();
      for (const t of fresh) {
        const promise = new Promise<ReadyTwin>((resolve, reject) => settle.set(t.ref, { resolve, reject })).finally(() => writing.delete(t.ref));
        promise.catch(() => undefined);
        writing.set(t.ref, promise);
        out.set(t.ref, promise);
      }
      const sector = fresh[0]!.sector;
      const kind = (await o.store.sectorPrior(sector).catch(() => null))?.label ?? sector;
      for (let i = 0; i < fresh.length; i += BATCH) {
        const batch = fresh.slice(i, i + BATCH);
        void writeBatch(batch, twins.filter((t) => !batch.includes(t)), audience, kind, ctx, settle);
      }
      return out;
    },
  };
}
