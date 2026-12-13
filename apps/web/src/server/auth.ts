import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { AuthError } from "@supabase/supabase-js";
import { publicEnv, serverEnv } from "@/env.ts";
import { INVITE_ONLY } from "@/lib/product.ts";
import { memo } from "./memo.ts";
import { reportError } from "./report.ts";

/** Where to go after a sign-in that leaves the site and comes back (Google, a link in an email). */
export const NEXT_COOKIE = "mo_next";
/** The invite someone is accepting, kept while they are away opening a link in an email. */
export const INVITE_COOKIE = "mo_invite";
/** The password someone chose for an address that has to be proved first. */
export const PASSWORD_COOKIE = "mo_chosen";
/** For the three above: they live as long as an emailed link does. */
export const awayCookie = () => ({ httpOnly: true, sameSite: "lax" as const, path: "/", maxAge: 3600, secure: publicEnv().NEXT_PUBLIC_APP_URL.startsWith("https:") });

const passwordKey = () => createHash("sha256").update(`chosen-password:${serverEnv().SUPABASE_SERVICE_ROLE_KEY}`).digest();
/** Locked with a key only the server has, so the password never sits readable in the browser. It is set once the link is opened in the same browser. */
export function sealPassword(email: string, password: string): string {
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", passwordKey(), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify([email, password]), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}
/** Null when the cookie was made for another address, or changed. */
export function openPassword(sealed: string | undefined, email: string): string | null {
  if (!sealed) return null;
  try {
    const raw = Buffer.from(sealed, "base64url"), cipher = createDecipheriv("aes-256-gcm", passwordKey(), raw.subarray(0, 12));
    cipher.setAuthTag(raw.subarray(12, 28));
    const [address, password] = JSON.parse(Buffer.concat([cipher.update(raw.subarray(28)), cipher.final()]).toString("utf8")) as [string, string];
    return address === email.toLowerCase() ? password : null;
  } catch { return null; }
}

const settings = memo<boolean>(5 * 60_000);
/** Asks the auth server, so turning Google on there is enough. No answer means no button. */
export function googleEnabled(): Promise<boolean> {
  return settings.get("google", async () => {
    const env = publicEnv();
    const r = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY }, signal: AbortSignal.timeout(3000), cache: "no-store" });
    if (!r.ok) throw new Error(`auth settings answered ${r.status}`);
    return ((await r.json()) as { external?: Record<string, boolean> }).external?.google === true;
  }).catch(() => false);
}

const MESSAGES: Record<string, { message: string; field?: "email" | "password" }> = {
  invalid_credentials: { message: "That email and password do not match. Check both, or ask for a sign-in link instead." },
  email_not_confirmed: { message: "Your email is not confirmed yet. Open the link we sent you, or ask for a new one with the button below." },
  user_already_exists: { message: "There is already an account with that email. Sign in instead.", field: "email" },
  email_exists: { message: "There is already an account with that email. Sign in instead.", field: "email" },
  weak_password: { message: "Choose a longer password, at least 8 characters.", field: "password" },
  email_address_invalid: { message: "Check the email address. It does not look complete.", field: "email" },
  over_email_send_rate_limit: { message: "We sent an email a moment ago and cannot send another yet. Look in your spam folder, or wait a few minutes and try again." },
  over_request_rate_limit: { message: "Too many tries in a short time. Wait a few minutes, then try again." },
  signup_disabled: { message: INVITE_ONLY, field: "email" },
  otp_disabled: { message: INVITE_ONLY, field: "email" },
  user_banned: { message: "This account has been closed." },
};

export function authMessage(error: AuthError): { message: string; field?: "email" | "password" } {
  const known = MESSAGES[error.code ?? ""];
  if (known) return known;
  // What the auth server says when the invite rule in the database refuses an account
  if (/saving new user/i.test(error.message)) return { message: INVITE_ONLY, field: "email" };
  reportError(error, "auth", { code: error.code ?? "none" });
  if (error.code === "email_address_not_authorized") return { message: "We cannot send email to that address yet, so a link will not arrive. Sign in with your password, or ask the person who invited you for help.", field: "email" };
  return { message: "Signing in did not work just now. Please try again in a moment." };
}
