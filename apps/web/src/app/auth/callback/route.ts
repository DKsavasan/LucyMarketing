import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import type { User } from "@supabase/supabase-js";
import { publicEnv } from "@/env.ts";
import { safeNext } from "@/lib/paths.ts";
import { routes } from "@/lib/routes.ts";
import { WORKSPACE_COOKIE } from "@/server/access.ts";
import { awayCookie, INVITE_COOKIE, NEXT_COOKIE, openPassword, PASSWORD_COOKIE } from "@/server/auth.ts";
import { userDb } from "@/server/db.ts";
import { acceptInvite, mayStay, refusedNewAccount } from "@/server/invites.ts";
import { reportError } from "@/server/report.ts";

/** Google and emailed links come back here with a one-time code. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const { searchParams } = request.nextUrl;
  // Behind the tunnel the request itself only knows this Mac's own address
  const origin = publicEnv().NEXT_PUBLIC_APP_URL;
  const auth = (await userDb()).auth;
  const code = searchParams.get("code");
  const token = searchParams.get("token_hash");
  const type = searchParams.get("type");
  const to = (path: string) => NextResponse.redirect(new URL(path, origin));
  // What was remembered for this visit stays after a link that failed, so the next link still leads to the right place
  const back = (problem: string) => to(`${routes.signIn}?problem=${problem}`);

  if (code) {
    const { data, error } = await auth.exchangeCodeForSession(code);
    if (error) return back(error.code === "pkce_code_verifier_not_found" ? "browser" : "link");
    return to(await enter(data.user));
  }
  if (token && (type === "email" || type === "magiclink" || type === "signup" || type === "recovery" || type === "invite" || type === "email_change")) {
    const { data, error } = await auth.verifyOtp({ type, token_hash: token });
    return error || !data.user ? back("link") : to(await enter(data.user));
  }
  if (refusedNewAccount(searchParams)) return back("invite");
  return back(searchParams.get("error") === "access_denied" && !searchParams.get("error_code") ? "cancelled" : "link");
}

/** The address is proved and the person is signed in. Finishes what they started before they left, and says where they go. */
async function enter(user: User): Promise<string> {
  const jar = await cookies(), next = safeNext(jar.get(NEXT_COOKIE)?.value), invite = jar.get(INVITE_COOKIE)?.value, password = openPassword(jar.get(PASSWORD_COOKIE)?.value, user.email ?? "");
  for (const name of [NEXT_COOKIE, INVITE_COOKIE, PASSWORD_COOKIE]) jar.delete(name);
  const auth = (await userDb()).auth;
  if (!(await mayStay(user))) {
    await auth.signOut({ scope: "local" });
    return `${routes.signIn}?problem=invite`;
  }
  if (password) {
    const { error } = await auth.updateUser({ password });
    // They are in, and can ask for a link next time
    if (error && error.code !== "same_password") reportError(error, "set chosen password");
  }
  const workspaceId = invite ? await acceptInvite(user.id, invite) : null;
  if (workspaceId) jar.set(WORKSPACE_COOKIE, workspaceId, { ...awayCookie(), maxAge: 365 * 86_400 });
  return workspaceId ? routes.results : next;
}
