import type { AdConnector } from "../types.ts";
import type { PlatformDefinition } from "./definition.ts";

export class NotEnabledError extends Error {
  readonly platform: string;
  constructor(platform: string, what: string) {
    super(`Live ${platform} is not enabled. ${what} was not sent. Run this workspace on demo data until the live connection is built.`);
    this.name = "NotEnabledError";
    this.platform = platform;
  }
}

/** Every method that would reach the platform refuses. The bodies, checks and parsing around it are the real ones. */
export function liveTransport(def: PlatformDefinition): Omit<AdConnector, "platform" | "mode" | "apiVersion" | "validate" | "buildRequests" | "normalise"> {
  const refuse = (what: string) => (): Promise<never> => Promise.reject(new NotEnabledError(def.config.platform, what));
  return {
    connect: refuse("The sign-in request"), refreshToken: refuse("The token refresh"), listAccounts: refuse("The account list request"),
    create: refuse("The create request"), activate: refuse("The request to switch ads on"), pause: refuse("The pause request"), resume: refuse("The resume request"),
    update: refuse("The change"), syncStatus: refuse("The status request"), report: refuse("The report request"),
  };
}
