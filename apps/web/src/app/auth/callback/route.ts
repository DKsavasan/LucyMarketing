import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { publicEnv } from "@/env.ts";
import { safeNext } from "@/lib/paths.ts";
import { routes } from "@/lib/routes.ts";
import { NEXT_COOKIE } from "@/server/auth.ts";
import { userDb } from "@/server/db.ts";

/** Google and emailed links come back here with a one-time code. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const { searchParams } = request.nextUrl;
  // Behind the tunnel the request itself only knows this Mac's own address
  const origin = publicEnv().NEXT_PUBLIC_APP_URL;
  const jar = await cookies();
  const next = safeNext(jar.get(NEXT_COOKIE)?.value);
  jar.delete(NEXT_COOKIE);
  const auth = (await userDb()).auth;
  const code = searchParams.get("code");
  const token = searchParams.get("token_hash");
  const type = searchParams.get("type");
  const back = (problem: string) => NextResponse.redirect(new URL(`${routes.signIn}?problem=${problem}`, origin));

  if (code) {
    const { error } = await auth.exchangeCodeForSession(code);
    return error ? back("link") : NextResponse.redirect(new URL(next, origin));
  }
  if (token && (type === "email" || type === "magiclink" || type === "signup" || type === "recovery" || type === "invite" || type === "email_change")) {
    const { error } = await auth.verifyOtp({ type, token_hash: token });
    return error ? back("link") : NextResponse.redirect(new URL(next, origin));
  }
  return back(searchParams.get("error") === "access_denied" && !searchParams.get("error_code") ? "cancelled" : "link");
}
