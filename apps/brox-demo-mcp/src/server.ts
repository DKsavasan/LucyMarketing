import { createServiceDb } from "@marketone/core/db";
import { createDeps } from "./deps.ts";
import { readEnv } from "./env.ts";
import { createHttpServer } from "./http.ts";
import { createImageLoader } from "./images.ts";
import { createLlmFor } from "./llm.ts";
import { createBroxService } from "./service.ts";
import { asBroxDb, createStore } from "./store.ts";
import type { Log } from "./types.ts";

const log: Log = (event, detail = {}) => console.log(JSON.stringify({ at: new Date().toISOString(), service: "brox-demo", event, ...detail }));

try {
  const env = readEnv();
  const db = createServiceDb(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);
  const service = createBroxService({
    store: createStore(asBroxDb(db)), llm: createLlmFor(env, createDeps(db, log)), images: createImageLoader({ storageUrl: env.NEXT_PUBLIC_SUPABASE_URL }), log,
    options: { concurrency: env.BROX_CONCURRENCY, maxStudies: env.BROX_MAX_STUDIES },
  });
  const http = createHttpServer({ service, token: env.BROX_MCP_TOKEN, log });
  http.on("error", (e) => { log("cannot_listen", { reason: e.message }); process.exit(1); });
  http.listen(env.BROX_MCP_PORT, env.BROX_MCP_HOST, () => {
    const at = http.address();
    log("listening", { host: env.BROX_MCP_HOST, port: typeof at === "object" && at ? at.port : env.BROX_MCP_PORT, doubles: env.INTEGRATION_DOUBLES });
    service.start();
  });
  let closing = false;
  const close = async (signal: string) => {
    if (closing) return;
    closing = true;
    log("stopping", { signal });
    http.close();
    await Promise.race([service.stop().catch(() => undefined), new Promise((r) => setTimeout(r, 3_000))]);
    process.exit(0);
  };
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => void close(signal));
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}
