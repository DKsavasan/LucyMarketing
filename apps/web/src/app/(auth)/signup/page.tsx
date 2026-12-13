import type { Metadata } from "next";
import { AuthForm } from "@/components/auth/auth-form.tsx";
import { InviteGone, JoinInvite, OtherAccount } from "@/components/auth/join-invite.tsx";
import { safeNext } from "@/lib/paths.ts";
import { currentUser } from "@/server/access.ts";
import { googleEnabled } from "@/server/auth.ts";
import { readInvite } from "@/server/invites.ts";

export const metadata: Metadata = { title: "Create your account" };

export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ next?: string | string[]; invite?: string | string[] }> }) {
  const query = await searchParams, next = safeNext([query.next].flat()[0]), token = [query.invite].flat()[0];
  if (token === undefined) return <AuthForm mode="signup" next={next} google={await googleEnabled()} />;
  const [invite, user] = await Promise.all([readInvite(token), currentUser()]);
  if (!invite) return <InviteGone signedIn={user !== null} />;
  if (user && user.email.toLowerCase() !== invite.email) return <OtherAccount invited={invite.email} current={user.email} />;
  if (user) return invite.workspace ? <JoinInvite token={token} workspace={invite.workspace} email={user.email} /> : <InviteGone signedIn />;
  // Google does not carry the invite back for someone who already has an account
  return <AuthForm mode={invite.hasAccount ? "signin" : "signup"} next={next} google={!invite.hasAccount && (await googleEnabled())} invite={{ token, email: invite.email, workspace: invite.workspace }} />;
}
