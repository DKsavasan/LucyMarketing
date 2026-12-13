import { createRouteHandler } from "@fal-ai/server-proxy/nextjs";
import type { NextRequest } from "next/server";
import { serverEnv } from "@/env.ts";
import { currentUser, isAdmin } from "@/server/access.ts";
import { rateLimit } from "@/server/limits.ts";

/**
 * Uploads only, and only for the people who run the site: no page uses this, and the files land in their fal account unchecked.
 * Pictures from everyone else go through /api/media. Making images or video always goes through a background job, where cost and caps are checked.
 */
const UPLOADS = ["initiate", "initiate-multipart", "complete-multipart"].map((step) => `rest.fal.ai/storage/upload/${step}\\?storage_type=fal-cdn-v3`);

const handlers = createRouteHandler({
  allowedUrlPatterns: UPLOADS, serviceHosts: [], allowedEndpoints: ["storage/upload/*"], allowUnauthorizedRequests: false,
  isAuthenticated: async () => true,
  resolveFalAuth: async () => { const key = serverEnv().FAL_KEY; return key ? `Key ${key}` : undefined; },
});

async function forSignedIn(request: NextRequest, handle: (r: NextRequest) => Promise<Response>): Promise<Response> {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sign in to upload files." }, { status: 401 });
  if (!isAdmin(user.email)) return Response.json({ error: "That could not be found." }, { status: 404 });
  const limit = await rateLimit(`fal-upload:${user.id}`, 60, 600);
  if (!limit.allowed) return Response.json({ error: "Too many uploads in a short time. Try again in a few minutes." }, { status: 429, headers: { "retry-after": String(limit.retryAfter) } });
  return handle(request);
}
export const POST = (request: NextRequest) => forSignedIn(request, handlers.POST);
export const PUT = (request: NextRequest) => forSignedIn(request, handlers.PUT);
