import type { LaunchSpec } from "../types.ts";
import { asObject } from "./value.ts";

/** Which app store the launch points at. One ad group can only send people to one store, so iOS goes first. */
export const storeOf = (spec: LaunchSpec): "ios" | "android" | null => (spec.appIds.ios ? "ios" : spec.appIds.android ? "android" : null);

/** Extra body fields the goal_platforms row holds for an object, already spelled the platform's way. */
export const goalParams = (spec: LaunchSpec, object: "campaign" | "group" | "creative" | "ad"): Record<string, unknown> => asObject(spec.mapping.params[object]);
/** Extra fields for the app store the launch points at. */
export const storeParams = (spec: LaunchSpec): Record<string, unknown> => { const store = spec.mapping.needsApp ? storeOf(spec) : null; return store ? asObject(spec.mapping.params[store]) : {}; };
