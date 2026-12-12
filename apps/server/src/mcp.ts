// Public MCP endpoint (Streamable HTTP, stateless) so other people's agents can use NIBIRU data:
// schedule, places, knowledge base, incident reports. Same tools/implementations as the visitor chat
// (src/agent/tools.ts), minus show_on_map, which only makes sense inside our own map UI.
//
// Connect: POST {site}/api/mcp (proxied by Next like the rest of /api), or {server}/mcp directly.
// Auth:    if MCP_TOKEN is set, clients must send `Authorization: Bearer <MCP_TOKEN>`.
import { randomUUID } from "node:crypto";
import { Router, type Request, type Response } from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { defs, runTool, type ToolContext, type ToolName } from "./agent/tools.ts";
import { env } from "./env.ts";

const EXPOSED: ToolName[] = ["search_events", "whats_on_now", "get_poi", "find_nearest", "search_pois", "search_kb", "report_incident"];

const INSTRUCTIONS = `NIBIRU Festival 2026 (Romania) visitor data. Content is mostly Romanian; times are Europe/Bucharest.
Coordinates are image pixels {x, y} on the official festival map (3840x2016, origin top-left); there is no GPS.
find_nearest needs x,y (MCP clients have no "user position"). Never state a set time that is not in a tool result.
The schedule is mock data for the demo. report_incident files a real report to festival staff: use it only when the visitor asks for help or reports a problem.`;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;

function buildServer(clientId: string): McpServer {
  const server = new McpServer({ name: "nibiru-festival", version: "1.0.0" }, { instructions: INSTRUCTIONS });
  // No browser map behind an MCP call: map/incident UI events are dropped.
  const ctx: ToolContext = { sessionId: clientId, user: null, emitMap: () => {}, emitIncident: () => {} };

  for (const name of EXPOSED) {
    const def = defs[name];
    server.registerTool(
      name,
      {
        description: def.description,
        inputSchema: def.schema,
        annotations: name === "report_incident" ? { readOnlyHint: false, destructiveHint: false, openWorldHint: false } : READ_ONLY,
      },
      async (args: unknown) => {
        const r = await runTool(name, args, ctx);
        return { content: [{ type: "text" as const, text: r.content }], isError: r.isError };
      },
    );
  }
  return server;
}

function authorized(req: Request): boolean {
  if (!env.mcpToken) return true;
  return req.headers.authorization === `Bearer ${env.mcpToken}`;
}

export const mcpRouter = Router();

mcpRouter.post("/mcp", async (req: Request, res: Response) => {
  if (!authorized(req)) return void res.status(401).json({ jsonrpc: "2.0", error: { code: -32001, message: "Unauthorized" }, id: null });
  // Stateless: a fresh server + transport per request (no session to keep in memory).
  const clientId = `mcp:${randomUUID().slice(0, 8)}`;
  const server = buildServer(clientId);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on("close", () => {
    void transport.close();
    void server.close();
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error("[mcp]", err);
    if (!res.headersSent) res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal error" }, id: null });
  }
});

// Stateless server: no SSE stream to resume and no session to delete.
const notAllowed = (_req: Request, res: Response) =>
  void res.status(405).set("Allow", "POST").json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed" }, id: null });
mcpRouter.get("/mcp", notAllowed);
mcpRouter.delete("/mcp", notAllowed);
