import { createHash, timingSafeEqual } from "node:crypto";
import { createServer, type Server, type ServerResponse } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { buildMcpServer } from "./mcp.ts";
import type { BroxService } from "./service.ts";
import type { Log } from "./types.ts";

/** Round 2 may carry the finished pictures inside the request. */
const MAX_BODY = 48 * 1024 * 1024;

const digest = (text: string) => createHash("sha256").update(text).digest();
/** Hashing first makes both sides the same length, so neither the length nor the first wrong letter shows in the timing. */
export function tokenMatches(header: string | undefined, token: string): boolean {
  const given = /^Bearer\s+(\S+)\s*$/i.exec(header ?? "")?.[1] ?? "";
  return timingSafeEqual(digest(given), digest(token)) && given.length > 0;
}

export function createHttpServer(o: { service: BroxService; token: string; log: Log }): Server {
  if (!o.token) throw new Error("BROX_MCP_TOKEN is not set");
  const json = (res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => { res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", ...headers }).end(JSON.stringify(body)); };
  const refuse = (res: ServerResponse, status: number, message: string, headers?: Record<string, string>) => json(res, status, { jsonrpc: "2.0", error: { code: -32000, message }, id: null }, headers);

  return createServer(async (req, res) => {
    const path = (req.url ?? "/").split("?")[0];
    try {
      if (path === "/health" && (req.method === "GET" || req.method === "HEAD")) {
        const health = await o.service.health();
        return json(res, health.ok ? 200 : 503, { ...health, service: "brox-demo", source: "simulated" });
      }
      if (path !== "/mcp") return json(res, 404, { error: "Not found" });
      if (!tokenMatches(req.headers.authorization, o.token)) return refuse(res, 401, "Unauthorized: a valid bearer token is needed", { "www-authenticate": "Bearer" });
      // Stateless: every request stands alone, so a restart never breaks a client that is already connected.
      if (req.method !== "POST") return refuse(res, 405, "Method not allowed", { allow: "POST" });
      const server = buildMcpServer(o.service, o.log);
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true, maxRequestBodySize: MAX_BODY });
      res.on("close", () => { void transport.close(); void server.close(); });
      await server.connect(transport);
      await transport.handleRequest(req, res);
    } catch (e) {
      o.log("request_failed", { reason: e instanceof Error ? e.message : String(e) });
      if (!res.headersSent) refuse(res, 500, "Internal server error"); else res.end();
    }
  });
}
