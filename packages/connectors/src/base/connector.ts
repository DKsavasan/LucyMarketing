import type { AdsMode, RateFunction } from "@marketone/core";
import type { AdConnector, DemoBackend } from "../types.ts";
import type { PlatformDefinition, PlatformFacts } from "./definition.ts";
import { demoTransport, type DemoOptions } from "./demo.ts";
import { liveTransport } from "./live.ts";
import { normalise } from "./normalise.ts";
import { realSleep } from "./throttle.ts";
import { validate } from "./validate.ts";

export interface ConnectorOptions extends Partial<Omit<DemoOptions, "backend">> {
  /** Needed in demo mode: simulated status and performance. */
  backend?: DemoBackend;
  /** Values from the `platforms` table row. They replace the defaults in the platform's config.ts. */
  facts?: Partial<PlatformFacts>;
  /** Exchange rates, so a limit written in dollars can be checked against a budget in another currency. */
  rate?: RateFunction;
}

const NORMAL_LATENCY = { minMs: 60, maxMs: 240 };

/** Validate, buildRequests and normalise are the same code in both modes. Only the transport differs. */
export function connectorFrom(def: PlatformDefinition, mode: AdsMode, o: ConnectorOptions = {}): AdConnector {
  const facts: PlatformFacts = {
    correctionWindowDays: o.facts?.correctionWindowDays ?? def.config.correctionWindowDays,
    connectionLastsDays: o.facts?.connectionLastsDays !== undefined ? o.facts.connectionLastsDays : def.config.connectionLastsDays,
    defaultAttribution: o.facts?.defaultAttribution ?? def.config.defaultAttribution,
  };
  if (mode === "demo" && !o.backend) throw new Error(`The ${def.config.platform} demo connector needs a backend`);
  const transport = mode === "demo" && o.backend
    ? demoTransport(def, facts, { backend: o.backend, sleep: o.sleep ?? realSleep, latency: o.latency === undefined ? NORMAL_LATENCY : o.latency, ...(o.simulateError ? { simulateError: o.simulateError } : {}) })
    : liveTransport(def);
  return {
    platform: def.config.platform, mode, apiVersion: def.config.apiVersion,
    ...transport,
    validate: (spec, rules) => validate(spec, rules, o.rate),
    buildRequests: (spec) => def.buildRequests(spec),
    normalise: (raw, map, goal) => normalise(def, mode, facts.correctionWindowDays, raw, map, goal),
  };
}
