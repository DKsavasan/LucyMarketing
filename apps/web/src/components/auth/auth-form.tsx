"use client";
import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import { EyeIcon } from "@phosphor-icons/react/dist/ssr/Eye";
import { EyeSlashIcon } from "@phosphor-icons/react/dist/ssr/EyeSlash";
import { Button, Field, Input } from "@marketone/ui";
import { sendLink, signIn, signUp } from "@/app/(auth)/actions.ts";
import type { AuthState } from "@/app/(auth)/state.ts";
import { encodeLocale, LOCALE_COOKIE } from "@/lib/locale.ts";
import { INVITE_ONLY, PRODUCT_NAME } from "@/lib/product.ts";
import { routes } from "@/lib/routes.ts";
import { browserDb } from "@/lib/supabase-browser.ts";

const PROBLEMS: Record<string, string> = {
  link: "That link has expired, was already used, or a newer one replaced it. If you were setting up a new account, try your password first. Otherwise ask for a new link below.",
  browser: "That link was opened in a different browser from the one that asked for it. If it was to confirm a new account, your email is confirmed now, so sign in with your password. Otherwise ask for a new link here and open it in this browser.",
  invite: INVITE_ONLY,
  cancelled: "Google sign-in was cancelled. You can try again or use your email.",
};

export interface AuthFormProps { mode: "signin" | "signup"; next: string; google: boolean; problem?: string; /** Opened from an invite link, which works for this address only. */ invite?: { token: string; email: string; workspace: string | null } }

