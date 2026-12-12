// npm run simulate [-- --speed 2] [-- --reset] [-- --server http://localhost:8787]
// Starts the scripted demo timeline on the running server and prints progress until it's done.
// (The same run can be controlled from the hidden panel at /staff?demo=1.)
import { parseArgs } from "node:util";
import { env } from "../env.ts";

const { values } = parseArgs({
  allowPositionals: true,
  options: {
    speed: { type: "string", default: "1" },
    reset: { type: "boolean", default: false },
    server: { type: "string", default: `http://localhost:${env.port}` },
  },
});
const base = values.server!.replace(/\/$/, "");

async function post(path: string, body: unknown = {}) {
  const r = await fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
  return r.json() as Promise<{ state: string; t: number; duration: number; phase: string; fired: number; total_messages: number; errors: number }>;
}

try {
  if (values.reset) {
    await post("/api/demo/reset");
    console.log("Reset: simulated rows deleted, clock back to Saturday 22:30.");
  }
  let s = await post("/api/demo/start", { speed: Number(values.speed) });
  console.log(`Demo started at ${values.speed}x — watch /staff (or /staff?demo=1 for controls). Ctrl+C stops watching (the run continues).`);
  let lastPhase = "";
  while (s.state === "running" || s.state === "paused") {
    await new Promise((r) => setTimeout(r, 1000));
    s = (await (await fetch(`${base}/api/demo/status`)).json()) as typeof s;
    if (s.phase !== lastPhase) { console.log(`\n▶ ${s.phase}`); lastPhase = s.phase; }
    process.stdout.write(`\r  t=${String(s.t).padStart(3)}s/${s.duration}s  messages ${s.fired}/${s.total_messages}  errors ${s.errors}   `);
  }
  console.log(`\nDone (${s.state}).`);
} catch (err) {
  console.error(`Simulator failed: ${(err as Error).message}\nIs the server running? (npm run dev)`);
  process.exit(1);
}
