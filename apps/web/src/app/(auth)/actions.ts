"use server";
import { cookies, headers } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { publicEnv } from "@/env.ts";
import { safeNext } from "@/lib/paths.ts";
import { INVITE_GONE, INVITE_ONLY } from "@/lib/product.ts";
import { routes } from "@/lib/routes.ts";
import { requireUser, WORKSPACE_COOKIE } from "@/server/access.ts";
import { plainError } from "@/server/action.ts";
import { authMessage, awayCookie, INVITE_COOKIE, NEXT_COOKIE, PASSWORD_COOKIE, sealPassword } from "@/server/auth.ts";
import { userDb } from "@/server/db.ts";
import { acceptInvite, joinWithInvite, prepareListed, signUpGate } from "@/server/invites.ts";
import { clientAddress, rateLimit } from "@/server/limits.ts";
import type { AuthState, JoinState } from "./state.ts";

const Email = z.string().trim().toLowerCase().pipe(z.email("Check the email address. It does not look complete."));
const SignIn = z.object({ email: Email, password: z.string().min(1, "Enter your password.") });
const SignUp = z.object({ email: Email, password: z.string().min(8, "Choose a longer password, at least 8 characters.").max(72, "Choose a password with at most 72 characters.") });

function problem(error: z.ZodError, email: string): AuthState {
  const issue = error.issues[0];
  return { email, error: { message: issue?.message ?? "Check what you entered.", field: issue?.path[0] === "password" ? "password" : "email" } };
}

function failed(e: unknown, email: string): AuthState {
  unstable_rethrow(e);
  const { message, field } = plainError(e, "auth");
  return { email, error: { message, field: field === "password" || field === "email" ? field : undefined } };
}

/** Counted per address and per email, so neither guessing one account nor trying many gets far. */
async function tooMany(email: string): Promise<AuthState | null> {
  const address = clientAddress(await headers());
  const [a, b] = await Promise.all([rateLimit(`auth:ip:${address}`, 40, 600), rateLimit(`auth:email:${email}`, 12, 600)]);
  return a.allowed && b.allowed ? null : { email, error: { message: "Too many tries in a short time. Wait a few minutes, then try again." } };
}

const entered = (form: FormData) => ({ raw: { email: form.get("email"), password: form.get("password") }, email: String(form.get("email") ?? ""), next: safeNext(String(form.get("next") ?? "")), invite: String(form.get("invite") ?? "").slice(0, 200) || null });
const callback = () => `${publicEnv().NEXT_PUBLIC_APP_URL}/auth/callback`;
const invitePage = (token: string) => `${routes.signUp}?invite=${encodeURIComponent(token)}`;

/** Opens the workspace the invite is for. Without a place to give, the invite page says why. */
async function join(userId: string, token: string): Promise<string> {
  const workspaceId = await acceptInvite(userId, token);
  if (!workspaceId) return invitePage(token);
  (await cookies()).set(WORKSPACE_COOKIE, workspaceId, { ...awayCookie(), maxAge: 365 * 86_400 });
  return routes.results;
}

export async function signIn(_: AuthState, form: FormData): Promise<AuthState> {
  const { raw, email, next, invite } = entered(form);
  const parsed = SignIn.safeParse(raw);
  if (!parsed.success) return problem(parsed.error, email);
  const limited = await tooMany(parsed.data.email);
  if (limited) return limited;
  const { data, error } = await (await userDb()).auth.signInWithPassword(parsed.data);
  if (error) return { email, error: authMessage(error) };
  redirect(invite ? await join(data.user.id, invite) : next);
}

/** For someone who is already signed in and opens an invite link. */
export async function joinWorkspace(_: JoinState, form: FormData): Promise<JoinState> {
  const user = await requireUser(), token = entered(form).invite;
  if (!(await rateLimit(`join:${user.id}`, 20, 600)).allowed) return { error: "Too many tries in a short time. Wait a few minutes, then try again." };
  const to = token ? await join(user.id, token) : null;
  if (to !== routes.results) return { error: INVITE_GONE };
  redirect(to);
}

export async function signUp(_: AuthState, form: FormData): Promise<AuthState> {
  const { raw, email, invite } = entered(form);
  const parsed = SignUp.safeParse(raw);
  if (!parsed.success) return problem(parsed.error, email);
  const limited = await tooMany(parsed.data.email);
  if (limited) return limited;
  const gate = await signUpGate(parsed.data.email, invite);
  if (!gate.allowed) return { email, error: { message: invite ? INVITE_GONE : INVITE_ONLY, field: "email" } };
  const auth = (await userDb()).auth;

  if (gate.skipsEmail && invite) {
    try { await joinWithInvite({ ...parsed.data, token: invite }); } catch (e) { return failed(e, email); }
    const { error } = await auth.signInWithPassword(parsed.data);
    if (error) return { email, error: authMessage(error) };
    redirect(routes.results);
  }
  if (gate.listed) {
    // The password only starts to work once the link is opened in this browser, so nobody can choose one for somebody else
    (await cookies()).set(PASSWORD_COOKIE, sealPassword(parsed.data.email, parsed.data.password), awayCookie());
    return mailLink({ address: parsed.data.email, email, invite, next: routes.onboarding, sent: "confirm", listed: true, mayJoin: false });
  }
  const { data, error } = await auth.signUp({ ...parsed.data, options: { emailRedirectTo: callback() } });
  if (error) return { email, error: authMessage(error) };
  if (data.session) redirect(routes.onboarding);
  return { email, sent: "confirm" };
}

/** Answers the same whether or not the address has an account, so it never reveals who does. */
export async function sendLink(_: AuthState, form: FormData): Promise<AuthState> {
  const { raw, email, next, invite } = entered(form);
  const parsed = SignIn.pick({ email: true }).safeParse(raw);
  if (!parsed.success) return problem(parsed.error, email);
  const limited = await tooMany(parsed.data.email);
  if (limited) return limited;
  const gate = await signUpGate(parsed.data.email, invite);
  return mailLink({ address: parsed.data.email, email, invite, next, sent: "link", listed: gate.listed, mayJoin: gate.allowed && !gate.listed });
}

async function mailLink(i: { address: string; email: string; invite: string | null; next: string; sent: "link" | "confirm"; listed: boolean; mayJoin: boolean }): Promise<AuthState> {
  if (i.listed) try { await prepareListed(i.address, i.invite); } catch (e) { return failed(e, i.email); }
  const jar = await cookies();
  jar.set(NEXT_COOKIE, i.next, awayCookie());
  if (i.invite) jar.set(INVITE_COOKIE, i.invite, awayCookie());
  const { error } = await (await userDb()).auth.signInWithOtp({ email: i.address, options: { emailRedirectTo: callback(), shouldCreateUser: i.mayJoin, data: i.invite ? { invite: i.invite } : undefined } });
  // Nobody with that address, and no invite for it: the page tells everyone what to do when nothing arrives
  if (error && error.code !== "otp_disabled") return { email: i.email, error: authMessage(error) };
  return { email: i.email, sent: i.sent };
}
