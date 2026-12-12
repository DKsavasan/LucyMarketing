import { z } from "zod";

/** This Supabase project runs another live app. Nothing here may ever connect to it. */
const FORBIDDEN_PROJECT_REF = "rgnennjfrgrdohzobnts";
const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const optional = z.preprocess(blank, z.string().trim().optional());
const needed = z.preprocess(blank, z.string({ error: "is missing" }).trim());
const number = (fallback: number, min: number, max: number) => z.preprocess(blank, z.coerce.number().int().min(min).max(max).default(fallback));

const Env = z.object({
  BROX_MCP_TOKEN: needed,
  BROX_MCP_HOST: z.preprocess(blank, z.string().default("127.0.0.1")),
  BROX_MCP_PORT: number(8791, 0, 65_535),
  BROX_CONCURRENCY: number(12, 1, 100),
  BROX_MAX_STUDIES: number(4, 1, 50),
  NEXT_PUBLIC_SUPABASE_URL: z.preprocess(blank, z.url({ error: "must be a web address" }).refine((u) => !u.includes(FORBIDDEN_PROJECT_REF), { error: "points at a Supabase project that belongs to another app" })),
  SUPABASE_SERVICE_ROLE_KEY: needed,
  LLM_PROVIDER: z.preprocess(blank, z.string().default("anthropic")),
  ANTHROPIC_API_KEY: optional, OPENAI_API_KEY: optional, GOOGLE_GENERATIVE_AI_API_KEY: optional,
  INTEGRATION_DOUBLES: z.preprocess(blank, z.string().default("")).transform((s) => ["1", "true"].includes(s) || s.split(",").map((n) => n.trim()).includes("llm")),
});
export type Env = z.infer<typeof Env>;

/** Reports what is wrong by name only, because a value could be a secret. */
export function readEnv(source: Record<string, string | undefined> = process.env): Env {
  const r = Env.safeParse(source);
  if (r.success) return r.data;
  throw new Error(`The demo Brox server cannot start:\n${r.error.issues.map((i) => `  ${i.path.join(".")} ${i.message}`).join("\n")}`);
}
