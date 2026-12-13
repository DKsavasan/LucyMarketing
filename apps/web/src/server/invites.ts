import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { ok, type Json } from "@marketone/core/db";
import { publicEnv } from "@/env.ts";
import { INVITE_GONE } from "@/lib/product.ts";
import { routes } from "@/lib/routes.ts";
import { isAdmin } from "./access.ts";
import { serviceDb } from "./db.ts";
import { UserError } from "./errors.ts";

/**
 * Who may create an account. The rule itself lives in the database (migrations 20261212000060_invites and 20261212000081_safer_invites): a trigger on auth.users refuses
 * everyone else, whichever way they try. This file asks the same question first, so people get a plain answer instead of an error.
 * Not a "use server" file: nothing here may be called from the browser directly.
 */
export type InviteRole = "admin" | "editor" | "viewer";
export interface Invite { id: string; email: string; role: InviteRole | null; state: "waiting" | "used" | "revoked" | "expired"; createdAt: string; expiresAt: string }
export interface SignUpGate {
  allowed: boolean;
  /** Named by the person who runs the site. The account is made by `prepareListed`, and the address has to be proved with an emailed link. */
  listed: boolean;
  /** Holds a working invite for this address. Pass the token on as `options.data.invite`, or use joinWithInvite. */
  invited: boolean;
  /** The invite link stands in for the confirmation email. Never for listed addresses, because those can open the admin page. */
  skipsEmail: boolean;
}

// Written here until the generated database types include this migration
interface InviteRow { id: string; email: string; role: InviteRole | null; created_at: string; expires_at: string; used_at: string | null; revoked_at: string | null; workspaces?: { name: string } | null }
interface Functions {
  check_signup: { args: { p_email: string; p_token_hash: string | null }; returns: { open: boolean; listed: boolean; invited: boolean }[] };
  create_workspace_invite: { args: { p_workspace: string; p_actor: string; p_email: string; p_role: InviteRole | null; p_token_hash: string }; returns: "created" | "not_admin" | "has_account" | "member" | "too_many" };
  accept_workspace_invite: { args: { p_user: string; p_token_hash: string }; returns: string | null };
}
type Result<T> = PromiseLike<{ data: T | null; error: { message: string } | null }>;
interface Rows extends Result<InviteRow[]> { eq(column: string, value: string): Rows; is(column: string, value: null): Rows; gt(column: string, value: string): Rows; order(column: string, o: { ascending: boolean }): Rows; limit(n: number): Rows; select(columns: string): Rows }
interface Table { select(columns: string): Rows; update(values: Record<string, Json>): Rows }

const invites = () => (serviceDb() as unknown as { from(table: string): Table }).from("workspace_invites");
async function call<N extends keyof Functions>(name: N, args: Functions[N]["args"]): Promise<Functions[N]["returns"]> {
  const db = serviceDb();
  return ok(await (db.rpc.bind(db) as unknown as (n: N, a: Functions[N]["args"]) => Result<Functions[N]["returns"]>)(name, args)) as Functions[N]["returns"];
}
const tickets = () => (serviceDb() as unknown as { from(table: string): { insert(row: Record<string, Json>): Result<null>; delete(): { lt(column: string, value: string): Result<null> } } }).from("signup_tickets");
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

async function check(email: string, token?: string | null) {
  const [row] = await call("check_signup", { p_email: email, p_token_hash: token ? hash(token) : null });
  if (!row) throw new Error("check_signup gave no answer");
  return { ...row, listed: row.listed || isAdmin(email) };
}

/** Ask before every sign-up: password, emailed link, and Google once it has come back. */
export async function signUpGate(email: string, token?: string | null): Promise<SignUpGate> {
  const { open, listed, invited } = await check(email, token);
  return { allowed: open || listed || invited, listed, invited, skipsEmail: invited && !listed };
}

/**
 * Makes the account for someone holding an invite link, without a confirmation email: the link was given to them by the person who typed
 * their address. Sign them in with the same password straight after. Only when `signUpGate().skipsEmail`.
 */
export async function joinWithInvite(i: { email: string; password: string; token: string }): Promise<void> {
  if (!(await signUpGate(i.email, i.token)).skipsEmail) throw new UserError(INVITE_GONE, "email");
  const { error } = await serviceDb().auth.admin.createUser({ email: i.email, password: i.password, email_confirm: true, user_metadata: { invite: i.token } });
  if (!error) return;
  if (error.code === "email_exists" || error.code === "user_already_exists") throw new UserError("There is already an account with that email. Sign in instead.", "email");
  if (error.code === "weak_password") throw new UserError("Choose a longer password, at least 8 characters.", "password");
  throw error;
}

/** Compared in code as well, because "_" and "%" are ordinary letters in an address but wildcards in a search. */
export async function accountFor(email: string): Promise<{ id: string } | null> {
  const address = email.trim().toLowerCase();
  return (ok(await serviceDb().from("profiles").select("id, email").ilike("email", address.replace(/[\\%_]/g, "\\$&")).limit(5)) ?? []).find((p) => p.email?.toLowerCase() === address) ?? null;
}

