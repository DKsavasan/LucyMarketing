import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { createServiceDb, type Database, type Db } from "@marketone/core/db";
import { publicEnv, serverEnv } from "@/env.ts";

export { must, ok } from "@marketone/core/db";

let service: Db | undefined;
/** Service role: full access. Only after an access check, or inside a background job. */
export function serviceDb(): Db {
  if (!service) {
    const env = serverEnv();
    service = createServiceDb(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);
  }
  return service;
}

/** The signed-in user's client; row-level security applies. One per request, never shared. */
export async function userDb(): Promise<Db> {
  const env = publicEnv();
  const store = await cookies();
  return createServerClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        // Pages cannot write cookies while rendering; proxy.ts has already refreshed the session by then
        try { for (const { name, value, options } of list) store.set(name, value, options); } catch { /* rendering */ }
      },
    },
  });
}
