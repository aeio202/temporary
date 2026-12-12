import path from "node:path";
import type { NextConfig } from "next";
import { loadEnvConfig } from "@next/env";

// Single .env at the repo root (shared with the server). npm workspace scripts run with cwd = apps/web.
const repoRoot = path.resolve(process.cwd(), "../..");
loadEnvConfig(repoRoot);

// Don't derive this from PORT: `next dev -p` sets PORT to Next's own port (it would proxy to itself).
const apiTarget = process.env.API_PROXY_TARGET || "http://localhost:8787";

const nextConfig: NextConfig = {
  // packages/shared lives outside apps/web
  turbopack: { root: repoRoot },
  outputFileTracingRoot: repoRoot,
  // Keep the SSE chat stream unbuffered when it goes through the /api rewrite.
  compress: false,
  agentRules: false,
  // Same-origin /api in dev (and when NEXT_PUBLIC_API_URL is empty): proxy to the Express server.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${apiTarget}/api/:path*` }];
  },
};

export default nextConfig;
