import "server-only";
import { serverEnv } from "@/env.ts";
import type { Role } from "@/server/contract.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { sendEmail, simpleEmail } from "@/server/email.ts";
import { UserError } from "@/server/errors.ts";
import { createInvite, type InviteRole } from "@/server/invites.ts";
import { PRODUCT_NAME } from "@/lib/product.ts";
import { learningRpc } from "@/server/learning/tables.ts";

export interface Member { userId: string; name: string | null; email: string; role: Role; isYou: boolean; joinedAt: string; /** What the person looking may change about this one. */ canChange: boolean; canRemove: boolean }
interface Who { workspaceId: string; actorId: string; actorRole: Role }

export async function listMembers(i: Who): Promise<Member[]> {
  const db = serviceDb(), rows = must(await db.from("workspace_members").select("user_id, role, created_at").eq("workspace_id", i.workspaceId).order("created_at"));
  const people = rows.length ? must(await db.from("profiles").select("id, email, full_name").in("id", rows.map((r) => r.user_id))) : [], owners = rows.filter((r) => r.role === "owner").length;
  return rows.map((r) => {
    const person = people.find((p) => p.id === r.user_id), role = r.role as Role, isYou = r.user_id === i.actorId, last = role === "owner" && owners === 1;
    const rank = i.actorRole === "owner" || (i.actorRole === "admin" && role !== "owner");
    return { userId: r.user_id, name: person?.full_name ?? null, email: person?.email ?? "", role, isYou, joinedAt: r.created_at, canChange: rank && !last, canRemove: (rank || isYou) && !last };
  });
}

/** Owners can do everything. Admins look after everyone except owners. Anyone may leave. */
function checkRank(i: Who & { userId: string }, target: Role, next: Role | null) {
  if (i.actorRole === "owner") return;
  if (next === null && i.userId === i.actorId) return;
  if (i.actorRole !== "admin") throw new UserError("Only an owner or admin can change who is in this workspace.");
  if (target === "owner" || next === "owner") throw new UserError("Only an owner can change who the owners are.");
}

export async function changeMember(i: Who & { userId: string; role: Role | null }): Promise<void> {
  const db = serviceDb(), row = ok(await db.from("workspace_members").select("role").eq("workspace_id", i.workspaceId).eq("user_id", i.userId).maybeSingle());
  if (!row) throw new UserError("That person is no longer in this workspace.");
  checkRank(i, row.role as Role, i.role);
  // The database decides about the last owner, so two owners leaving at the same moment cannot leave nobody behind
  const answer = await learningRpc(db, "change_member", { p_workspace: i.workspaceId, p_user: i.userId, p_role: i.role });
  if (answer === "missing") throw new UserError("That person is no longer in this workspace.");
  if (answer === "last_owner") throw new UserError("A workspace needs at least one owner. Make someone else an owner first.");
}

export interface Invited { /** Shown once. Share it yourself when no email went out. */ link: string; emailed: boolean }
/** Everyone gets a link that works once, for that address, and joins by opening it. An account alone does not prove who holds the address. */
export async function inviteMember(i: Who & { email: string; role: InviteRole; workspaceName: string; actorEmail: string }): Promise<Invited> {
  const email = i.email.trim().toLowerCase(), { link } = await createInvite({ workspaceId: i.workspaceId, actorId: i.actorId, email, role: i.role });
  // Without email set up, sendEmail keeps the text as a notification, which would show the secret link to everyone in the workspace
  const env = serverEnv();
  if (!env.RESEND_API_KEY || !env.RESEND_FROM) return { link, emailed: false };
  const { sent } = await sendEmail({
    workspaceId: i.workspaceId, to: [email], subject: `${i.actorEmail} invited you to ${i.workspaceName}`,
    ...simpleEmail({ title: `Join ${i.workspaceName} on ${PRODUCT_NAME}`, body: `${i.actorEmail} asked you to work on their ads together.`, href: link, button: "Accept the invite" }), idempotencyKey: `invite-${i.workspaceId}-${link.slice(-16)}`,
  });
  return { link, emailed: sent };
}
