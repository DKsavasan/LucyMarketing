import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { publicEnv } from "@/env.ts";
import { contentSecurityPolicy } from "@/lib/csp.ts";
import { PATHNAME_HEADER, isAppPath, isAuthPage, signInFor } from "@/lib/paths.ts";
import { routes } from "@/lib/routes.ts";

/** Runs before every page: keeps the session fresh, sends signed-out people to sign in, and sets the content security policy. */
export async function proxy(request: NextRequest): Promise<NextResponse> {
  const env = publicEnv();
  const { pathname, search } = request.nextUrl;
  const nonce = btoa(crypto.randomUUID());
  const csp = contentSecurityPolicy({ nonce, supabaseUrl: env.NEXT_PUBLIC_SUPABASE_URL, sentryDsn: env.NEXT_PUBLIC_SENTRY_DSN, dev: process.env.NODE_ENV === "development" });

  const proceed = () => {
    const headers = new Headers(request.headers);
    headers.set(PATHNAME_HEADER, pathname);
    headers.set("x-nonce", nonce);
    headers.set("content-security-policy", csp);
    return NextResponse.next({ request: { headers } });
  };
  let response = proceed();
  const cookies: { name: string; value: string; options: Parameters<typeof response.cookies.set>[2] }[] = [];
  let cacheHeaders: Record<string, string> = {};

  const supabase = createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list, headers) => {
        for (const c of list) { request.cookies.set(c.name, c.value); cookies.push(c); }
        cacheHeaders = { ...cacheHeaders, ...headers };
        response = proceed();
      },
    },
  });
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims.sub);

  if (!signedIn && isAppPath(pathname)) response = NextResponse.redirect(new URL(signInFor(pathname + search), request.url));
  // An invite can also be for someone who already has an account, so that page decides for itself
  else if (signedIn && isAuthPage(pathname) && !(pathname === routes.signUp && request.nextUrl.searchParams.has("invite"))) response = NextResponse.redirect(new URL(routes.results, request.url));

  for (const { name, value, options } of cookies) response.cookies.set(name, value, options);
  for (const [k, v] of Object.entries(cacheHeaders)) response.headers.set(k, v);
  response.headers.set("content-security-policy", csp);
  return response;
}

/** API routes check access themselves and webhooks carry no session; files with an extension need neither. */
export const config = { matcher: ["/((?!api/|_next/static|_next/image|monitoring|.*\\.(?:svg|png|jpg|jpeg|webp|ico|woff2|txt|xml|webmanifest)$).*)"] };
