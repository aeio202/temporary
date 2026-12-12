import { useEffect, useMemo, useRef, useState } from "react";
import { CircleMarker, Marker, Polygon, Polyline, Tooltip } from "react-leaflet";
import type { Poi, PoiCategory, Zone } from "../../../../packages/shared/types.ts";
import { POI_CATEGORIES } from "../../../../packages/shared/types.ts";
import { normalize } from "../../../../packages/shared/geo.ts";
import { MapView } from "../components/MapView.tsx";
import { CATEGORY_STYLE, poiIcon, toLatLng } from "../lib/map.ts";
import { api } from "../lib/api.ts";

type Tab = "pois" | "zones";
const zoneColor = (i: number) => `hsl(${(i * 47) % 360} 85% 55%)`;

export function AdminPois() {
  const [tab, setTab] = useState<Tab>("pois");
  const [pois, setPois] = useState<Poi[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [hasSupabase, setHasSupabase] = useState(false);
  const [dirty, setDirty] = useState<{ pois: boolean; zones: boolean }>({ pois: false, zones: false });
  const [status, setStatus] = useState<string>("");
  const [loading, setLoading] = useState(true);

  // POI tab state
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState<PoiCategory | "all">("all");
  const [onlyUnplaced, setOnlyUnplaced] = useState(false);
  const [autoNext, setAutoNext] = useState(true);

  // Zone tab state
  const [selectedZone, setSelectedZone] = useState<string | null>(null);
  const [draft, setDraft] = useState<[number, number][] | null>(null);
  const [newZone, setNewZone] = useState({ id: "", name: "", capacity: "" });

  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api<{ pois: Poi[]; zones: Zone[]; supabase: boolean }>("/api/admin/data")
      .then((d) => { setPois(d.pois); setZones(d.zones); setHasSupabase(d.supabase); })
      .catch((e) => setStatus(`Eroare la încărcare: ${e.message}`))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty.pois || dirty.zones) e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const filtered = useMemo(() => {
    const q = normalize(query);
    return pois.filter((p) =>
      (cat === "all" || p.category === cat) &&
      (!onlyUnplaced || p.x == null) &&
      (!q || normalize(`${p.name} ${p.legend_number ?? ""} ${p.id}`).includes(q)));
  }, [pois, query, cat, onlyUnplaced]);

  const selected = pois.find((p) => p.id === selectedId) ?? null;
  const unplacedCount = pois.filter((p) => p.x == null).length;

  useEffect(() => {
    listRef.current?.querySelector(`[data-id="${CSS.escape(selectedId ?? "")}"]`)?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);

  function placeSelected(pt: { x: number; y: number }) {
    if (!selected) return;
    setPois((ps) => ps.map((p) => (p.id === selected.id ? { ...p, x: pt.x, y: pt.y } : p)));
    setDirty((d) => ({ ...d, pois: true }));
    if (autoNext) {
      const idx = filtered.findIndex((p) => p.id === selected.id);
      const next = filtered[idx + 1];
      if (next) setSelectedId(next.id);
    }
  }

  function onMapClick(pt: { x: number; y: number }) {
    if (tab === "pois") placeSelected(pt);
    else if (draft) setDraft([...draft, [pt.x, pt.y]]);
  }

  async function save() {
    setStatus("Salvez…");
    try {
      if (dirty.pois) await api("/api/admin/pois", { method: "PUT", json: pois });
      if (dirty.zones) await api("/api/admin/zones", { method: "PUT", json: zones });
      setDirty({ pois: false, zones: false });
      setStatus("Salvat în data/pois.json și data/zones.json ✔");
    } catch (e) { setStatus(`Eroare: ${(e as Error).message}`); }
  }

  async function sync() {
    if (dirty.pois || dirty.zones) await save();
    setStatus("Sincronizez cu Supabase…");
    try {
      const r = await api<{ pois: number; zones: number }>("/api/admin/sync", { method: "POST" });
      setStatus(`Supabase: ${r.pois} POI, ${r.zones} zone ✔`);
    } catch (e) { setStatus(`Eroare sync: ${(e as Error).message}`); }
  }

  function exportJson() {
    const blob = new Blob([JSON.stringify(tab === "pois" ? pois : zones, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = tab === "pois" ? "pois.json" : "zones.json";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function importJson(file: File) {
    try {
      const data = JSON.parse(await file.text());
      if (!Array.isArray(data)) throw new Error("fișierul trebuie să fie un array JSON");
      if (tab === "pois") { setPois(data); setDirty((d) => ({ ...d, pois: true })); }
      else { setZones(data); setDirty((d) => ({ ...d, zones: true })); }
      setStatus(`Importat ${data.length} elemente (nesalvat)`);
    } catch (e) { setStatus(`Import eșuat: ${(e as Error).message}`); }
  }

  function finishDraft() {
    if (!draft || draft.length < 3 || !selectedZone) return;
    setZones((zs) => zs.map((z) => (z.id === selectedZone ? { ...z, polygon: draft } : z)));
    setDraft(null);
    setDirty((d) => ({ ...d, zones: true }));
  }

  function addZone() {
    const id = newZone.id.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-");
    if (!id || !newZone.name.trim() || zones.some((z) => z.id === id)) return setStatus("Zona are nevoie de id unic și nume");
    setZones((zs) => [...zs, { id, name: newZone.name.trim(), polygon: [], capacity_estimate: Number(newZone.capacity) || null }]);
    setSelectedZone(id);
    setDraft([]);
    setNewZone({ id: "", name: "", capacity: "" });
    setDirty((d) => ({ ...d, zones: true }));
  }

  if (loading) return <div className="p-8 text-white/70">Se încarcă…</div>;

  return (
    <div className="flex h-full bg-night-2 text-sm">
      <aside className="flex w-[380px] shrink-0 flex-col border-r border-white/10">
        <header className="space-y-2 border-b border-white/10 p-3">
          <div className="flex items-center justify-between">
            <a href="/" className="font-bold">NIBIRU <span className="text-pink">admin</span></a>
            <div className="flex gap-1 rounded-full bg-night p-1">
              {(["pois", "zones"] as Tab[]).map((t) => (
                <button key={t} onClick={() => { setTab(t); setDraft(null); }}
                  className={`rounded-full px-3 py-1 ${tab === t ? "bg-pink" : "text-white/70"}`}>{t === "pois" ? `POI (${pois.length})` : `Zone (${zones.length})`}</button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button onClick={save} disabled={!dirty.pois && !dirty.zones} className="rounded-lg bg-pink px-3 py-1.5 font-semibold disabled:opacity-40">Salvează{dirty.pois || dirty.zones ? " •" : ""}</button>
            <button onClick={sync} disabled={!hasSupabase} title={hasSupabase ? "" : "Supabase nu e configurat"} className="rounded-lg bg-night-3 px-3 py-1.5 disabled:opacity-40">Sync Supabase</button>
            <button onClick={exportJson} className="rounded-lg bg-night-3 px-3 py-1.5">Export</button>
            <label className="cursor-pointer rounded-lg bg-night-3 px-3 py-1.5">Import
              <input type="file" accept="application/json" className="hidden" onChange={(e) => e.target.files?.[0] && importJson(e.target.files[0])} />
            </label>
          </div>
          {status && <p className="text-xs text-white/70">{status}</p>}
        </header>

        {tab === "pois" ? (
          <>
            <div className="space-y-2 border-b border-white/10 p-3">
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Caută (nume, nr. legendă)…"
                className="w-full rounded-lg bg-night px-3 py-2 outline-none ring-pink focus:ring-2" />
              <div className="flex items-center gap-2">
                <select value={cat} onChange={(e) => setCat(e.target.value as PoiCategory | "all")} className="flex-1 rounded-lg bg-night px-2 py-1.5">
                  <option value="all">Toate categoriile</option>
                  {POI_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_STYLE[c].icon} {c}</option>)}
                </select>
                <label className="flex items-center gap-1"><input type="checkbox" checked={onlyUnplaced} onChange={(e) => setOnlyUnplaced(e.target.checked)} /> neplasate ({unplacedCount})</label>
              </div>
              <label className="flex items-center gap-1 text-white/70"><input type="checkbox" checked={autoNext} onChange={(e) => setAutoNext(e.target.checked)} /> după click pe hartă, treci la următorul</label>
            </div>
            <div ref={listRef} className="flex-1 overflow-y-auto">
              {filtered.map((p) => (
                <button key={p.id} data-id={p.id} onClick={() => setSelectedId(p.id)}
                  className={`flex w-full items-center gap-2 border-b border-white/5 px-3 py-1.5 text-left hover:bg-white/5 ${p.id === selectedId ? "bg-pink/25" : ""}`}>
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-[10px] font-bold" style={{ background: CATEGORY_STYLE[p.category].color }}>
                    {p.legend_number ?? CATEGORY_STYLE[p.category].icon}
                  </span>
                  <span className={`flex-1 truncate ${p.x == null ? "text-red-400" : ""}`}>{p.name}</span>
                  <span className="text-[10px] text-white/40">{p.x == null ? "neplasat" : `${p.x},${p.y}`}</span>
                </button>
              ))}
            </div>
            {selected && (
              <footer className="space-y-1 border-t border-white/10 p-3">
                <p className="font-semibold">{selected.name}</p>
                <p className="text-white/60">{selected.category} · {selected.id} · {selected.x == null ? "click pe hartă ca să-l plasezi" : `x=${selected.x} y=${selected.y}`}</p>
                {selected.x != null && (
                  <button className="text-xs text-pink-soft underline" onClick={() => { setPois((ps) => ps.map((p) => p.id === selected.id ? { ...p, x: null, y: null } : p)); setDirty((d) => ({ ...d, pois: true })); }}>
                    Șterge poziția
                  </button>
                )}
              </footer>
            )}
          </>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto">
              {zones.map((z, i) => (
                <div key={z.id} onClick={() => { setSelectedZone(z.id); setDraft(null); }}
                  className={`flex cursor-pointer items-center gap-2 border-b border-white/5 px-3 py-2 hover:bg-white/5 ${z.id === selectedZone ? "bg-pink/25" : ""}`}>
                  <span className="h-3 w-3 rounded-sm" style={{ background: zoneColor(i) }} />
                  <span className="flex-1">{z.name} <span className="text-white/40">({z.id})</span></span>
                  <span className={`text-[10px] ${z.polygon.length < 3 ? "text-red-400" : "text-white/40"}`}>{z.polygon.length} pct</span>
                </div>
              ))}
            </div>
            <div className="space-y-2 border-t border-white/10 p-3">
              {selectedZone && (
                draft ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-white/70">Click pe hartă: {draft.length} puncte</span>
                    <button onClick={finishDraft} disabled={draft.length < 3} className="rounded-lg bg-pink px-3 py-1 disabled:opacity-40">Gata</button>
                    <button onClick={() => setDraft(draft.slice(0, -1))} className="rounded-lg bg-night-3 px-3 py-1">Undo</button>
                    <button onClick={() => setDraft(null)} className="rounded-lg bg-night-3 px-3 py-1">Anulează</button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <button onClick={() => setDraft([])} className="rounded-lg bg-pink px-3 py-1">Redesenează „{selectedZone}”</button>
                    <button onClick={() => { setZones((zs) => zs.filter((z) => z.id !== selectedZone)); setSelectedZone(null); setDirty((d) => ({ ...d, zones: true })); }}
                      className="rounded-lg bg-night-3 px-3 py-1">Șterge</button>
                  </div>
                )
              )}
              <div className="grid grid-cols-3 gap-1">
                <input value={newZone.id} onChange={(e) => setNewZone({ ...newZone, id: e.target.value })} placeholder="id" className="rounded bg-night px-2 py-1" />
                <input value={newZone.name} onChange={(e) => setNewZone({ ...newZone, name: e.target.value })} placeholder="nume" className="rounded bg-night px-2 py-1" />
                <input value={newZone.capacity} onChange={(e) => setNewZone({ ...newZone, capacity: e.target.value })} placeholder="capacitate" className="rounded bg-night px-2 py-1" />
              </div>
              <button onClick={addZone} className="w-full rounded-lg bg-night-3 px-3 py-1.5">+ Zonă nouă (apoi desenează)</button>
            </div>
          </>
        )}
      </aside>

      <main className={`relative flex-1 ${tab === "pois" && selected ? "cursor-crosshair" : ""}`}>
        <MapView onMapClick={onMapClick}>
          {zones.map((z, i) => z.polygon.length >= 3 && (
            <Polygon key={z.id} positions={z.polygon.map(([x, y]) => toLatLng(x, y))}
              pathOptions={{ color: zoneColor(i), weight: z.id === selectedZone ? 3 : 1, fillOpacity: tab === "zones" ? 0.2 : 0.05, interactive: tab === "zones" }}
              eventHandlers={{ click: () => { if (tab === "zones" && !draft) setSelectedZone(z.id); } }}>
              {tab === "zones" && <Tooltip sticky>{z.name}</Tooltip>}
            </Polygon>
          ))}
          {draft && draft.length > 0 && (
            <>
              <Polyline positions={draft.map(([x, y]) => toLatLng(x, y))} pathOptions={{ color: "#fff", dashArray: "6 4" }} />
              {draft.map(([x, y], i) => <CircleMarker key={i} center={toLatLng(x, y)} radius={4} pathOptions={{ color: "#fff", fillColor: "#ec1c8c", fillOpacity: 1 }} />)}
            </>
          )}
          {tab === "pois" && pois.map((p) => p.x != null && p.y != null && (
            <Marker key={p.id} position={toLatLng(p.x, p.y)} zIndexOffset={p.id === selectedId ? 1000 : 0}
              icon={poiIcon(p.category, p.legend_number, { size: p.id === selectedId ? 28 : 18, highlight: p.id === selectedId, dim: !!selectedId && p.id !== selectedId })}
              eventHandlers={{ click: () => setSelectedId(p.id) }}>
              <Tooltip direction="top" offset={[0, -10]}>{p.name}</Tooltip>
            </Marker>
          ))}
        </MapView>
        {tab === "pois" && selected && (
          <div className="pointer-events-none absolute left-1/2 top-3 z-[1000] -translate-x-1/2 rounded-full bg-night/90 px-4 py-2 shadow-lg">
            Plasează: <b className="text-pink-soft">{selected.name}</b> — click pe hartă
          </div>
        )}
      </main>
    </div>
  );
}
