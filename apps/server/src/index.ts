import express, { type NextFunction, type Request, type Response } from "express";
import { env, hasAnthropic, hasSupabase } from "./env.ts";
import { cache, reloadCache } from "./data.ts";
import { now, isDemoClock } from "./clock.ts";
import { ZodError } from "zod";
import { dataRouter } from "./routes/data.ts";
import { chatRouter } from "./routes/chat.ts";
import { staffRouter } from "./routes/staff.ts";
import { engineStatus, runSignals, startSignalEngine } from "./signals/engine.ts";
import { demoRouter } from "./routes/demo.ts";
import { staffChatRouter } from "./routes/staffchat.ts";
import { startStaffTicker } from "./staff/dispatch.ts";
import { mcpRouter } from "./mcp.ts";
import { camerasRouter } from "./routes/cameras.ts";

const app = express();
app.use(express.json({ limit: "2mb" }));

// Minimal CORS (web on Netlify, API on Railway). No extra dependency.
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && (env.corsOrigins.length === 0 || env.corsOrigins.includes(origin))) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
  }
  if (req.method === "OPTIONS") return void res.sendStatus(204);
  next();
});

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    supabase: hasSupabase,
    anthropic: hasAnthropic,
    data_source: cache.source,
    counts: { pois: cache.pois.length, zones: cache.zones.length, events: cache.events.length },
    now: now().toISOString(),
    demo_clock: isDemoClock(),
  });
});

app.get("/api/config", (_req, res) => {
  res.json({ px_to_m: env.pxToM });
});

app.use("/api", dataRouter);
app.use("/api", chatRouter);
app.use("/api", staffRouter);
app.use("/api", staffChatRouter);
app.use("/api", demoRouter);
// MCP for external agents (see src/mcp.ts). /api/mcp is the public URL: the web app only proxies /api/*.
app.use(mcpRouter);
app.use("/api", mcpRouter);
app.use("/api", camerasRouter);

app.post("/api/signals/run", async (_req, res) => void res.json(await runSignals()));
app.get("/api/signals/status", (_req, res) => void res.json(engineStatus()));

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof ZodError) return void res.status(400).json({ error: "invalid input", issues: err.issues });
  console.error("[api]", err);
  res.status(500).json({ error: err.message });
});

await reloadCache();
startSignalEngine();
startStaffTicker();
app.listen(env.port, () => {
  console.log(
    `[server] http://localhost:${env.port}  supabase=${hasSupabase} anthropic=${hasAnthropic} data=${cache.source} (${cache.pois.length} POIs)`,
  );
});
