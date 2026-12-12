import "server-only";
import { serverEnv } from "@/env.ts";
import { must, serviceDb } from "./db.ts";
import { sendEmail, simpleEmail, workspaceEmails } from "./email.ts";

/** Adds a line to the bell menu. The same dedupeKey in a workspace is only ever added, and emailed, once. */
export async function notify(i: { workspaceId: string; kind: string; title: string; body?: string; href?: string; dedupeKey?: string; email?: boolean }): Promise<void> {
  const added = must(await serviceDb().from("notifications").upsert(
    { workspace_id: i.workspaceId, kind: i.kind, title: i.title, body: i.body ?? null, href: i.href ?? null, dedupe_key: i.dedupeKey ?? null },
    { onConflict: "workspace_id,dedupe_key", ignoreDuplicates: true },
  ).select("id"));
  const id = added[0]?.id;
  if (!i.email || !id || !serverEnv().RESEND_API_KEY) return;
  await sendEmail({ workspaceId: i.workspaceId, to: await workspaceEmails(i.workspaceId), subject: i.title, ...simpleEmail(i), idempotencyKey: `notification-${id}` });
}
