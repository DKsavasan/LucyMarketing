import "server-only";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import type { Db, Json } from "@marketone/core/db";
import { IntegrationError } from "@marketone/integrations";
import { requireWorkspace } from "./access.ts";
import { audit } from "./audit.ts";
import type { ActionResult, Role, WorkspaceAccess } from "./contract.ts";
import { serviceDb } from "./db.ts";
import { UserError } from "./errors.ts";
import { rateLimit } from "./limits.ts";
import { reportError } from "./report.ts";

export { UserError } from "./errors.ts";

/** next/navigation throws these two on purpose; the digest is how Next itself tells them apart. */
const digest = (e: unknown) => (e && typeof e === "object" && "digest" in e ? String(e.digest) : "");
const isNotFound = (e: unknown) => digest(e).startsWith("NEXT_HTTP_ERROR_FALLBACK");
const isRedirect = (e: unknown) => digest(e).startsWith("NEXT_REDIRECT");

const fail = (message: string, field?: string): ActionResult<never> => ({ ok: false, error: field ? { message, field } : { message } });

/** What a person is told about an error. Anything unexpected is reported and never shown. */
export function plainError(e: unknown, where: string): { message: string; field?: string } {
  if (e instanceof UserError) return { message: e.message, field: e.field };
  if (e instanceof IntegrationError) return { message: e.plain };
  if (isNotFound(e)) return { message: "That could not be found. It may have been removed." };
  reportError(e, where);
  return { message: "Something went wrong on our side. Please try again." };
}

export interface ActionOptions<S extends z.ZodType> { name: string; input: S; minRole?: Role; limit?: { max: number; seconds: number }; /** False for things that change nothing worth keeping a record of. */ audit?: false }

/**
 * Wraps a server action: checks the input, the workspace and role, writes the audit log, and turns errors into plain messages.
 * Without minRole the person needs "editor" access. Redirects made inside `run` still work.
 */
export function action<S extends z.ZodType, T>(o: ActionOptions<S>, run: (input: z.infer<S>, ctx: WorkspaceAccess & { db: Db }) => Promise<T>): (input: z.input<S>) => Promise<ActionResult<T>> {
  return async (raw) => {
    try {
      const parsed = o.input.safeParse(raw);
      const access = await requireWorkspace(o.minRole ?? "editor");
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        return fail(issue?.message ?? "Check what you entered.", issue?.path.map(String).join(".") || undefined);
      }
      if (o.limit) {
        const r = await rateLimit(`action:${o.name}:${access.workspace.id}:${access.user.id}`, o.limit.max, o.limit.seconds);
        if (!r.allowed) return fail(`That is a lot of requests in a short time. Try again in ${waitText(r.retryAfter)}.`);
      }
      try {
        const data = await run(parsed.data, { ...access, db: serviceDb() });
        if (o.audit !== false) await record(o.name, access, parsed.data);
        return { ok: true, data };
      } catch (e) {
        if (isRedirect(e) && o.audit !== false) await record(o.name, access, parsed.data);
        throw e;
      }
    } catch (e) {
      if (!isNotFound(e)) unstable_rethrow(e);
      const { message, field } = plainError(e, `action ${o.name}`);
      return fail(message, field);
    }
  };
}

/** The change has already happened, so a failed log entry is reported rather than shown as a failure. */
async function record(name: string, access: WorkspaceAccess, input: unknown) {
  const ids = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const key = ["adId", "campaignId", "connectionId", "competitorId", "personaId", "brandId", "actionId", "id"].find((k) => typeof ids[k] === "string");
  await audit({ workspaceId: access.workspace.id, actorId: access.user.id, action: name, targetType: key && key !== "id" ? key.slice(0, -2) : undefined, targetId: key ? String(ids[key]) : undefined, detail: (input ?? {}) as Json })
    .catch((e) => reportError(e, `audit ${name}`));
}

function waitText(seconds: number): string {
  if (seconds < 60) return `${seconds} second${seconds === 1 ? "" : "s"}`;
  const minutes = Math.ceil(seconds / 60);
  return `${minutes} minute${minutes === 1 ? "" : "s"}`;
}
