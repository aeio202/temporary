import { useEffect, useState } from "react";
import { api } from "../lib/api.ts";

interface SimStatus {
  state: "idle" | "running" | "paused" | "done";
  t: number;
  duration: number;
  speed: number;
  phase: string;
  fired: number;
  total_messages: number;
  errors: number;
  clock: string;
}

/** Hidden demo controls (/staff?demo=1): drives the scripted simulator on the server. */
export function DemoPanel({ onChanged }: { onChanged: () => void }) {
  const [s, setS] = useState<SimStatus | null>(null);
  const [open, setOpen] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const poll = () => api<SimStatus>("/api/demo/status").then((x) => alive && setS(x)).catch(() => {});
    poll();
    const id = setInterval(poll, 1000);
    return () => { alive = false; clearInterval(id); };
  }, []);

  const call = async (path: string, json: unknown = {}) => {
    setErr(null);
    try {
      setS(await api<SimStatus>(path, { method: "POST", json }));
      onChanged();
    } catch (e) { setErr((e as Error).message); }
  };

  if (!open) {
    return <button onClick={() => setOpen(true)} className="absolute bottom-3 right-3 z-[1000] rounded-full bg-night-2/95 px-3 py-2 text-xs shadow-xl">🎬 Demo</button>;
  }
  const pct = s ? Math.min(100, (s.t / s.duration) * 100) : 0;
  const clock = s ? new Date(s.clock).toLocaleTimeString("ro-RO", { timeZone: "Europe/Bucharest", hour: "2-digit", minute: "2-digit" }) : "--:--";
  return (
    <div className="absolute bottom-3 right-3 z-[1000] w-80 space-y-2 rounded-2xl border border-pink/40 bg-night-2/95 p-3 text-xs shadow-2xl">
      <div className="flex items-center justify-between">
        <p className="font-semibold">🎬 Demo simulator</p>
        <button onClick={() => setOpen(false)} className="text-white/50">ascunde</button>
      </div>
      <div className="flex items-center justify-between text-white/70">
        <span>{s?.state ?? "…"} · {s?.t ?? 0}s / {s?.duration ?? 180}s</span>
        <span>ceas festival {clock}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-night"><div className="h-full bg-pink transition-all" style={{ width: `${pct}%` }} /></div>
      <p className="min-h-4 text-pink-soft">{s?.phase || "—"}</p>
      <p className="text-white/50">mesaje {s?.fired ?? 0}/{s?.total_messages ?? 0}{s?.errors ? ` · erori ${s.errors}` : ""}</p>
      <div className="flex flex-wrap gap-1.5">
        {s?.state === "running" ? (
          <button onClick={() => call("/api/demo/pause")} className="rounded-lg bg-night-3 px-3 py-1.5 font-semibold">⏸ Pauză</button>
        ) : (
          <button onClick={() => call(s?.state === "paused" ? "/api/demo/resume" : "/api/demo/start", {})} className="rounded-lg bg-pink px-3 py-1.5 font-semibold">
            ▶ {s?.state === "paused" ? "Continuă" : "Start"}
          </button>
        )}
        <button onClick={() => call("/api/demo/reset")} className="rounded-lg bg-night-3 px-3 py-1.5">↺ Reset</button>
        <select value={s?.speed ?? 1} onChange={(e) => call("/api/demo/speed", { speed: Number(e.target.value) })} className="rounded-lg bg-night px-2 py-1.5">
          {[0.5, 1, 2, 4].map((v) => <option key={v} value={v}>{v}×</option>)}
        </select>
        <button onClick={() => call("/api/signals/run")} className="rounded-lg bg-night-3 px-3 py-1.5" title="Rulează motorul de semnale acum">⚡ Semnale</button>
      </div>
      <div className="flex flex-wrap gap-1.5 border-t border-white/10 pt-2">
        <button onClick={() => call("/api/demo/clock", { iso: "2026-07-18T22:30:00+03:00" })} className="rounded-lg bg-night px-2 py-1">🕥 Sâm 22:30</button>
        <button onClick={() => call("/api/demo/clock", { iso: "2026-07-19T02:45:00+03:00" })} className="rounded-lg bg-night px-2 py-1">🕝 Dum 02:45</button>
        <button onClick={() => { if (window.confirm("Ștergi TOATE mesajele, incidentele și alertele (inclusiv cele reale)?")) call("/api/demo/reset", { all: true }); }}
          className="ml-auto rounded-lg bg-red-900/60 px-2 py-1">Șterge tot</button>
      </div>
      {err && <p className="text-red-400">{err}</p>}
    </div>
  );
}
