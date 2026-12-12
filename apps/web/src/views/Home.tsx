import { useEffect, useState } from "react";
import { api } from "../lib/api.ts";

interface Health { ok: boolean; supabase: boolean; anthropic: boolean; data_source: string; counts: Record<string, number> }

export function Home() {
  const [health, setHealth] = useState<Health | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api<Health>("/api/health").then(setHealth).catch((e) => setErr(String(e.message))); }, []);
  return (
    <main className="mx-auto max-w-xl px-4 py-10 space-y-6">
      <h1 className="text-3xl font-bold">NIBIRU <span className="text-pink">Live Copilot</span></h1>
      <p className="text-white/70">Dashboard-ul de operațiuni pentru staff: hartă live, alerte AI, incidente, sarcini, chat, camere CCTV și aglomerație.</p>
      <nav className="grid gap-3">
        <a href="/staff" className="rounded-2xl bg-pink px-4 py-3 font-semibold">🖥️ Staff dashboard — /staff</a>
        <a href="/staff?tab=cameras" className="rounded-2xl bg-night-3 px-4 py-3 font-semibold">📹 Camere CCTV și aglomerație (simulat) — în dashboard</a>
      </nav>
      <section className="rounded-2xl bg-night-2 p-4 text-sm">
        {err && <p className="text-pink-soft">Server indisponibil: {err}</p>}
        {health && (
          <ul className="space-y-1 text-white/80">
            <li>Supabase: {health.supabase ? "✅" : "❌ (lipsește .env)"}</li>
            <li>Anthropic: {health.anthropic ? "✅" : "❌ (lipsește ANTHROPIC_API_KEY)"}</li>
            <li>Date: {health.data_source} · {health.counts.pois} POI · {health.counts.zones} zone · {health.counts.events} evenimente</li>
          </ul>
        )}
      </section>
    </main>
  );
}
