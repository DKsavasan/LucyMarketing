import { createBrowserClient } from "@supabase/ssr";
import type { Database, Db } from "@marketone/core/db";
import { publicEnv } from "@/env.ts";

let client: Db | undefined;
/** The signed-in person's client in the browser: live updates and their own rows. Writes go through server actions. */
export function browserDb(): Db {
  const env = publicEnv();
  return (client ??= createBrowserClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY));
}
