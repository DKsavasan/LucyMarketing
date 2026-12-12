import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";

export interface FakeTool { name: string; description: string; inputSchema: Record<string, unknown>; annotations?: Record<string, boolean>; run(args: Record<string, unknown>): unknown }
type Reply = { content?: { type: "text"; text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean };

/** A real MCP server on a free local port. A tool's answer is sent as given when it already looks like a tool result, otherwise as JSON text. */
export async function startMcp(token: string, tools: () => FakeTool[]) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const seen = { lists: 0 };
  const http = createServer(async (req, res) => {
    if (req.headers.authorization !== `Bearer ${token}`) { res.writeHead(401).end("no"); return; }
    const server = new Server({ name: "fake", version: "1" }, { capabilities: { tools: {} } });
    server.setRequestHandler(ListToolsRequestSchema, () => { seen.lists++; return { tools: tools().map(({ run: _run, ...t }) => t) as never }; });
    server.setRequestHandler(CallToolRequestSchema, async (r) => {
      const args = r.params.arguments ?? {};
      calls.push({ name: r.params.name, args });
      const tool = tools().find((t) => t.name === r.params.name);
      if (!tool) return { isError: true, content: [{ type: "text", text: `Unknown tool: ${r.params.name}` }] };
      const out = await tool.run(args) as Reply | string;
      if (typeof out === "object" && out !== null && ("content" in out || "structuredContent" in out)) return { content: [], ...out } as never;
      return { content: [{ type: "text", text: typeof out === "string" ? out : JSON.stringify(out) }] };
    });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => { void transport.close(); void server.close(); });
    await server.connect(transport);
    await transport.handleRequest(req as IncomingMessage, res);
  });
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${(http.address() as AddressInfo).port}/mcp`, calls, seen, stop: () => new Promise<void>((r) => { http.closeAllConnections(); http.close(() => r()); }) };
}