export function AuthForm({ mode, next, google, problem, invite }: AuthFormProps) {
  const [state, submit, busy] = useActionState<AuthState, FormData>(mode === "signin" ? signIn : signUp, {});
  const [linkState, submitLink, linkBusy] = useActionState<AuthState, FormData>(sendLink, {});
  const [email, setEmail] = useState(invite?.email ?? "");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [dismissed, setDismissed] = useState<AuthState | null>(null);
  const [resent, setResent] = useState(false);
  // Two forms of help can fail on this page; only the message of the last one tried is shown
  const [tried, setTried] = useState<"form" | "link" | null>(null);

  // The first workspace starts with this browser's time zone, country and currency
  useEffect(() => {
    const value = encodeLocale({ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, language: navigator.language });
    document.cookie = `${LOCALE_COOKIE}=${value}; path=/; max-age=2592000; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
  }, []);

  const hidden = <><input type="hidden" name="next" value={next} />{invite && <input type="hidden" name="invite" value={invite.token} />}</>;
  const latest = tried === "link" ? linkState : state;
  const sent = latest === dismissed ? undefined : latest.sent;
  if (sent) {
    const to = <strong className="break-words text-ink">{latest.email}</strong>;
    return (
      <div>
        <div role="status">
          <h1 className="type-title">Check your email</h1>
          <p className="mt-3 text-ink-2">
            {sent === "link" ? <>If {to} can sign in here, a link is on its way.</> : <>We sent a link to finish setting up your account to {to}.</>} Open it in this browser. It works once and lasts an hour.
          </p>
        </div>
        <p className="mt-4 text-ink-2">
          Nothing there after a few minutes? Look in your spam folder and check that the address is right, then send it again. Only the newest link works.
          {sent === "link" ? ` ${PRODUCT_NAME} is invite-only, so an address without an account gets no email.` : " If you already have an account with this address, no email comes. Sign in instead."}
        </p>
        <form className="mt-6 flex flex-wrap gap-2" action={tried === "link" ? submitLink : submit}>
          {hidden}
          <input type="hidden" name="email" value={email} /><input type="hidden" name="password" value={password} />
          <Button type="submit" loading={busy || linkBusy} loadingLabel="Sending" onClick={() => setResent(true)}>Send it again</Button>
          <Button variant="ghost" onClick={() => { setDismissed(latest); setResent(false); }}>Use another way</Button>
        </form>
        {resent && !busy && !linkBusy && <p role="status" className="type-note mt-3 text-ink-2">Sent again.</p>}
      </div>
    );
  }

  const failed = tried ? latest.error : problem && PROBLEMS[problem] ? { message: PROBLEMS[problem], field: undefined } : undefined;
  const error = busy || linkBusy ? undefined : failed;
  const other = `${mode === "signin" ? routes.signUp : routes.signIn}${next === routes.results ? "" : `?next=${encodeURIComponent(next)}`}`;
  return (
    <div>
      <h1 className="type-title">{invite?.workspace ? `Join ${invite.workspace}` : mode === "signin" ? "Sign in" : "Create your account"}</h1>
      {invite?.workspace && <p className="mt-2 text-ink-2">{mode === "signin" ? "You already have an account with this address. Sign in to open the workspace." : "Choose a password to open the workspace."}</p>}
      {mode === "signup" && !invite?.workspace && <p className="mt-2 text-ink-2">Next, paste your website or say what you do. That is all it takes to start.</p>}

      {google && <GoogleButton next={next} />}

      <form action={submit} noValidate className="mt-7 flex flex-col gap-4">
        {hidden}
        <Field label="Email" hint={invite ? "The invite works for this address only." : undefined} error={error?.field === "email" ? error.message : undefined}>
          <Input size="lg" name="email" type="email" autoComplete="email" inputMode="email" required readOnly={!!invite} value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password" hint={mode === "signup" ? "At least 8 characters." : undefined} error={error?.field === "password" ? error.message : undefined}>
          <Input
            size="lg" name="password" type={visible ? "text" : "password"} autoComplete={mode === "signin" ? "current-password" : "new-password"} required value={password} onChange={(e) => setPassword(e.target.value)}
            after={<button type="button" aria-label={visible ? "Hide the password" : "Show the password"} aria-pressed={visible} onClick={() => setVisible(!visible)} className="-mr-1.5 flex size-8 items-center justify-center rounded-chip text-[19px] hover:text-ink">{visible ? <EyeSlashIcon /> : <EyeIcon />}</button>}
          />
        </Field>
        {error && !error.field && <p role="alert" className="type-note rounded-control bg-bad-soft px-3 py-2.5 text-bad-ink">{error.message}</p>}
        <Button type="submit" variant="primary" size="lg" block className="mt-1" loading={busy} loadingLabel={mode === "signin" ? "Signing in" : "Creating your account"} onClick={() => setTried("form")}>{mode === "signin" ? "Sign in" : "Create account"}</Button>
        <Button type="submit" variant="ghost" block formAction={submitLink} loading={linkBusy} loadingLabel="Sending the link" onClick={() => setTried("link")}>Email me a link instead</Button>
      </form>

      {!invite && <p className="mt-8 text-ink-2">
        {mode === "signin" ? `New to ${PRODUCT_NAME}? ` : "Already have an account? "}
        <Link className="font-[600] text-accent-ink underline underline-offset-4" href={other}>{mode === "signin" ? "Create an account" : "Sign in"}</Link>
      </p>}
    </div>
  );
}

function GoogleButton({ next }: { next: string }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const go = async () => {
    setBusy(true);
    document.cookie = `mo_next=${encodeURIComponent(next)}; path=/; max-age=3600; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
    const { error } = await browserDb().auth.signInWithOAuth({ provider: "google", options: { redirectTo: `${location.origin}/auth/callback` } });
    if (error) { setBusy(false); setFailed(true); }
  };
  return (
    <div className="mt-7">
      <Button size="lg" block loading={busy} loadingLabel="Opening Google" onClick={go} icon={<GoogleMark />}>Continue with Google</Button>
      {failed && <p role="alert" className="type-note mt-2 text-bad-ink">Google sign-in did not open. Use your email instead.</p>}
      <p className="type-note mt-6 flex items-center gap-3 text-ink-3 before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">or with your email</p>
    </div>
  );
}

const GoogleMark = () => (
  <svg aria-hidden viewBox="0 0 18 18" className="size-[18px]">
    <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62Z" /><path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.91-2.26c-.81.54-1.84.86-3.05.86-2.34 0-4.33-1.58-5.04-3.71H.96v2.33A9 9 0 0 0 9 18Z" /><path fill="#FBBC05" d="M3.96 10.71a5.41 5.41 0 0 1 0-3.42V4.96H.96a9 9 0 0 0 0 8.08l3-2.33Z" /><path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.59A9 9 0 0 0 .96 4.96l3 2.33C4.67 5.16 6.66 3.58 9 3.58Z" />
  </svg>
);
