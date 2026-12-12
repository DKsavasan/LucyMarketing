import { PLATFORMS, type AdsMode, type Platform } from "@marketone/core";
import { connectorFrom, type ConnectorOptions, type PlatformDefinition } from "./base/index.ts";
import { meta } from "./meta/index.ts";
import { reddit } from "./reddit/index.ts";
import { snapchat } from "./snapchat/index.ts";
import { tiktok } from "./tiktok/index.ts";
import type { AdConnector } from "./types.ts";
import { x } from "./x/index.ts";

/** One line per platform. */
export const definitions: Partial<Record<Platform, PlatformDefinition>> = { meta, tiktok, snapchat, reddit, x };

export function definitionOf(platform: Platform): PlatformDefinition {
  const def = definitions[platform];
  if (!def) throw new Error(`There is no connector for ${platform} yet`);
  return def;
}

export const createConnector = (platform: Platform, mode: AdsMode, options: ConnectorOptions = {}): AdConnector => connectorFrom(definitionOf(platform), mode, options);

/** A connector for every platform that has one. `mode` can be one word for all of them or a choice per platform. */
export function createConnectors(mode: AdsMode | ((platform: Platform) => AdsMode), options: ConnectorOptions = {}): Map<Platform, AdConnector> {
  const modeOf = typeof mode === "function" ? mode : () => mode;
  return new Map(PLATFORMS.filter((p) => definitions[p]).map((p) => [p, createConnector(p, modeOf(p), options)]));
}

/** An ID in the platform's own format for something simulated. The same seed always gives the same ID. */
export const demoExternalId = (platform: Platform, level: "campaign" | "group" | "ad", seed: string): string => definitionOf(platform).idFormat(level, seed);
