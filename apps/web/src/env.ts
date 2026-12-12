import { z } from "zod";
import { AdsMode } from "@marketone/core";

/** This Supabase project runs another live app. Nothing here may ever connect to it. */
const FORBIDDEN_PROJECT_REF = "rgnennjfrgrdohzobnts";

const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const optional = z.preprocess(blank, z.string().trim().optional());
const withDefault = (value: string) => z.preprocess(blank, z.string().trim().default(value));
const supabaseUrl = z.preprocess(blank, z.url({ error: "must be a web address" }).refine((u) => !u.includes(FORBIDDEN_PROJECT_REF), { error: "points at a Supabase project that belongs to another app" }));
const key = z.preprocess(blank, z.string({ error: "is missing" }).min(20, { error: "is too short to be a key" }));

const PublicEnv = z.object({
  NEXT_PUBLIC_SUPABASE_URL: supabaseUrl,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: key,
  NEXT_PUBLIC_APP_URL: z.preprocess(blank, z.url().default("http://localhost:3200")),
  NEXT_PUBLIC_SENTRY_DSN: optional,
});
export type PublicEnv = z.infer<typeof PublicEnv>;

const VENDORS = ["llm", "fal", "firecrawl", "pano", "memory", "brox"] as const;
const ServerEnv = PublicEnv.extend({
  SUPABASE_SERVICE_ROLE_KEY: key,
  SUPABASE_DB_URL: optional,
  INNGEST_EVENT_KEY: optional, INNGEST_SIGNING_KEY: optional, INNGEST_DEV: optional,
  LLM_PROVIDER: withDefault("anthropic"),
  ANTHROPIC_API_KEY: optional, OPENAI_API_KEY: optional, GOOGLE_GENERATIVE_AI_API_KEY: optional, FAL_KEY: optional, FIRECRAWL_API_KEY: optional, FIRECRAWL_WEBHOOK_SECRET: optional, PANO_API_KEY: optional,
  MEMORY_SERVICE_URL: withDefault("http://127.0.0.1:8790"), MEMORY_SERVICE_TOKEN: withDefault(""),
  BROX_MCP_URL: withDefault("http://127.0.0.1:8791/mcp"), BROX_MCP_TOKEN: withDefault(""),
  ADS_MODE: z.preprocess(blank, AdsMode.default("demo")),
  RESEND_API_KEY: optional, RESEND_FROM: optional, SENTRY_DSN: optional,
  ADMIN_EMAILS: z.preprocess(blank, z.string().default("")).transform((s) => s.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean)),
  INTEGRATION_DOUBLES: z.preprocess(blank, z.string().default("")).transform((s, ctx): boolean | (typeof VENDORS)[number][] => {
    if (s === "" || s === "0" || s === "false") return false;
    if (s === "1" || s === "true") return true;
    const names = s.split(",").map((n) => n.trim());
    const known = names.filter((n): n is (typeof VENDORS)[number] => (VENDORS as readonly string[]).includes(n));
    if (known.length !== names.length) ctx.addIssue({ code: "custom", message: `may only list ${VENDORS.join(", ")}` });
    return known;
  }),
}).superRefine((env, ctx) => {
  if (env.SUPABASE_DB_URL?.includes(FORBIDDEN_PROJECT_REF)) ctx.addIssue({ code: "custom", path: ["SUPABASE_DB_URL"], message: "points at a Supabase project that belongs to another app" });
});
export type ServerEnv = z.infer<typeof ServerEnv>;

function read<S extends z.ZodType>(schema: S, source: Record<string, string | undefined>): z.infer<S> {
  const r = schema.safeParse(source);
  if (r.success) return r.data;
  // Names and reasons only: a value could be a secret
  const lines = r.error.issues.map((i) => `  ${i.path.join(".") || "environment"} ${i.message}`);
  throw new Error(`Lucy cannot start. Check these settings:\n${lines.join("\n")}`);
}

export function parseServerEnv(source: Record<string, string | undefined>): ServerEnv {
  const env = read(ServerEnv, source);
  if (env.INTEGRATION_DOUBLES && source.VERCEL_ENV === "production") throw new Error("Lucy cannot start. INTEGRATION_DOUBLES is for development only");
  return env;
}
export const parsePublicEnv = (source: Record<string, string | undefined>): PublicEnv => read(PublicEnv, source);

let server: ServerEnv | undefined;
/** Server only: the browser never receives these names. */
export function serverEnv(): ServerEnv {
  if (typeof window !== "undefined") throw new Error("serverEnv is not available in the browser");
  return (server ??= parseServerEnv(process.env));
}

let pub: PublicEnv | undefined;
/** Each name is written out in full so the build can put its value into the browser bundle. */
export function publicEnv(): PublicEnv {
  return (pub ??= parsePublicEnv({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN,
  }));
}
