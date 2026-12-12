import { Suspense, lazy, useEffect, useState } from "react";
import type { MapCard, Poi } from "../../../../packages/shared/types.ts";
import { api } from "../lib/api.ts";
import { PRESETS } from "../lib/session.ts";
import { HomeButton } from "../components/HomeButton.tsx";

const Map3D = lazy(() => import("../components/Map3D.tsx"));

/** /map3d — standalone test of the experimental 3D view with a sample route. */
export function Map3DTest() {
  const [pois, setPois] = useState<Poi[]>([]);
  const [from, setFrom] = useState<string>(PRESETS[0].id);
  const [to, setTo] = useState("transport-bus");
  const [card, setCard] = useState<MapCard | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { api<Poi[]>("/api/pois").then(setPois).catch((e) => setErr(e.message)); }, []);

  const user = PRESETS.find((p) => p.id === from) ?? PRESETS[0];
  useEffect(() => {
    const target = pois.find((p) => p.id === to);
    if (!target || target.x == null || target.y == null) return;
    api<{ points: [number, number][]; distance_m: number } | null>(`/api/route?from=${user.x},${user.y}&to=${target.x},${target.y}`)
      .then((route) => setCard({
        user: { x: user.x, y: user.y },
        route,
        pois: [{ id: target.id, name: target.name, category: target.category, x: target.x!, y: target.y!, distance_m: route?.distance_m ?? null }],
      }))
      .catch((e) => setErr(e.message));
  }, [pois, to, user.x, user.y]);

  const targets = pois.filter((p) => p.x != null && ["venue", "facility_toilet", "facility_medical", "transport", "entrance", "experience"].includes(p.category));

  return (
    <div className="relative h-full">
      {card ? (
        <Suspense fallback={<div className="grid h-full place-items-center text-white/60">Se încarcă 3D…</div>}>
          <Map3D card={card} user={card.user} />
        </Suspense>
      ) : (
        <div className="grid h-full place-items-center text-white/60">{err ?? "Se încarcă…"}</div>
      )}
      <div className="absolute bottom-3 left-3 z-10 space-y-2 rounded-2xl bg-night-2/90 p-3 text-sm shadow-xl">
        <div className="flex items-center gap-2">
          <HomeButton />
          <p className="font-semibold">NIBIRU 3D <span className="text-pink-soft">(test)</span></p>
        </div>
        <label className="flex items-center gap-2">De la
          <select value={from} onChange={(e) => setFrom(e.target.value)} className="rounded bg-night px-2 py-1">
            {PRESETS.map((p) => <option key={p.id} value={p.id}>{p.id}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2">La
          <select value={to} onChange={(e) => setTo(e.target.value)} className="max-w-56 rounded bg-night px-2 py-1">
            {targets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        {card?.route && <p className="text-white/70">{card.route.distance_m} m pe jos</p>}
        <p className="text-xs text-white/50">Drag = rotește · scroll/pinch = zoom · click dreapta = pan</p>
      </div>
    </div>
  );
}
