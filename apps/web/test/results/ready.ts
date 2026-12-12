import { PLATFORMS, type Platform } from "@marketone/core";
import { definitionOf } from "@marketone/connectors";

/** The platforms that have a connector. All five are expected; `pull.test.ts` fails when one is missing. */
export const READY: Platform[] = PLATFORMS.filter((p) => { try { return Boolean(definitionOf(p)); } catch { return false; } });
