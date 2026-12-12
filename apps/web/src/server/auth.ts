import "server-only";
import type { AuthError } from "@supabase/supabase-js";
import { publicEnv } from "@/env.ts";
import { memo } from "./memo.ts";
import { reportError } from "./report.ts";

/** Where to go after a sign-in that leaves the site and comes back (Google, a link in an email). */
export const NEXT_COOKIE = "mo_next";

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
  email_not_confirmed: { message: "Open the link we sent to your email to finish setting up your account." },
  user_already_exists: { message: "There is already an account with that email. Sign in instead.", field: "email" },
  email_exists: { message: "There is already an account with that email. Sign in instead.", field: "email" },
  weak_password: { message: "Choose a longer password, at least 8 characters.", field: "password" },
  email_address_invalid: { message: "Check the email address. It does not look complete.", field: "email" },
  over_email_send_rate_limit: { message: "We have already sent a few emails to this address. Wait a few minutes, then try again." },
  over_request_rate_limit: { message: "Too many tries in a short time. Wait a few minutes, then try again." },
  signup_disabled: { message: "New accounts are closed at the moment." },
  user_banned: { message: "This account has been closed." },
};

export function authMessage(error: AuthError): { message: string; field?: "email" | "password" } {
  const known = MESSAGES[error.code ?? ""];
  if (known) return known;
  reportError(error, "auth", { code: error.code ?? "none" });
  return { message: "Signing in did not work just now. Please try again in a moment." };
}
