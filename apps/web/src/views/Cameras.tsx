// /staff/cameras — SIMULATED CCTV plan on the official map: where the cameras are mounted, what each one sees,
// which camera owns each grid cell, the blind zones, and what happens when a camera goes down.
// Data: data/cameras/*.json (npm run cameras:build), the same files the crowd-analytics side reads.
import { Suspense, lazy, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import { CircleMarker, ImageOverlay, Marker, Pane, Polygon, Polyline, Rectangle, Tooltip } from "react-leaflet";
import type { MultiPoly, Pt } from "../../../../packages/shared/cameras/types.ts";
import { loadPlan, simulateOutage, type CamerasFile, type GridFile, type Outage, type Plan, type PlanCamera, type ReportFile, type SceneFile } from "../../../../packages/shared/cameras/live.ts";
import { api } from "../lib/api.ts";
import { MapView } from "../components/MapView.tsx";
import { IMAGE_BOUNDS } from "../lib/map.ts";
import { HomeButton } from "../components/HomeButton.tsx";
import type { Overlay3D } from "../components/Map3D.tsx";
import { buildCameras3D, rasterCanvas, type Cameras3D, type Cameras3DState } from "../components/Cameras3D.ts";
import { densityClass, densityScale, heatRaster, hotspots, snapshotFields, type DensityScale, type HeatRaster, type Hotspot, type ScenarioIndex, type SnapshotCamera, type SnapshotFile } from "../../../../packages/shared/cameras/heatmap.ts";
import { distToRing, pointInRing } from "../../../../packages/shared/cameras/geometry.ts";

const Map3D = lazy(() => import("../components/Map3D.tsx"));
const NO_FILTERS = new Set<string>();

type GridMode = "off" | "proprietar" | "calitate" | "redundanta";
type Tab = "camere" | "aglomeratie" | "zone" | "sugestii" | "date";
type CrowdField = ReturnType<typeof snapshotFields>[number];
/** A group of cells above the alert threshold, with the camera that owns its densest cell and the landmark it is next to. */
type CrowdSpot = Hotspot & { owner: string | null; field: CrowdField | null; place: string | null };
/** Landmarks that name a red zone: stages, gates and toilets first (up to 40 m away), then bars, tents, rides (25 m). */
const LANDMARKS: [string[], number][] = [[["scena", "intrare", "toaleta"], 40], [["bar", "cort", "atractie", "turn"], 25]];
const ZONE_LABEL: Record<string, string> = {
  main_stage: "Center Stage", arena: "Nibiru Arena", scena_promenada: "Scena 01", bar_main: "bar lângă Center Stage", bar_arena: "bar lângă Arena",
  food_court: "food court", promenada: "promenadă", atractii: "atracții", poarta: "poartă", piata_intrare: "piața de la intrare", plaja: "spre plajă",
  toalete: "toalete", vip: "VIP", medical: "medical",
};
interface Layers { grid: GridMode; heat: boolean; fov: boolean; blind: boolean; obstacles: boolean; mounts: boolean; suggestions: boolean; frustums: boolean }
/** Where the map should look (map metres). auto = it follows a camera selection, which the 3D layer frames by itself. */
type Focus = { x: number; y: number; r: number; key: number; auto?: boolean };

const MOUNT_LABEL: Record<string, string> = {
  colt_cladire: "colț de clădire", scena: "structura scenei", intrare: "poartă de acces", turn: "turn / clădire înaltă",
  gard_incinta: "gardul incintei", gard_perimetru: "gardul perimetral", totem: "totem", stalp_nou: "stâlp nou",
};
const REASON: Record<string, { label: string; color: string }> = {
  neacoperit: { label: "neacoperit", color: "#ef4444" },
  in_spatele_obstacolului: { label: "în spatele unui obstacol", color: "#f59e0b" },
};
const camColor = (i: number) => `hsl(${(i * 137.508) % 360} 80% 58%)`;
const fmt = (n: number, d = 0) => n.toLocaleString("ro-RO", { maximumFractionDigits: d, minimumFractionDigits: d });
const pct = (x: number) => `${fmt(x * 100, 1)}%`;
const qualityColor = (q: number) => `hsl(${Math.round(q * 120)} 85% 50%)`; // red -> green

export function Cameras() {
  // Deep links for the demo: /staff/cameras?view=3d&cam=cam_007&down=cam_003,cam_010&grid=proprietar&heat=1&scenariu=0300-iesirea
  const url = useMemo(() => new URLSearchParams(window.location.search), []);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [mode, setMode] = useState<"2d" | "3d">(url.get("view") === "3d" ? "3d" : "2d");
  const [down, setDown] = useState<Set<string>>(() => new Set((url.get("down") ?? "").split(",").filter(Boolean)));
  const [selected, setSelected] = useState<string | null>(url.get("cam"));
  const [cell, setCell] = useState<number | null>(null);
  const [tab, setTab] = useState<Tab>(url.get("heat") === "1" ? "aglomeratie" : "camere");
  const heat0 = url.get("heat") === "1";
  const [layers, setLayers] = useState<Layers>({ grid: (["proprietar", "calitate", "redundanta"] as const).find((g) => g === url.get("grid")) ?? "off", heat: heat0, fov: !heat0, blind: !heat0, obstacles: false, mounts: false, suggestions: true, frustums: false });
  const [focus, setFocus] = useState<Focus | null>(null);
  const [query, setQuery] = useState("");
  const [snap, setSnap] = useState<SnapshotFile | null>(null);
  const [scenarios, setScenarios] = useState<ScenarioIndex | null>(null);
  const [scenId, setScenId] = useState<string | null>(null);
  const [scenLoading, setScenLoading] = useState(false);
  const [scenErr, setScenErr] = useState(false);
  const scenCache = useRef(new Map<string, SnapshotFile>());

  useEffect(() => {
    Promise.all([api<SceneFile>("/api/cameras/scene"), api<CamerasFile>("/api/cameras/cameras"), api<GridFile>("/api/cameras/grid"), api<ReportFile>("/api/cameras/report")])
      .then(([s, c, g, r]) => setPlan(loadPlan(s, c, g, r)))
      .catch((e) => setErr(String(e.message)));
    // The crowd scenarios are optional: without them the page works, only the heatmap is off.
    api<ScenarioIndex>("/api/cameras/scenarii")
      .then((ix) => { setScenarios(ix); const want = url.get("scenariu"); setScenId(ix.scenarii.some((s) => s.id === want) ? want : ix.implicit); })
      .catch(() => setScenarios(null));
  }, [url]);
  // Switching scenario keeps the current heatmap on screen until the new one has arrived; loaded ones are cached.
  useEffect(() => {
    if (!scenId) return;
    const hit = scenCache.current.get(scenId);
    if (hit) { setSnap(hit); setScenLoading(false); setScenErr(false); return; }
    let live = true;
    setScenLoading(true);
    setScenErr(false);
    api<SnapshotFile>(`/api/cameras/scenarii/${encodeURIComponent(scenId)}`)
      .then((s) => { scenCache.current.set(scenId, s); if (live) setSnap(s); })
      .catch(() => { if (live) setScenErr(true); })
      .finally(() => { if (live) setScenLoading(false); });
    return () => { live = false; };
  }, [scenId]);

  const outage = useMemo(() => (plan ? simulateOutage(plan, down) : null), [plan, down]);
  const camIndex = useMemo(() => new Map((plan?.cameras ?? []).map((c, i) => [c.id, i])), [plan]);
  // Owned fields of the snapshot in map metres; the heatmap leaves out the cameras that are down (no data there).
  const crowd = useMemo(() => (plan && snap ? snapshotFields(snap, plan.toMap) : null), [plan, snap]);
  const crowdBy = useMemo(() => new Map((crowd ?? []).map((f) => [f.cam.camera_aplicatie, f])), [crowd]);
  const scale = useMemo(() => densityScale(snap), [snap]);
  // Local density: one value per 5 m cell (by r·cols + c), NaN where there is no data. Cells of the cameras that are
  // down lose their data (no count there), which is what the heatmap and the hotspots show.
  const cellDens = useMemo(() => {
    if (!plan || !snap) return null;
    const a = new Float32Array(plan.grid.coloane * plan.grid.randuri).fill(NaN);
    for (const c of plan.grid.celule) { const d = snap.densitate_celule_m2[c.id]; if (d !== undefined) a[c.r * plan.grid.coloane + c.c] = d; }
    return a;
  }, [plan, snap]);
  const liveDens = useMemo(() => {
    if (!plan || !cellDens || !down.size) return cellDens;
    const a = Float32Array.from(cellDens);
    for (const c of plan.grid.celule) if (c.proprietar && down.has(c.proprietar)) a[c.r * plan.grid.coloane + c.c] = NaN;
    return a;
  }, [plan, cellDens, down]);
  const hot = useMemo<CrowdSpot[]>(() => {
    if (!plan || !liveDens) return [];
    const place = ([x, y]: Pt) => {
      for (const [types, within] of LANDMARKS) {
        let best: string | null = null, bd = within;
        for (const o of plan.scene.obstacole) {
          if (!types.includes(o.tip)) continue;
          const r = o.contur as Pt[], d = pointInRing(r, x, y) ? 0 : distToRing(r, x, y);
          if (d < bd) { bd = d; best = o.nume; }
        }
        if (best) return best;
      }
      return null;
    };
    return hotspots(liveDens, plan.grid.coloane, plan.grid.randuri, plan.grid.celula_m, scale.alert).map((h) => {
      const owner = plan.grid.celule[plan.cellAt[h.maxCell]]?.proprietar ?? null;
      return { ...h, owner, field: owner ? crowdBy.get(owner) ?? null : null, place: place(h.at) };
    });
  }, [plan, liveDens, scale, crowdBy]);
  const heat = useMemo(() => {
    if (!plan || !crowd || !cellDens || !layers.heat) return null;
    const [a, b, c, d] = festivalBounds(plan);
    const { coloane: cols, celula_m: cm } = plan.grid;
    return heatRaster(crowd.filter((f) => !down.has(f.cam.camera_aplicatie)).map((f) => ({
      poly: f.poly,
      d: (x: number, y: number) => { const v = cellDens[Math.floor(y / cm) * cols + Math.floor(x / cm)]; return Number.isNaN(v) ? f.cam.densitate_m2 : v; },
    })), [a - 12, b - 12, c + 12, d + 12], scale);
  }, [plan, crowd, cellDens, layers.heat, down, scale]);
  const setHeat = (on: boolean) => setLayers((l) => ({ ...l, heat: on, fov: !on, blind: !on }));

  const goTo = useCallback((x: number, y: number, r = 45, auto = false) => setFocus({ x, y, r, key: Date.now(), auto }), []);
  const select = useCallback((id: string | null) => {
    setSelected(id);
    if (id) setTab("camere");
  }, []);
  const toggle = (id: string) => setDown((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  // Selecting a camera frames its field on the 2D map (the 3D layer flies there itself).
  useEffect(() => {
    const c = selected && plan?.byId.get(selected);
    if (c) goTo((c.bbox[0] + c.bbox[2]) / 2, (c.bbox[1] + c.bbox[3]) / 2, 40, true);
  }, [selected, plan, goTo]);
  useEffect(() => { if (selected) document.getElementById(`cam-${selected}`)?.scrollIntoView({ block: "nearest" }); }, [selected]);

  // ---------- 3D layer ----------
  const api3d = useRef<Cameras3D | null>(null);
  const state3d = useRef<Cameras3DState | null>(null);
  const selectRef = useRef(select);
  selectRef.current = select;
  const overlay = useCallback((ctx: Overlay3D) => {
    if (!plan) return;
    const layer = buildCameras3D(ctx, plan, (id) => selectRef.current(id));
    api3d.current = layer;
    if (state3d.current) layer.update(state3d.current);
    return () => { layer.dispose(); api3d.current = null; };
  }, [plan]);
  useEffect(() => {
    if (!outage) return;
    state3d.current = { down, selected, lost: outage.lost, heat, show: { fov: layers.fov, frustums: layers.frustums, blind: layers.blind, buildings: true } };
    api3d.current?.update(state3d.current);
  }, [down, selected, outage, layers, heat]);
  useEffect(() => { if (focus && !focus.auto) api3d.current?.focus(focus.x, focus.y, focus.r); }, [focus]);

  if (err) return <Centered><p className="text-pink-soft">Nu pot încărca planul de camere: {err}</p><p className="mt-2 text-sm text-white/60">Rulează <code className="rounded bg-night-3 px-1.5 py-0.5">npm run cameras:build</code> și pornește serverul (<code className="rounded bg-night-3 px-1.5 py-0.5">npm run dev</code>).</p></Centered>;
  if (!plan || !outage) return <Centered>Se încarcă planul de camere…</Centered>;

  const total = plan.cameras.length;
  const base = plan.report.procent_acoperit;
  const noCamera = plan.grid.celule.length - outage.withOwner;
  const sel = selected ? plan.byId.get(selected) ?? null : null;
  const focusPts = focus ? boxPx(plan, focus.x - focus.r, focus.y - focus.r, focus.x + focus.r, focus.y + focus.r) : festivalBox(plan);

  return (
    <div className="flex h-full flex-col lg:flex-row">
      <style>{`.cam-tip{background:#14051f;border:1px solid rgba(255,255,255,.25);color:#fff;border-radius:8px;font:500 12px/1.3 inherit;padding:4px 8px;box-shadow:0 4px 14px rgba(0,0,0,.5)}.cam-tip:before{display:none}`}</style>
      <div className="relative min-h-0 min-w-0 flex-1">
        {mode === "2d" ? (
          <MapView zoomControl={false} focus={focusPts} focusMaxZoom={focus ? 1.25 : 0.25} onMapClick={(p) => { const [x, y] = plan.pxToMap(p.x, p.y); const i = cellIndex(plan, x, y); setCell(i >= 0 ? i : null); }}>
            <Layers2D plan={plan} outage={outage} down={down} selected={selected} layers={layers} cell={cell} camIndex={camIndex} onSelect={select} heat={heat} crowd={crowd} hot={hot} />
          </MapView>
        ) : (
          <Suspense fallback={<Centered>Se încarcă 3D…</Centered>}>
            <Map3D active={NO_FILTERS} overlay={overlay} procedural={false} />
          </Suspense>
        )}

        {/* top bar */}
        <div className="pointer-events-none absolute inset-x-0 top-0 z-[1000] flex flex-wrap items-start gap-2 p-3">
          <div className="pointer-events-auto flex items-center gap-2 rounded-2xl bg-night-2/95 py-1.5 pl-1.5 pr-3 shadow-xl">
            <HomeButton />
            <div className="leading-tight">
              <p className="text-sm font-semibold">Camere CCTV <span className="ml-1 rounded bg-pink px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide">simulat</span></p>
              <p className="text-[11px] text-white/60">{total} camere · harta oficială NIBIRU</p>
            </div>
            <div className="ml-2 flex overflow-hidden rounded-full border border-white/15 text-xs font-semibold">
              {(["2d", "3d"] as const).map((m) => (
                <button key={m} onClick={() => setMode(m)} className={`px-3 py-1.5 ${mode === m ? "bg-pink text-white" : "text-white/70 hover:text-white"}`}>{m.toUpperCase()}</button>
              ))}
            </div>
          </div>
          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-2xl bg-night-2/95 p-1.5 text-xs shadow-xl">
            {snap && <Chip on={layers.heat} onClick={() => setHeat(!layers.heat)}>🔥 Heatmap aglomerație</Chip>}
            {snap && layers.heat && scenarios && scenId && <ScenarioPicker list={scenarios} value={scenId} onChange={setScenId} loading={scenLoading} error={scenErr} />}
            <Chip on={layers.fov} onClick={() => setLayers((l) => ({ ...l, fov: !l.fov }))}>Câmpuri vizuale</Chip>
            <Chip on={layers.blind} onClick={() => setLayers((l) => ({ ...l, blind: !l.blind }))}>Zone oarbe</Chip>
            {mode === "2d" ? (
              <>
                <label className="flex items-center gap-1 rounded-full border border-white/15 px-2 py-1 text-white/80">
                  Grid
                  <select value={layers.grid} onChange={(e) => setLayers((l) => ({ ...l, grid: e.target.value as GridMode }))} className="rounded bg-night px-1 py-0.5 text-white">
                    <option value="off">ascuns</option>
                    <option value="proprietar">proprietar</option>
                    <option value="calitate">calitate</option>
                    <option value="redundanta">nr. camere</option>
                  </select>
                </label>
                <Chip on={layers.suggestions} onClick={() => setLayers((l) => ({ ...l, suggestions: !l.suggestions }))}>Sugestii</Chip>
                <Chip on={layers.obstacles} onClick={() => setLayers((l) => ({ ...l, obstacles: !l.obstacles }))}>Obstacole</Chip>
                <Chip on={layers.mounts} onClick={() => setLayers((l) => ({ ...l, mounts: !l.mounts }))}>Puncte de montare</Chip>
              </>
            ) : (
              <Chip on={layers.frustums} onClick={() => setLayers((l) => ({ ...l, frustums: !l.frustums }))}>Toate frustumurile</Chip>
            )}
          </div>
        </div>

        {/* legend */}
        <div className="pointer-events-none absolute bottom-3 right-3 z-[1000] max-w-[min(92%,36rem)] rounded-xl bg-night-2/90 px-3 py-2 text-[11px] text-white/80 shadow-xl">
          <Legend layers={layers} mode={mode} lost={outage.lostArea > 0} snap={snap} scale={scale} />
        </div>
      </div>

      {/* side panel */}
      <aside className="flex max-h-[48%] w-full shrink-0 flex-col border-t border-white/10 bg-night-2 lg:max-h-none lg:w-[25rem] lg:border-l lg:border-t-0">
        <div className="grid grid-cols-2 gap-2 p-3">
          <Kpi label="Suprafață acoperită" value={pct(outage.procent)} delta={down.size ? `${fmt((outage.procent - base) * 100, 1)} pp` : `${fmt(plan.coveredArea / 10000, 2)} ha din ${fmt(plan.freeArea / 10000, 2)}`} bad={outage.procent < base - 1e-6} />
          <Kpi label="Camere active" value={`${total - down.size} / ${total}`} delta={down.size ? `${down.size} căzute` : `țintă ponderată ${pct(plan.report.procent_acoperit_ponderat)}`} bad={down.size > 0} />
          <Kpi label="Celule fără nicio cameră" value={fmt(noCamera)} delta={outage.orphaned ? `+${outage.orphaned} față de normal` : `din ${fmt(plan.grid.celule.length)} celule de ${plan.grid.celula_m} m`} bad={outage.orphaned > 0} />
          <Kpi label={down.size ? "Preluate de camera de rezervă" : "Celule cu rezervă"} value={fmt(down.size ? outage.reassigned : plan.grid.celule.filter((c) => c.rezerve.length > 0).length)} delta={down.size ? `teren pierdut ${fmt(outage.lostArea)} m²` : "au cel puțin 2 camere"} bad={false} />
        </div>
        {down.size > 0 && (
          <div className="mx-3 mb-2 flex items-center justify-between gap-2 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs">
            <span>Simulare: <b>{[...down].sort().slice(0, 4).join(", ")}{down.size > 4 ? ` +${down.size - 4}` : ""}</b> {down.size === 1 ? "căzută" : "căzute"}. Proprietarii și zonele oarbe sunt recalculate.</span>
            <button onClick={() => setDown(new Set())} className="shrink-0 rounded-full bg-white/10 px-2.5 py-1 font-semibold hover:bg-white/20">Repornește tot</button>
          </div>
        )}

        <div className="flex gap-0.5 overflow-x-auto whitespace-nowrap px-3 text-xs font-semibold">
          {([["camere", `Camere (${total})`], ...(snap ? [["aglomeratie", "Aglomerație"] as const] : []), ["zone", "Zone oarbe"], ["sugestii", "Sugestii"], ["date", "Date"]] as const).map(([id, label]) => (
            <button key={id} onClick={() => { setTab(id); if (id === "aglomeratie" && !layers.heat) setHeat(true); }} className={`shrink-0 rounded-t-lg px-2 py-1.5 ${tab === id ? "bg-night-3 text-white" : "text-white/55 hover:text-white"}`}>{label}</button>
          ))}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto bg-night-3/60 p-3 text-sm">
          {cell != null && mode === "2d" && <CellCard plan={plan} index={cell} outage={outage} down={down} onSelect={select} onClose={() => setCell(null)} />}

          {tab === "camere" && (
            <>
              <div className="mb-2 flex gap-2">
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Caută (cam_07, bar, scenă…)" className="min-w-0 flex-1 rounded-lg bg-night px-2.5 py-1.5 text-sm outline-none placeholder:text-white/35" />
                <button
                  onClick={() => { const live = plan.cameras.filter((c) => !down.has(c.id)); const c = live[Math.floor(Math.random() * live.length)]; if (c) { toggle(c.id); select(c.id); } }}
                  className="shrink-0 rounded-lg bg-red-500/80 px-2.5 py-1.5 text-xs font-semibold hover:bg-red-500" title="Oprește o cameră la întâmplare">
                  ⚡ Pică una
                </button>
              </div>
              <ul className="space-y-1">
                {plan.cameras.filter((c) => !query || `${c.id} ${c.loc} ${MOUNT_LABEL[c.tip] ?? ""}`.toLowerCase().includes(query.toLowerCase())).map((c) => (
                  <CameraRow key={c.id} c={c} color={camColor(camIndex.get(c.id) ?? 0)} off={down.has(c.id)} selected={selected === c.id} plan={plan} outage={outage}
                    onSelect={() => select(selected === c.id ? null : c.id)} onToggle={() => toggle(c.id)} />
                ))}
              </ul>
            </>
          )}

          {tab === "aglomeratie" && snap && crowd && (
            <CrowdTab snap={snap} crowd={crowd} down={down} selected={selected} scale={scale} hot={hot}
              onSelect={(id) => { setSelected(selected === id ? null : id); }}
              picker={scenarios && scenId ? <ScenarioPicker list={scenarios} value={scenId} onChange={setScenId} loading={scenLoading} error={scenErr} wide /> : null} />
          )}

          {tab === "zone" && (
            <>
              <p className="mb-2 text-xs text-white/65">
                Zonă oarbă = teren liber din festival pe care nu-l vede nicio cameră: <b className="text-red-400">{fmt(plan.report.suprafata_neacoperita_m2 / 10000, 2)} ha neacoperit</b> (nicio cameră îndreptată acolo) și <b className="text-amber-400">{fmt(plan.report.suprafata_in_spatele_obstacolelor_m2 / 10000, 2)} ha în spatele obstacolelor</b>. Sunt listate cele de peste 10 m².
              </p>
              <ul className="space-y-1">
                {plan.zones.map((z) => (
                  <li key={z.id}>
                    <button onClick={() => goTo(z.centru[0], z.centru[1], Math.max(25, Math.sqrt(z.arie)))} className="flex w-full items-center gap-2 rounded-lg bg-night/70 px-2.5 py-1.5 text-left hover:bg-night">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: REASON[z.motiv]?.color ?? "#ef4444" }} />
                      <span className="w-12 shrink-0 font-mono text-xs text-white/60">{z.id}</span>
                      <span className="min-w-0 flex-1 truncate text-xs">{REASON[z.motiv]?.label ?? z.motiv}{z.obstacol ? ` (${z.obstacol})` : ""}</span>
                      <span className="shrink-0 text-xs font-semibold">{fmt(z.arie)} m²</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}

          {tab === "sugestii" && (
            <>
              <p className="mb-2 text-xs text-white/65">Unde ar aduce cel mai mult o cameră în plus. „Stâlp nou” = loc unde nu există azi nicio structură pe hartă și ar trebui montat un stâlp.</p>
              <ul className="space-y-1">
                {plan.suggestions.map((g, i) => (
                  <li key={i}>
                    <button onClick={() => goTo(g.x, g.y, 45)} className="flex w-full items-center gap-2 rounded-lg bg-night/70 px-2.5 py-2 text-left hover:bg-night">
                      <span className="grid h-6 w-6 shrink-0 place-items-center rounded bg-lime text-xs font-bold text-night">{i + 1}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-semibold">{g.json.stalp_nou ? `Stâlp nou de ${g.json.inaltime_m} m` : `${MOUNT_LABEL[g.json.tip_montaj] ?? g.json.tip_montaj}: ${g.json.loc}`}</span>
                        <span className="block font-mono text-[11px] text-white/50">{g.json.lat.toFixed(6)}, {g.json.lon.toFixed(6)} · yaw {g.json.yaw_deg}°</span>
                      </span>
                      <span className="shrink-0 text-xs font-semibold text-lime">+{fmt(g.castig)} m²</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}

          {tab === "date" && <DataTab plan={plan} />}
        </div>
        {sel && (tab === "camere" || tab === "aglomeratie") && <CameraDetail c={sel} plan={plan} off={down.has(sel.id)} onToggle={() => toggle(sel.id)} crowd={crowdBy.get(sel.id)?.cam ?? null} scale={scale} />}
      </aside>
    </div>
  );
}

// ---------- helpers ----------

const cellIndex = (plan: Plan, x: number, y: number) => {
  const s = plan.grid.celula_m, c = Math.floor(x / s), r = Math.floor(y / s);
  return c < 0 || r < 0 || c >= plan.grid.coloane || r >= plan.grid.randuri ? -1 : plan.cellAt[r * plan.grid.coloane + c];
};

/** Two image-pixel corners for MapView's `focus`. MapView pads the box by 35 % per side, so it gets a smaller one. */
function boxPx(plan: Plan, x0: number, y0: number, x1: number, y1: number) {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, hw = (x1 - x0) / 2 / 1.7, hh = (y1 - y0) / 2 / 1.7;
  return [plan.toPx(cx - hw, cy - hh), plan.toPx(cx + hw, cy + hh)].map(([x, y]) => ({ x, y }));
}
/** Festival contour bounding box, map metres: [x0, y0, x1, y1]. */
function festivalBounds(plan: Plan): [number, number, number, number] {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const p of plan.scene.contur) for (const [x, y] of p[0]) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); }
  return [a, b, c, d];
}
function festivalBox(plan: Plan) {
  return boxPx(plan, ...festivalBounds(plan));
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="grid h-full place-items-center p-6 text-center text-white/70"><div>{children}</div></div>;
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button onClick={onClick} aria-pressed={on} className={`rounded-full border px-2.5 py-1 font-medium ${on ? "border-pink bg-pink/25 text-white" : "border-white/15 text-white/60 hover:text-white"}`}>{children}</button>;
}

function Kpi({ label, value, delta, bad }: { label: string; value: string; delta: string; bad: boolean }) {
  return (
    <div className={`rounded-xl px-3 py-2 ${bad ? "bg-red-500/15 ring-1 ring-red-500/40" : "bg-night-3"}`}>
      <p className="text-[11px] text-white/55">{label}</p>
      <p className="text-xl font-bold leading-tight">{value}</p>
      <p className={`text-[11px] ${bad ? "text-red-300" : "text-white/50"}`}>{delta}</p>
    </div>
  );
}

function Legend({ layers, mode, lost, snap, scale }: { layers: Layers; mode: "2d" | "3d"; lost: boolean; snap: SnapshotFile | null; scale: DensityScale }) {
  const Sw = ({ c, children }: { c: string; children: React.ReactNode }) => <span className="mr-3 inline-flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: c }} />{children}</span>;
  return (
    <>
      {layers.heat && snap && (
        <div className="mb-1.5">
          <p className="mb-1 font-semibold text-white">Aglomerație · {snap.scenariu?.nume ?? `snapshot ${snap.ts.slice(11, 16)}`} <span className="font-normal text-white/50">(simulat) · persoane / m²</span></p>
          <div className="flex w-72 overflow-hidden rounded-sm">
            {scale.classes.map((c) => <span key={c.id} className="h-2.5 flex-1" style={{ background: c.color }} />)}
          </div>
          <div className="flex w-72 text-[10px] text-white/70">
            {scale.classes.map((c, i) => <span key={c.id} className="flex-1 text-center">{i === 0 ? `< ${fmt(c.sub, 1)}` : c.sub === Infinity ? `≥ ${fmt(scale.classes[i - 1].sub, 1)}` : `${fmt(scale.classes[i - 1].sub, 1)}–${fmt(c.sub, 1)}`}</span>)}
          </div>
          <p className="text-white/50">peste {fmt(scale.alert, 1)} pers/m² = risc de aglomerare · {fmt(scale.watch, 1)}–{fmt(scale.alert, 1)} = de monitorizat · densitate pe celule de 5 m · cameră căzută = fără date</p>
        </div>
      )}
      <Sw c="#22d3ee">cameră activă / ce vede</Sw>
      <Sw c="#fde047">camera selectată</Sw>
      <Sw c="#ef4444">neacoperit</Sw>
      <Sw c="#f59e0b">în spatele unui obstacol</Sw>
      {lost && <Sw c="#ff0033">pierdut prin camera căzută</Sw>}
      {mode === "2d" && layers.suggestions && <Sw c="#a4f590">sugestie de cameră nouă</Sw>}
      {mode === "2d" && layers.grid === "calitate" && <span className="mr-3 inline-flex items-center gap-1"><span className="inline-block h-2.5 w-14 rounded-sm" style={{ background: "linear-gradient(90deg,hsl(0 85% 50%),hsl(60 85% 50%),hsl(120 85% 50%))" }} />calitate slabă → bună (a proprietarului)</span>}
      {mode === "2d" && layers.grid === "redundanta" && <><Sw c="#ef4444">0 camere</Sw><Sw c="#f59e0b">1</Sw><Sw c="#84cc16">2</Sw><Sw c="#16a34a">3+</Sw></>}
      {mode === "2d" && layers.grid === "proprietar" && <span className="mr-3">o culoare per cameră proprietar · click pe hartă = detaliile celulei</span>}
      {mode === "3d" && <span className="text-white/50">click pe un punct = selectezi camera · drag = rotești</span>}
    </>
  );
}

// ---------- 2D layers ----------

const ll = (plan: Plan, [x, y]: Pt): L.LatLngTuple => { const [px, py] = plan.toPx(x, y); return [-py, px]; };
const polyLL = (plan: Plan, m: MultiPoly) => m.map((p) => p.map((r) => r.map((q) => ll(plan, q))));

/** Marker position: 1.5 m along the camera's direction, so two cameras on the same mount do not hide each other. */
const camSpot = (c: PlanCamera): Pt => [c.x + Math.sin((c.yaw * Math.PI) / 180) * 1.5, c.y + Math.cos((c.yaw * Math.PI) / 180) * 1.5];
const iconCache = new Map<string, L.DivIcon>();
function camIcon(yaw: number, state: "on" | "off" | "sel", label: string) {
  const key = `${Math.round(yaw)}|${state}|${state === "sel" ? label : ""}`;
  let icon = iconCache.get(key);
  if (!icon) {
    const color = state === "sel" ? "#fde047" : state === "off" ? "#ef4444" : "#22d3ee";
    const s = state === "sel" ? 20 : 14;
    icon = L.divIcon({
      className: "",
      iconSize: [s, s],
      iconAnchor: [s / 2, s / 2],
      html: `<div style="position:relative;width:${s}px;height:${s}px;transform:rotate(${yaw}deg)"><div style="position:absolute;left:50%;top:${-s * 0.55}px;margin-left:${-s * 0.3}px;border-left:${s * 0.3}px solid transparent;border-right:${s * 0.3}px solid transparent;border-bottom:${s * 0.7}px solid ${color}"></div><div style="position:absolute;inset:0;border-radius:9999px;background:${color};border:2px solid #14051f;box-shadow:0 0 0 1.5px rgba(255,255,255,.85)${state === "off" ? ";opacity:.9" : ""}"></div></div>`,
    });
    iconCache.set(key, icon);
  }
  return icon;
}
const spotName = (h: CrowdSpot) => h.place ?? (h.field ? ZONE_LABEL[h.field.cam.tip_zona] ?? h.field.cam.tip_zona : "zonă aglomerată");
const hotspotIcon = (text: string) => L.divIcon({
  className: "", iconSize: [0, 0], iconAnchor: [0, 0],
  html: `<div style="width:max-content;transform:translate(-50%,-50%);white-space:nowrap;padding:3px 8px;border-radius:9999px;background:#7f1d1d;color:#fff;border:1.5px solid #fecaca;box-shadow:0 2px 10px rgba(0,0,0,.6);font:700 11px/1.2 inherit">⚠ ${text}</div>`,
});
const suggestionIcon = (n: number) => L.divIcon({
  className: "", iconSize: [22, 22], iconAnchor: [11, 11],
  html: `<div style="width:22px;height:22px;border-radius:5px;background:#a4f590;color:#14051f;border:2px solid #14051f;box-shadow:0 0 0 1.5px #fff;display:flex;align-items:center;justify-content:center;font:700 12px/1 inherit">${n}</div>`,
});

/** The grid as one small image (a pixel block per cell), so 6 000 cells cost nothing to draw. */
function gridImage(plan: Plan, outage: Outage, mode: GridMode, selected: string | null, camIndex: Map<string, number>) {
  const { coloane: cols, randuri: rows, celule } = plan.grid;
  const k = 8;
  const canvas = document.createElement("canvas");
  canvas.width = cols * k;
  canvas.height = rows * k;
  const g = canvas.getContext("2d")!;
  celule.forEach((cell, i) => {
    const owner = outage.owners[i];
    let color: string;
    if (!owner) color = cell.proprietar ? "rgba(255,0,51,0.8)" : "rgba(239,68,68,0.38)"; // lost just now vs. never covered
    else if (mode === "calitate") color = qualityColor(cell.camere.find((c) => c.camera_id === owner)?.calitate ?? 0);
    else if (mode === "redundanta") color = outage.count[i] >= 3 ? "#16a34a" : outage.count[i] === 2 ? "#84cc16" : "#f59e0b";
    else color = camColor(camIndex.get(owner) ?? 0);
    g.globalAlpha = 1;
    if (mode === "proprietar" && selected && owner) {
      // The selected camera's own cells in yellow, the ones it only backs up in pale yellow, the rest faded.
      if (owner === selected) color = "#fde047";
      else if (cell.camere.some((c) => c.camera_id === selected)) { color = "#fde047"; g.globalAlpha = 0.45; }
      else g.globalAlpha = 0.4;
    }
    g.fillStyle = color;
    g.fillRect(cell.c * k, (rows - 1 - cell.r) * k, k - 1, k - 1);
  });
  return canvas.toDataURL();
}

const StaticLayers = memo(function StaticLayers({ plan, layers }: { plan: Plan; layers: Layers }) {
  return (
    <>
      {plan.scene.contur.map((p, i) => <Polyline key={i} positions={[...p[0], p[0][0]].map((q) => ll(plan, q as Pt))} pathOptions={{ color: "#ffffff", weight: 2, opacity: 0.9, dashArray: "6 5" }} interactive={false} />)}
      {layers.blind && plan.zones.map((z) => (
        <Polygon key={z.id} positions={z.poly.map((r) => r.map((q) => ll(plan, q)))} pathOptions={{ color: REASON[z.motiv]?.color ?? "#ef4444", weight: 1, fillOpacity: layers.grid !== "off" ? 0.12 : z.motiv === "neacoperit" ? 0.42 : 0.6 }} interactive={false} />
      ))}
      {layers.obstacles && plan.scene.obstacole.map((o) => (
        <Polygon key={o.id} positions={(o.contur as Pt[]).map((q) => ll(plan, q))} interactive={false}
          pathOptions={o.tip === "copac" ? { color: "#15803d", weight: 1, fillOpacity: 0.15 } : { color: "#ffffff", weight: 1.5, fillColor: "#1f0a30", fillOpacity: 0.55 }} />
      ))}
      {layers.mounts && plan.scene.puncte_montare.filter((m) => !m.stalp_nou).map((m) => (
        <CircleMarker key={m.id} center={ll(plan, [m.x, m.y])} radius={m.camere.length ? 3.5 : 2.5} pathOptions={{ color: "#14051f", weight: 1, fillColor: m.camere.length ? "#22d3ee" : "#ffffff", fillOpacity: 0.95 }}>
          <Tooltip className="cam-tip">{m.loc} · {MOUNT_LABEL[m.tip] ?? m.tip} · {m.inaltime_m} m{m.camere.length ? ` · ${m.camere.join(", ")}` : " · liber"}</Tooltip>
        </CircleMarker>
      ))}
    </>
  );
});

function Layers2D({ plan, outage, down, selected, layers, cell, camIndex, onSelect, heat, crowd, hot }: { plan: Plan; outage: Outage; down: Set<string>; selected: string | null; layers: Layers; cell: number | null; camIndex: Map<string, number>; onSelect: (id: string | null) => void; heat: HeatRaster | null; crowd: CrowdField[] | null; hot: CrowdSpot[] }) {
  const fields = useMemo(() => new Map(plan.cameras.map((c) => [c.id, { viz: polyLL(plan, c.vizibil), teo: polyLL(plan, c.teoretic) }])), [plan]);
  const gridUrl = useMemo(() => (layers.grid === "off" ? null : gridImage(plan, outage, layers.grid, selected, camIndex)), [plan, outage, layers.grid, selected, camIndex]);
  const gridBounds = useMemo<L.LatLngBoundsExpression>(() => [ll(plan, [0, 0]), ll(plan, [plan.grid.coloane * plan.grid.celula_m, plan.grid.randuri * plan.grid.celula_m])], [plan]);
  const lost = useMemo(() => polyLL(plan, outage.lost), [plan, outage.lost]);
  const heatUrl = useMemo(() => (heat ? rasterCanvas(heat).toDataURL() : null), [heat]);
  const heatBounds = useMemo<L.LatLngBoundsExpression | null>(() => (heat ? [ll(plan, [heat.x0, heat.y0]), ll(plan, [heat.x1, heat.y1])] : null), [plan, heat]);
  const owned = useMemo(() => {
    const f = selected && layers.heat ? crowd?.find((q) => q.cam.camera_aplicatie === selected) : null;
    return f ? polyLL(plan, f.poly) : null;
  }, [plan, crowd, selected, layers.heat]);
  const busy = layers.grid !== "off" || layers.heat;
  const sel = selected ? plan.byId.get(selected) : null;
  const c = cell != null ? plan.grid.celule[cell] : null;
  const s = plan.grid.celula_m;
  return (
    <>
      {/* The illustration is very bright: dim it so the layers on top stay readable. */}
      <Rectangle bounds={IMAGE_BOUNDS} interactive={false} pathOptions={{ stroke: false, fillColor: "#14051f", fillOpacity: 0.5 }} />
      <Pane name="cam-heat" style={{ zIndex: 405 }}>
        {heatUrl && heatBounds && <ImageOverlay url={heatUrl} bounds={heatBounds} opacity={1} />}
      </Pane>
      <Pane name="cam-grid" style={{ zIndex: 410 }}>
        {gridUrl && <ImageOverlay url={gridUrl} bounds={gridBounds} opacity={0.75} />}
      </Pane>
      <Pane name="cam-vectors" style={{ zIndex: 420 }}>
      <StaticLayers plan={plan} layers={layers} />
      {layers.fov && plan.cameras.map((cam) => !down.has(cam.id) && cam.id !== selected && (
        <Polygon key={cam.id} positions={fields.get(cam.id)!.viz} interactive={false} pathOptions={{ color: "#22d3ee", weight: 1, opacity: busy ? 0.45 : 0.8, fillOpacity: busy ? 0 : 0.16 }} />
      ))}
      {lost.length > 0 && <Polygon positions={lost} interactive={false} pathOptions={{ color: "#ff0033", weight: 2, fillColor: "#ff0033", fillOpacity: 0.55, dashArray: "4 3" }} />}
      {sel && (
        <>
          <Polygon positions={fields.get(sel.id)!.teo} interactive={false} pathOptions={{ color: "#fde047", weight: 1.5, dashArray: "5 5", fill: false }} />
          {!down.has(sel.id) && <Polygon positions={fields.get(sel.id)!.viz} interactive={false} pathOptions={{ color: "#fde047", weight: 2.5, fillColor: "#fde047", fillOpacity: 0.3 }} />}
        </>
      )}
      {owned && <Polygon positions={owned} interactive={false} pathOptions={{ color: "#ffffff", weight: 2.5, dashArray: "6 4", fill: false }} />}
      {c && <Rectangle bounds={[ll(plan, [c.c * s, c.r * s]), ll(plan, [(c.c + 1) * s, (c.r + 1) * s])]} interactive={false} pathOptions={{ color: "#ffffff", weight: 3, fill: false }} />}
      </Pane>
      {layers.heat && hot.map((h) => (
        <Marker key={`h${h.maxCell}`} position={ll(plan, h.at)} icon={hotspotIcon(`${spotName(h)} · până la ${fmt(h.max, 1)} pers/m²`)} zIndexOffset={800}
          eventHandlers={{ click: () => h.owner && onSelect(h.owner) }} />
      ))}
      {layers.suggestions && plan.suggestions.map((g, i) => (
        <Marker key={`s${i}`} position={ll(plan, [g.x, g.y])} icon={suggestionIcon(i + 1)}>
          <Tooltip className="cam-tip">Sugestia {i + 1}: {g.json.stalp_nou ? `stâlp nou de ${g.json.inaltime_m} m` : g.json.loc} · +{fmt(g.castig)} m²</Tooltip>
        </Marker>
      ))}
      {plan.cameras.map((cam) => {
        const state = cam.id === selected ? "sel" : down.has(cam.id) ? "off" : "on";
        return (
          <Marker key={cam.id} position={ll(plan, camSpot(cam))} icon={camIcon(cam.yaw, state, cam.id)} zIndexOffset={state === "sel" ? 1000 : state === "off" ? 500 : 0}
            eventHandlers={{ click: () => onSelect(cam.id === selected ? null : cam.id) }}>
            <Tooltip className="cam-tip" direction="top" offset={[0, -8]}>{cam.id} · {cam.loc}{down.has(cam.id) ? " · CĂZUTĂ" : ""}</Tooltip>
          </Marker>
        );
      })}
    </>
  );
}

// ---------- side panel pieces ----------

function CameraRow({ c, color, off, selected, plan, outage, onSelect, onToggle }: { c: PlanCamera; color: string; off: boolean; selected: boolean; plan: Plan; outage: Outage; onSelect: () => void; onToggle: () => void }) {
  const owned = useMemo(() => outage.owners.reduce((n, o) => n + (o === c.id ? 1 : 0), 0), [outage, c.id]);
  return (
    <li id={`cam-${c.id}`} className={`flex items-center gap-2 rounded-lg px-2 py-1.5 ${selected ? "bg-yellow-300/15 ring-1 ring-yellow-300/60" : "bg-night/70 hover:bg-night"}`}>
      <button onClick={onSelect} className="flex min-w-0 flex-1 items-center gap-2 text-left">
        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: off ? "#ef4444" : color }} />
        <span className={`w-[4.2rem] shrink-0 font-mono text-xs font-semibold ${off ? "text-red-300 line-through" : ""}`}>{c.id}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs">{c.loc}</span>
          <span className="block text-[11px] text-white/45">{fmt(c.arie)} m² · {off ? "căzută" : `${owned} celule`} · {c.h} m</span>
        </span>
      </button>
      <button onClick={onToggle} role="switch" aria-checked={!off} title={off ? "Repornește camera" : "Simulează: cameră căzută"}
        className={`relative h-5 w-9 shrink-0 rounded-full transition ${off ? "bg-red-500/70" : "bg-emerald-500/80"}`}>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${off ? "left-0.5" : "left-[1.125rem]"}`} />
      </button>
    </li>
  );
}

function CameraDetail({ c, plan, off, onToggle, crowd, scale }: { c: PlanCamera; plan: Plan; off: boolean; onToggle: () => void; crowd: SnapshotCamera | null; scale: DensityScale }) {
  const j = c.json;
  const [copied, setCopied] = useState(false);
  const row = (k: string, v: React.ReactNode) => <><dt className="text-white/50">{k}</dt><dd className="text-right font-mono">{v}</dd></>;
  return (
    <div className="max-h-[45%] shrink-0 overflow-y-auto border-t border-yellow-300/40 bg-night p-3 text-xs">
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-sm font-semibold"><span className="text-yellow-300">{c.id}</span> · {c.loc}</p>
        <button onClick={onToggle} className={`shrink-0 rounded-full px-2.5 py-1 font-semibold ${off ? "bg-emerald-500/80 hover:bg-emerald-500" : "bg-red-500/80 hover:bg-red-500"}`}>{off ? "Repornește" : "Simulează căderea"}</button>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        {row("montaj", `${MOUNT_LABEL[c.tip] ?? c.tip} · ${j.pozitie.inaltime_m} m`)}
        {row("poziție (lat, lon)", `${j.pozitie.lat.toFixed(6)}, ${j.pozitie.lon.toFixed(6)}`)}
        {row("poziție locală", `x ${j.pozitie.x_m} m · y ${j.pozitie.y_m} m`)}
        {row("orientare", `yaw ${j.yaw_deg}° · tilt ${j.tilt_deg}°`)}
        {row("obiectiv", `${j.fov_h_deg}° × ${j.fov_v_deg}° · ${j.rezolutie_px.join("×")} px`)}
        {row("distanță utilă", `${j.distanta_max_m} m`)}
        {row("suprafață utilă", `${fmt(j.suprafata_utila_m2)} m²`)}
        {row("celule proprietar", `${j.celule_proprietar} (în plan)`)}
        {crowd && row("aglomerație (snapshot)", <>{fmt(crowd.persoane)} pers · medie <span style={{ color: densityClass(scale, crowd.densitate_m2).color }}>{fmt(crowd.densitate_m2, 2)}</span> · max <span style={{ color: densityClass(scale, crowd.densitate_max_m2).color }}>{fmt(crowd.densitate_max_m2, 2)}</span> / m²</>)}
        {crowd && row("în snapshot", `${crowd.camera_id} · ${ZONE_LABEL[crowd.tip_zona] ?? crowd.tip_zona} · ${fmt(crowd.suprafata_detinuta_m2)} m² deținuți`)}
      </dl>
      <details className="mt-2">
        <summary className="cursor-pointer text-white/60 hover:text-white">Omografie imagine → hartă</summary>
        <p className="mt-1 text-white/50">[lon, lat, w] = H · [u, v, 1], apoi se împarte la w. Pixelul (0, 0) e colțul stânga-sus.</p>
        <pre className="mt-1 overflow-x-auto rounded bg-night-3 p-2 text-[10px] leading-snug">{j.omografie.map((r) => r.map((v) => v.toPrecision(10)).join("  ")).join("\n")}</pre>
        <p className="mt-1 text-white/50">Varianta în metri locali (x, y):</p>
        <pre className="mt-1 overflow-x-auto rounded bg-night-3 p-2 text-[10px] leading-snug">{j.omografie_m.map((r) => r.map((v) => v.toPrecision(8)).join("  ")).join("\n")}</pre>
        <button onClick={() => { void navigator.clipboard.writeText(JSON.stringify({ camera_id: j.camera_id, omografie: j.omografie, omografie_m: j.omografie_m })); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
          className="mt-1 rounded bg-white/10 px-2 py-1 hover:bg-white/20">{copied ? "Copiat ✓" : "Copiază JSON"}</button>
      </details>
      <p className="mt-2 text-[11px] text-white/40">Cameră simulată: {plan.scene.camera.model}.</p>
    </div>
  );
}

function CellCard({ plan, index, outage, down, onSelect, onClose }: { plan: Plan; index: number; outage: Outage; down: Set<string>; onSelect: (id: string) => void; onClose: () => void }) {
  const cell = plan.grid.celule[index];
  const owner = outage.owners[index];
  return (
    <div className="mb-3 rounded-xl border border-white/20 bg-night p-3 text-xs">
      <div className="mb-1 flex items-center justify-between">
        <p className="text-sm font-semibold">Celula <span className="font-mono">{cell.id}</span></p>
        <button onClick={onClose} className="rounded-full px-2 text-white/50 hover:text-white" aria-label="Închide">✕</button>
      </div>
      <p className="text-white/55">{fmt(cell.suprafata_m2, 1)} m² liberi · pondere {cell.pondere} · centru {cell.centru[0].toFixed(6)}, {cell.centru[1].toFixed(6)}</p>
      {cell.camere.length === 0 ? <p className="mt-2 font-semibold text-red-300">Nicio cameră nu vede această celulă.</p> : (
        <table className="mt-2 w-full">
          <thead><tr className="text-left text-white/45"><th className="font-normal">cameră</th><th className="font-normal">vede</th><th className="font-normal">calitate</th><th className="font-normal">zonă</th><th className="font-normal">rol acum</th></tr></thead>
          <tbody>
            {cell.camere.map((c) => {
              const off = down.has(c.camera_id);
              return (
                <tr key={c.camera_id} className={off ? "text-white/35 line-through" : ""}>
                  <td><button onClick={() => onSelect(c.camera_id)} className="font-mono underline decoration-dotted hover:text-yellow-300">{c.camera_id}</button></td>
                  <td>{fmt(c.procent * 100)}%</td>
                  <td>{c.calitate.toFixed(2)}</td>
                  <td>{c.rol === "principala" ? "principală" : "secundară"}</td>
                  <td className="no-underline">{off ? "căzută" : c.camera_id === owner ? <b className="text-lime">proprietar</b> : "rezervă"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {cell.camere.length > 0 && !owner && <p className="mt-2 font-semibold text-red-300">Toate camerele celulei sunt căzute.</p>}
    </div>
  );
}

function DataTab({ plan }: { plan: Plan }) {
  const r = plan.report;
  const files: [string, string, string][] = [
    ["cameras.json", "/api/cameras/cameras", "poziție, orientare, câmp vizual, omografie pentru fiecare cameră"],
    ["grid.json", "/api/cameras/grid", "celulele cu camerele lor: proprietar și rezerve"],
    ["coverage_report.json", "/api/cameras/report", "procent acoperit, zone oarbe, sugestii"],
    ["scenarii/index.json", "/api/cameras/scenarii", "scenariile de aglomerație (simulate) pentru heatmap; fiecare e în scenarii/<id>.json, cu formatul snapshot-ului"],
  ];
  return (
    <div className="space-y-3 text-xs">
      <p className="rounded-lg bg-pink/15 px-3 py-2 text-white/85">Totul este <b>simulat</b>: camerele nu există, pozițiile sunt propuse de algoritm pe structurile din harta oficială, iar coordonatele GPS pornesc de la o origine fictivă ({plan.scene.georef.origine.lat}, {plan.scene.georef.origine.lon}).</p>
      <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
        <dt className="text-white/55">Suprafața festivalului (fără clădiri)</dt><dd className="font-mono">{fmt(r.suprafata_libera_m2 / 10000, 2)} ha</dd>
        <dt className="text-white/55">Acoperită de cel puțin o cameră</dt><dd className="font-mono">{pct(r.procent_acoperit)}</dd>
        <dt className="text-white/55">Acoperire ponderată (alei, scene, intrări contează mai mult)</dt><dd className="font-mono">{pct(r.procent_acoperit_ponderat)}</dd>
        <dt className="text-white/55">Celule ({plan.grid.celula_m} × {plan.grid.celula_m} m)</dt><dd className="font-mono">{fmt(r.celule_total)}</dd>
        <dt className="text-white/55">… cu proprietar</dt><dd className="font-mono">{fmt(r.celule_cu_proprietar)}</dd>
        <dt className="text-white/55">… în zona principală a unei camere</dt><dd className="font-mono">{fmt(r.celule_in_zona_principala)}</dd>
        <dt className="text-white/55">Optimizarea s-a oprit la</dt><dd className="font-mono">{r.motiv_oprire === "max_camere" ? "numărul maxim de camere" : r.motiv_oprire === "tinta_acoperire" ? "ținta de acoperire" : "câștig prea mic"}</dd>
      </dl>
      <div>
        <p className="mb-1 font-semibold">Camere pe tip de montaj</p>
        <ul className="grid grid-cols-2 gap-x-3 gap-y-0.5">
          {Object.entries(r.camere_pe_tip_montaj).sort((a, b) => b[1] - a[1]).map(([k, v]) => <li key={k} className="flex justify-between"><span className="text-white/55">{MOUNT_LABEL[k] ?? k}</span><span className="font-mono">{v}</span></li>)}
        </ul>
      </div>
      <div>
        <p className="mb-1 font-semibold">Fișierele pentru echipă <span className="font-normal text-white/45">(data/cameras/)</span></p>
        <ul className="space-y-1">
          {files.map(([name, href, what]) => (
            <li key={name}><a href={href} target="_blank" rel="noreferrer" className="block rounded-lg bg-night/70 px-2.5 py-1.5 hover:bg-night"><span className="font-mono text-pink-soft">{name}</span><span className="block text-white/50">{what}</span></a></li>
          ))}
        </ul>
      </div>
      <p className="text-white/40">Generat la {new Date(r.generat_la).toLocaleString("ro-RO")}. Parametrii sunt în data/cameras/config.json; după modificări rulează <code>npm run cameras:build</code>.</p>
    </div>
  );
}

/** Scenario dropdown, with ‹ › to step through the day. */
function ScenarioPicker({ list, value, onChange, loading, error, wide }: { list: ScenarioIndex; value: string; onChange: (id: string) => void; loading: boolean; error: boolean; wide?: boolean }) {
  const all = list.scenarii, i = all.findIndex((s) => s.id === value);
  const step = (d: number) => { const n = all[i + d]; if (n) onChange(n.id); };
  const arrow = "rounded-full px-1.5 py-0.5 text-white/70 hover:bg-white/10 hover:text-white disabled:opacity-30 disabled:hover:bg-transparent";
  return (
    <div className={`flex items-center gap-1 rounded-full border border-orange-400/50 bg-orange-500/10 py-0.5 pl-2 pr-1 text-xs text-white/85 ${wide ? "w-full" : ""}`} title="Scenariu de aglomerare (simulat)">
      <span className="shrink-0">Scenariu</span>
      <button type="button" className={arrow} disabled={i <= 0} onClick={() => step(-1)} aria-label="Scenariul anterior">‹</button>
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Scenariu de aglomerare" className={`min-w-0 rounded bg-night px-1 py-0.5 text-white ${wide ? "flex-1" : "max-w-[16rem]"}`}>
        {all.map((s) => <option key={s.id} value={s.id} title={s.descriere}>{s.nume}{s.zone_rosii ? ` · ⚠ ${s.zone_rosii}` : ""}</option>)}
      </select>
      <button type="button" className={arrow} disabled={i < 0 || i >= all.length - 1} onClick={() => step(1)} aria-label="Scenariul următor">›</button>
      {loading && <span className="shrink-0 text-white/50">se încarcă…</span>}
      {error && !loading && <span className="shrink-0 text-red-300">nu s-a putut încărca</span>}
    </div>
  );
}

function CrowdTab({ snap, crowd, down, selected, onSelect, scale, hot, picker }: { snap: SnapshotFile; crowd: CrowdField[]; down: Set<string>; selected: string | null; onSelect: (id: string) => void; scale: DensityScale; hot: CrowdSpot[]; picker: React.ReactNode }) {
  const live = crowd.filter((f) => !down.has(f.cam.camera_aplicatie));
  const people = live.reduce((s, f) => s + f.cam.persoane, 0), area = live.reduce((s, f) => s + f.cam.suprafata_detinuta_m2, 0);
  const rows = [...crowd].sort((a, b) => b.cam.densitate_max_m2 - a.cam.densitate_max_m2);
  const cellArea = snap.celula_m * snap.celula_m;
  return (
    <>
      {picker && <div className="mb-2">{picker}</div>}
      {snap.scenariu && <p className="mb-1.5 rounded-lg bg-orange-500/10 px-2.5 py-1.5 text-xs text-white/85"><b className="text-white">{snap.scenariu.nume}.</b> {snap.scenariu.descriere}</p>}
      <p className="mb-2 text-xs text-white/65">
        Snapshot <b className="text-white">{new Date(snap.ts).toLocaleString("ro-RO", { dateStyle: "medium", timeStyle: "short" })}</b> (simulat). Densitatea e calculată local, pe celule de {snap.celula_m} × {snap.celula_m} m; fiecare cameră numără oamenii doar pe celulele pe care le deține, deci nimeni nu e numărat de două ori.
      </p>
      <div className="mb-2 grid grid-cols-3 gap-1.5 text-center">
        <div className="rounded-lg bg-night/70 px-2 py-1.5"><p className="text-base font-bold">{fmt(people)}</p><p className="text-[10px] text-white/50">persoane (plafon {fmt(snap.checkin_total_zi)})</p></div>
        <div className="rounded-lg bg-night/70 px-2 py-1.5"><p className="text-base font-bold">{fmt(area ? people / area : 0, 2)}</p><p className="text-[10px] text-white/50">pers / m² în medie</p></div>
        <div className={`rounded-lg px-2 py-1.5 ${hot.length ? "bg-red-500/20 ring-1 ring-red-500/50" : "bg-night/70"}`}><p className="text-base font-bold">{hot.length}</p><p className="text-[10px] text-white/50">{hot.length === 1 ? "zonă" : "zone"} peste {fmt(scale.alert, 1)} pers/m²</p></div>
      </div>
      {hot.map((h) => (
        <button key={h.maxCell} onClick={() => h.owner && onSelect(h.owner)} className="mb-1 flex w-full items-center gap-2 rounded-lg border border-red-500/50 bg-red-500/15 px-2.5 py-1.5 text-left text-xs hover:bg-red-500/25">
          <span className="text-base">⚠</span>
          <span className="min-w-0 flex-1"><b>Risc de aglomerare: {spotName(h)}</b><span className="block text-[11px] text-white/60">până la {fmt(h.max, 2)} pers/m² · ~{fmt(h.cells.length * cellArea)} m²{h.owner ? ` · cameră ${h.field?.cam.camera_id ?? ""} (${h.owner})` : ""}</span></span>
        </button>
      ))}
      {down.size > 0 && <p className="mb-2 rounded-lg bg-red-500/10 px-2.5 py-1.5 text-xs text-red-200">{crowd.length - live.length} {crowd.length - live.length === 1 ? "cameră căzută" : "camere căzute"}: zona lor nu mai are date (gol în heatmap), oamenii de acolo nu mai sunt numărați.</p>}
      <p className="mb-1 mt-2 text-[11px] text-white/45">Camere, după cea mai aglomerată celulă (max) · media pe tot câmpul deținut</p>
      <ul className="space-y-1">
        {rows.map(({ cam: c }) => {
          const off = down.has(c.camera_aplicatie), cls = densityClass(scale, c.densitate_max_m2);
          return (
            <li key={c.camera_id}>
              <button onClick={() => onSelect(c.camera_aplicatie)} className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left ${selected === c.camera_aplicatie ? "bg-yellow-300/15 ring-1 ring-yellow-300/60" : "bg-night/70 hover:bg-night"} ${off ? "opacity-50" : ""}`}>
                <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: cls.color }} title={cls.label} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs"><b className="font-mono">{c.camera_id}</b> <span className="text-white/45">→ {c.camera_aplicatie}</span> · {ZONE_LABEL[c.tip_zona] ?? c.tip_zona}</span>
                  <span className="block text-[11px] text-white/45">{off ? "căzută: fără date" : `${fmt(c.persoane)} pers pe ${fmt(c.suprafata_detinuta_m2)} m² · medie ${fmt(c.densitate_m2, 2)}`}</span>
                </span>
                <span className="shrink-0 text-right text-xs font-semibold" style={{ color: cls.color }}>{fmt(c.densitate_max_m2, 2)}<span className="block text-[10px] font-normal text-white/40">max</span></span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-[11px] text-white/40">Fișier: data/cameras/scenarii/{snap.scenariu?.id ?? "…"}.json. Pragurile culorilor și scenariile simulate sunt în data/cameras/config.json → aglomeratie; după modificări rulează <code>npm run cameras:snapshot</code>.</p>
    </>
  );
}
