import { z } from "zod";

/** workspaces.settings.notifications. Everything is on until someone switches it off. */
export const Preferences = z.object({
  /** Write a summary every week, with a next campaign drafted. */
  weeklyDigest: z.boolean().default(true),
  /** Also send it by email. Only happens when email is set up for this app. */
  digestEmail: z.boolean().default(true),
  /** Email owners and admins when something needs them, such as a rejected ad or an account to reconnect. */
  alertEmail: z.boolean().default(true),
});
export type Preferences = z.infer<typeof Preferences>;

export function preferencesOf(workspace: { settings: unknown }): Preferences {
  const all = workspace.settings && typeof workspace.settings === "object" ? (workspace.settings as { notifications?: unknown }).notifications : null;
  return Preferences.safeParse(all ?? {}).data ?? Preferences.parse({});
}
