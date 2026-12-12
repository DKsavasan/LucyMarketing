import { serve } from "inngest/next";
import { inngest } from "@/inngest/client.ts";
import { functions } from "@/inngest/functions/index.ts";

export const maxDuration = 300;
const jobs = serve({ client: inngest, functions });
type Handler = typeof jobs.GET;
// The local job server does not sign its calls. Anything that came through Cloudflare is from outside, and may never run a job
const insideOnly = (run: Handler): Handler => (async (...args: Parameters<Handler>) => {
  const { headers } = args[0] as Request;
  if (process.env.INNGEST_DEV && (headers.has("cf-ray") || headers.has("cf-connecting-ip"))) return new Response(null, { status: 404 });
  return run(...args);
}) as Handler;
export const GET = insideOnly(jobs.GET), POST = insideOnly(jobs.POST as Handler), PUT = insideOnly(jobs.PUT as Handler);
