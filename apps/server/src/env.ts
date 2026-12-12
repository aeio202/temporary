// Loads the repo-root .env (if present) using Node's built-in loader — no dotenv dependency.
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_PX_TO_M } from "../../../packages/shared/geo.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(here, "../../..");
export const DATA_DIR = path.join(REPO_ROOT, "data");

for (const f of [path.join(REPO_ROOT, ".env"), path.join(here, "..", ".env")]) {
  if (existsSync(f)) process.loadEnvFile(f);
}

const num = (v: string | undefined, d: number) => (v && !Number.isNaN(Number(v)) ? Number(v) : d);

export const env = {
  port: num(process.env.PORT, 8787),
  anthropicKey: process.env.ANTHROPIC_API_KEY || "",
  supabaseUrl: process.env.SUPABASE_URL || "",
  supabaseServiceKey: process.env.SUPABASE_SERVICE_ROLE_KEY || "",
  corsOrigins: (process.env.CORS_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean),
  // Unset -> demo night (Saturday 22:30). Set to empty string -> real time.
  demoClock: process.env.DEMO_CLOCK ?? "2026-07-18T22:30:00+03:00",
  pxToM: num(process.env.PX_TO_M, DEFAULT_PX_TO_M),
  signalIntervalSec: num(process.env.SIGNAL_INTERVAL_SEC, 30),
  signalWindowMin: num(process.env.SIGNAL_WINDOW_MIN, 5),
  // Optional bearer token for the public MCP endpoint (/mcp). Unset -> open (demo).
  mcpToken: process.env.MCP_TOKEN || "",
};

export const hasSupabase = Boolean(env.supabaseUrl && env.supabaseServiceKey && !env.supabaseUrl.includes("YOUR-PROJECT"));
export const hasAnthropic = Boolean(env.anthropicKey);
