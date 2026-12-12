import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

const repoRoot = path.resolve(import.meta.dirname, "../..");

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, repoRoot, "");
  return {
    envDir: repoRoot, // single .env at the repo root
    plugins: [react(), tailwindcss()],
    server: {
      port: 5173,
      host: true,
      proxy: { "/api": `http://localhost:${env.PORT || 8787}` },
      fs: { allow: [repoRoot] },
    },
  };
});