/**
 * Makes the account for a listed address, or takes away the password of one nobody has proved yet, so that a password typed by a stranger
 * never works. Send the sign-in link straight after.
 */
export async function prepareListed(email: string, invite?: string | null): Promise<void> {
  const auth = serviceDb().auth.admin, known = await accountFor(email);
  if (known) {
    const { data, error } = await auth.getUserById(known.id);
    if (error) throw error;
    if (data.user.email_confirmed_at) return;
    const reset = await auth.updateUserById(known.id, { password: randomBytes(32).toString("base64url") });
    if (reset.error) throw reset.error;
    return;
  }
  const ticket = randomBytes(32).toString("base64url");
  ok(await tickets().delete().lt("expires_at", new Date().toISOString()));
  ok(await tickets().insert({ token_hash: hash(ticket), email: email.trim().toLowerCase() }));
  const { error } = await auth.createUser({ email, user_metadata: { ticket, ...(invite ? { invite } : {}) } });
  if (error && error.code !== "email_exists" && error.code !== "user_already_exists") throw error;
}

/** Puts someone who is signed in into the workspace an invite is for. Null when it is not theirs or does not work any more. */
export const acceptInvite = (userId: string, token: string): Promise<string | null> => call("accept_workspace_invite", { p_user: userId, p_token_hash: hash(token) });

/**
 * For /auth/callback after Google or an emailed link. The database has already refused anyone without an invite, so this only says no
 * when that rule is missing from the database. Sign the person out when it answers false.
 */
export async function mayStay(user: { id: string; email?: string | null; created_at: string }): Promise<boolean> {
  if (Date.now() - Date.parse(user.created_at) > 24 * 3_600_000) return true;
  const { open, listed } = await check(user.email ?? "");
  return open || listed || (ok(await invites().select("id").eq("used_by", user.id).limit(1)) ?? []).length > 0;
}

/** True when the auth server sent someone back to /auth/callback because the database refused the new account. */
export const refusedNewAccount = (params: URLSearchParams): boolean => /saving new user|need an invite/i.test(params.get("error_description") ?? "");

export interface OpenInvite { email: string; /** Null: the person starts with a workspace of their own. */ workspace: string | null; hasAccount: boolean }
/** What a sign-up page needs to show for a link: the address it was made for. Null when the link is used, withdrawn, too old or made up. */
export async function readInvite(token: string | null | undefined): Promise<OpenInvite | null> {
  if (!token) return null;
  const [row] = ok(await invites().select("email, role, workspaces (name)").eq("token_hash", hash(token)).is("used_at", null).is("revoked_at", null).gt("expires_at", new Date().toISOString()).limit(1)) ?? [];
  return row ? { email: row.email, workspace: row.role ? (row.workspaces?.name ?? null) : null, hasAccount: (await accountFor(row.email)) !== null } : null;
}

/**
 * For workspace owners and admins. The link is shown once and cannot be read back later. It works once, for that address, for 7 days.
 * With a role the person joins this workspace, also when they already have an account; without one they start their own.
 */
export async function createInvite(i: { workspaceId: string; actorId: string; email: string; role?: InviteRole | null }): Promise<{ link: string }> {
  const token = randomBytes(32).toString("base64url");
  const answer = await call("create_workspace_invite", { p_workspace: i.workspaceId, p_actor: i.actorId, p_email: i.email, p_role: i.role ?? null, p_token_hash: hash(token) });
  if (answer === "not_admin") throw new UserError("Only an owner or admin of this workspace can invite people.");
  if (answer === "has_account") throw new UserError("That person already has an account. They can sign in.", "email");
  if (answer === "member") throw new UserError("That person is already in this workspace.", "email");
  if (answer === "too_many") throw new UserError("This workspace has used all its invites. Withdraw one that is still waiting, or ask the person who runs this site for more.");
  return { link: `${publicEnv().NEXT_PUBLIC_APP_URL}${routes.signUp}?invite=${token}` };
}

export async function listInvites(workspaceId: string): Promise<Invite[]> {
  const rows = ok(await invites().select("id, email, role, created_at, expires_at, used_at, revoked_at").eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(200)) ?? [];
  const state = (r: InviteRow): Invite["state"] => (r.used_at ? "used" : r.revoked_at ? "revoked" : Date.parse(r.expires_at) <= Date.now() ? "expired" : "waiting");
  return rows.map((r) => ({ id: r.id, email: r.email, role: r.role, state: state(r), createdAt: r.created_at, expiresAt: r.expires_at }));
}

/** Stops a link that nobody has used yet. False when it was already used or withdrawn. */
export async function revokeInvite(workspaceId: string, id: string): Promise<boolean> {
  const rows = ok(await invites().update({ revoked_at: new Date().toISOString() }).eq("workspace_id", workspaceId).eq("id", id).is("used_at", null).is("revoked_at", null).select("id"));
  return (rows ?? []).length > 0;
}
