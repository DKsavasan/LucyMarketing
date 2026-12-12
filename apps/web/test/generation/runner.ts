import { IntegrationError } from "@marketone/integrations";
import type { Steps } from "@/server/generation/steps.ts";

export class Crash extends Error {}
/**
 * A durable runner in memory: finished steps are never run again, failed ones are tried three times, and the process can
 * die at any step, before or after its result was saved, just as a real server can.
 */
export class Runner {
  saved = new Map<string, unknown>();
  ran: string[] = [];
  /** Steps that gave up, with the reason. The pipeline is allowed to carry on without some of them. */
  gaveUp: { id: string; plain: string; kind: string }[] = [];
  /** Return "before" to die with the work done but not saved, "after" to die right after it was saved. */
  dieAt: (id: string, count: number) => "before" | "after" | null = () => null;

  async run<T>(job: (steps: Steps) => Promise<T>): Promise<T> {
    let die!: (e: Crash) => void;
    const crashed = new Promise<never>((_, reject) => { die = reject; });
    crashed.catch(() => undefined);
    const life = { dead: false };
    return Promise.race([job(this.steps("", life, die)), crashed]);
  }
  /** Runs the job again and again until it ends, as the real runner does after a crash. */
  async untilDone<T>(job: (steps: Steps) => Promise<T>, max = 400): Promise<{ result: T; crashes: number }> {
    for (let crashes = 0; crashes <= max; crashes++) {
      try { return { result: await this.run(job), crashes }; } catch (e) { if (!(e instanceof Crash)) throw e; await new Promise((r) => setTimeout(r, 30)); }
    }
    throw new Error("It never finished");
  }
  private steps(prefix: string, life: { dead: boolean }, die: (e: Crash) => void): Steps {
    const forever = new Promise<never>(() => undefined);
    const seen = new Set<string>();
    const step = async <T>(id: string, fn: () => Promise<T>): Promise<T> => {
      const key = prefix + id;
      if (seen.has(key)) throw new Error(`Two steps share the name ${key}`);
      seen.add(key);
      if (life.dead) return forever;
      if (this.saved.has(key)) return structuredClone(this.saved.get(key)) as T;
      let value: T | undefined;
      for (let tries = 0; ; tries++) {
        try { value = await fn(); break; } catch (e) {
          if (tries >= 2 || (e instanceof IntegrationError && !e.retryable)) throw e;
          if (life.dead) return forever;
        }
      }
      if (life.dead) return forever;
      this.ran.push(key);
      const failed = value as { ok?: boolean; kind?: string; plain?: string } | null;
      if (failed?.ok === false && failed.kind) this.gaveUp.push({ id: key, plain: failed.plain ?? "", kind: failed.kind });
      const end = this.dieAt(key, this.ran.length);
      if (end !== "before") this.saved.set(key, JSON.parse(JSON.stringify(value ?? null)));
      if (end) { life.dead = true; die(new Crash(key)); return forever; }
      return JSON.parse(JSON.stringify(value ?? null)) as T;
    };
    return { run: step, sleep: async (id) => { await step(id, async () => null); }, parallel: (branches) => Promise.all(branches.map((b) => b())), falEvent: (id) => step(id, async () => null) };
  }
  /** The steps of a job started from inside another one. */
  within(steps: Steps, name: string): Steps {
    return { ...steps, run: (id, fn) => steps.run(`${name}/${id}`, fn), sleep: (id, s) => steps.sleep(`${name}/${id}`, s), falEvent: (id, r, s) => steps.falEvent(`${name}/${id}`, r, s) };
  }
}
