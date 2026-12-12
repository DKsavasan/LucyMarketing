import "server-only";
import { Resend } from "resend";
import { serverEnv } from "@/env.ts";
import { PRODUCT_NAME } from "@/lib/product.ts";
import { must, ok, serviceDb } from "./db.ts";
import { reportError } from "./report.ts";

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Plain layout shared by every email. `href` is an in-app address. */
export function simpleEmail(i: { title: string; body?: string; href?: string; button?: string }): { html: string; text: string } {
  const link = i.href ? new URL(i.href, serverEnv().NEXT_PUBLIC_APP_URL).toString() : null;
  const paragraphs = (i.body ?? "").split(/\n{2,}/).filter(Boolean).map((p) => `<p style="margin:0 0 16px">${escape(p).replace(/\n/g, "<br>")}</p>`).join("");
  return {
    html: `<!doctype html><html lang="en"><body style="margin:0;padding:32px 16px;background:#fff;color:#1a1a1a;font:16px/1.5 -apple-system,Segoe UI,Helvetica,Arial,sans-serif"><div style="max-width:520px;margin:0 auto"><h1 style="font-size:20px;line-height:1.3;margin:0 0 16px">${escape(i.title)}</h1>${paragraphs}${link ? `<p style="margin:24px 0"><a href="${escape(link)}" style="color:#1a1a1a;font-weight:600">${escape(i.button ?? `Open ${PRODUCT_NAME}`)}</a></p>` : ""}</div></body></html>`,
    text: [i.title, i.body, link].filter(Boolean).join("\n\n"),
  };
}

/** Sends through Resend when it is set up. Otherwise the message is kept as a notification, so nothing is lost. */
export async function sendEmail(i: { workspaceId: string; to: string[]; subject: string; html: string; text: string; idempotencyKey?: string }): Promise<{ sent: boolean }> {
  const env = serverEnv();
  if (!env.RESEND_API_KEY || !env.RESEND_FROM) {
    ok(await serviceDb().from("notifications").upsert({ workspace_id: i.workspaceId, kind: "email", title: i.subject, body: i.text, dedupe_key: i.idempotencyKey ?? null }, { onConflict: "workspace_id,dedupe_key", ignoreDuplicates: true }));
    return { sent: false };
  }
  if (i.to.length === 0) return { sent: false };
  const { error } = await new Resend(env.RESEND_API_KEY).emails.send({ from: env.RESEND_FROM, to: i.to, subject: i.subject, html: i.html, text: i.text }, i.idempotencyKey ? { idempotencyKey: i.idempotencyKey } : undefined);
  if (error) { reportError(new Error(`Resend: ${error.message}`), "email"); return { sent: false }; }
  return { sent: true };
}

/** Owners and admins of a workspace. */
export async function workspaceEmails(workspaceId: string): Promise<string[]> {
  const members = must(await serviceDb().from("workspace_members").select("user_id").eq("workspace_id", workspaceId).in("role", ["owner", "admin"]));
  const people = members.length ? must(await serviceDb().from("profiles").select("email").in("id", members.map((m) => m.user_id))) : [];
  return people.map((p) => p.email).filter((e): e is string => Boolean(e));
}
