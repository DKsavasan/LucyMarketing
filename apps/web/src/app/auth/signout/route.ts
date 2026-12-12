import { publicEnv } from "@/env.ts";
import { NextResponse, type NextRequest } from "next/server";
import { routes } from "@/lib/routes.ts";
import { WORKSPACE_COOKIE } from "@/server/access.ts";
import { userDb } from "@/server/db.ts";

/** POST only, and the session cookie is SameSite, so another site cannot sign someone out. Ends this browser's session. */
export async function POST(request: NextRequest): Promise<NextResponse> {
  await (await userDb()).auth.signOut({ scope: "local" });
  const response = NextResponse.redirect(new URL(routes.signIn, publicEnv().NEXT_PUBLIC_APP_URL), 303);
  response.cookies.delete(WORKSPACE_COOKIE);
  return response;
}
