import type { RateLimit } from "./definition.ts";
import { fraction } from "./ids.ts";

export type Sleep = (ms: number) => Promise<void>;
export const realSleep: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export interface Latency { minMs: number; maxMs: number }

/** Keeps calls under a platform's limit: once a window is full, the next call waits for the oldest one to leave it. */
export class Throttle {
  private readonly sleep: Sleep;
  private readonly clock: () => number;
  private readonly sent: Map<string, number[]>;
  constructor(sleep: Sleep, clock: () => number = Date.now, sent: Map<string, number[]> = new Map()) { this.sleep = sleep; this.clock = clock; this.sent = sent; }

  async take(bucket: string, limit: RateLimit): Promise<void> {
    const now = this.clock();
    const recent = (this.sent.get(bucket) ?? []).filter((t) => t > now - limit.perMs);
    const oldest = recent[recent.length - limit.calls];
    const at = oldest === undefined ? now : Math.max(now, oldest + limit.perMs);
    // Booked before waiting, so calls made at the same moment queue up instead of all leaving together.
    this.sent.set(bucket, [...recent, at]);
    if (at > now) await this.sleep(at - now);
  }
}

/** A small, steady pause so a simulated call takes as long as a quick real one. */
export const latencyFor = (seed: string, l: Latency): number => Math.round(l.minMs + fraction(`latency|${seed}`) * (l.maxMs - l.minMs));

/** Limits count per ad account across the whole process, however many connectors are made for it. */
export const processWide: Map<string, number[]> = new Map();
