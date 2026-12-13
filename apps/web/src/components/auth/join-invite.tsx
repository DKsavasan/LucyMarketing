"use client";
import Link from "next/link";
import { useActionState, type ReactNode } from "react";
import { Button } from "@marketone/ui";
import { joinWorkspace } from "@/app/(auth)/actions.ts";
import type { JoinState } from "@/app/(auth)/state.ts";
import { INVITE_GONE, PRODUCT_NAME } from "@/lib/product.ts";
import { routes } from "@/lib/routes.ts";

const link = "font-[600] text-accent-ink underline underline-offset-4";
const Screen = ({ title, children }: { title: string; children: ReactNode }) => <div><h1 className="type-title">{title}</h1>{children}</div>;

/** Signed in with the invited address: one press and they are in. */
export function JoinInvite({ token, workspace, email }: { token: string; workspace: string; email: string }) {
  const [state, submit, busy] = useActionState<JoinState, FormData>(joinWorkspace, {});
  return (
    <Screen title={`Join ${workspace}`}>
      <p className="mt-3 break-words text-ink-2">You are signed in as {email}. You can switch between your workspaces in Settings.</p>
      <form action={submit} className="mt-6"><input type="hidden" name="invite" value={token} /><Button type="submit" variant="primary" size="lg" block loading={busy} loadingLabel="Joining">Join</Button></form>
      {state.error && !busy && <p role="alert" className="type-note mt-4 rounded-control bg-bad-soft px-3 py-2.5 text-bad-ink">{state.error}</p>}
      <p className="mt-8 text-ink-2"><Link className={link} href={routes.results}>Not now</Link></p>
    </Screen>
  );
}

export function OtherAccount({ invited, current }: { invited: string; current: string }) {
  return (
    <Screen title="This invite is for another address">
      <p className="mt-3 break-words text-ink-2">It was made for <strong className="text-ink">{invited}</strong>, and you are signed in as {current}. Sign out, then open the invite link again.</p>
      <form action="/auth/signout" method="post" className="mt-6"><Button type="submit" variant="primary" size="lg" block>Sign out</Button></form>
      <p className="mt-8 text-ink-2"><Link className={link} href={routes.results}>Stay signed in</Link></p>
    </Screen>
  );
}

export function InviteGone({ signedIn }: { signedIn: boolean }) {
  return (
    <Screen title="This invite does not work any more">
      <p className="mt-3 text-ink-2">{INVITE_GONE.replace("This invite does not work any more. ", "")}{signedIn ? "" : " If you have already used it, your account is ready and you can sign in."}</p>
      <p className="mt-6"><Link className={link} href={signedIn ? routes.results : routes.signIn}>{signedIn ? `Open ${PRODUCT_NAME}` : "Sign in"}</Link></p>
    </Screen>
  );
}
