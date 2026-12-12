"use server";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { publicEnv } from "@/env.ts";
import { safeNext } from "@/lib/paths.ts";
import { routes } from "@/lib/routes.ts";
import { authMessage, NEXT_COOKIE } from "@/server/auth.ts";
import { userDb } from "@/server/db.ts";
import { INVITE_ONLY, signUpGate } from "@/server/invites.ts";
import { clientAddress, rateLimit } from "@/server/limits.ts";
import type { AuthState } from "./state.ts";

const Email = z.string().trim().toLowerCase().pipe(z.email("Check the email address. It does not look complete."));
const SignIn = z.object({ email: Email, password: z.string().min(1, "Enter your password.") });
const SignUp = z.object({ email: Email, password: z.string().min(8, "Choose a longer password, at least 8 characters.").max(72, "Choose a password with at most 72 characters.") });

function problem(error: z.ZodError, email: string): AuthState {
  const issue = error.issues[0];
  return { email, error: { message: issue?.message ?? "Check what you entered.", field: issue?.path[0] === "password" ? "password" : "email" } };
}

/** Counted per address and per email, so neither guessing one account nor trying many gets far. */
async function tooMany(email: string): Promise<AuthState | null> {
  const address = clientAddress(await headers());
  const [a, b] = await Promise.all([rateLimit(`auth:ip:${address}`, 40, 600), rateLimit(`auth:email:${email}`, 12, 600)]);
  return a.allowed && b.allowed ? null : { email, error: { message: "Too many tries in a short time. Wait a few minutes, then try again." } };
}

const entered = (form: FormData) => ({ raw: { email: form.get("email"), password: form.get("password") }, email: String(form.get("email") ?? ""), next: safeNext(String(form.get("next") ?? "")) });

export async function signIn(_: AuthState, form: FormData): Promise<AuthState> {
  const { raw, email, next } = entered(form);
  const parsed = SignIn.safeParse(raw);
  if (!parsed.success) return problem(parsed.error, email);
  const limited = await tooMany(parsed.data.email);
  if (limited) return limited;
  const { error } = await (await userDb()).auth.signInWithPassword(parsed.data);
  if (error) return { email, error: authMessage(error) };
  redirect(next);
}

export async function signUp(_: AuthState, form: FormData): Promise<AuthState> {
  const { raw, email } = entered(form);
  const parsed = SignUp.safeParse(raw);
  if (!parsed.success) return problem(parsed.error, email);
  const limited = await tooMany(parsed.data.email);
  if (limited) return limited;
  if (!(await signUpGate(parsed.data.email)).allowed) return { email, error: { message: INVITE_ONLY, field: "email" } };
  const { data, error } = await (await userDb()).auth.signUp({ ...parsed.data, options: { emailRedirectTo: `${publicEnv().NEXT_PUBLIC_APP_URL}/auth/callback` } });
  if (error) return { email, error: authMessage(error) };
  if (data.session) redirect(routes.onboarding);
  return { email, sent: "confirm" };
}

/** Works for new and existing people alike, so it never reveals who has an account. */
export async function sendLink(_: AuthState, form: FormData): Promise<AuthState> {
  const { raw, email, next } = entered(form);
  const parsed = SignIn.pick({ email: true }).safeParse(raw);
  if (!parsed.success) return problem(parsed.error, email);
  const limited = await tooMany(parsed.data.email);
  if (limited) return limited;
  (await cookies()).set(NEXT_COOKIE, next, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 3600, secure: publicEnv().NEXT_PUBLIC_APP_URL.startsWith("https:") });
  const { error } = await (await userDb()).auth.signInWithOtp({ email: parsed.data.email, options: { emailRedirectTo: `${publicEnv().NEXT_PUBLIC_APP_URL}/auth/callback` } });
  return error ? { email, error: authMessage(error) } : { email, sent: "link" };
}
