// Crowd snapshot (SIMULATED) on the app's camera plan, for the heatmap on /staff/cameras.
//   in:  data/cameras/snapshot_sursa.json  (the team's 120 camera records: ids, status, confidence, zone types)
//        data/cameras/config.json → aglomeratie (colour scale + the 22:30 scenario)
//   out: data/cameras/snapshot.json
// For each record: pozitie = the app camera's position; camp_vizual_detinut = the ground that camera owns in the app
// (grid cells where it is "proprietar", cut to what it really sees), so owned fields never overlap and every person
// is counted once. Density is local: each 5 × 5 m cell gets a simulated value (stage front, gates, bars...), and a
// camera's persoane = Σ cell density × owned ground in the cell. A camera-wide average would hide a packed stage front.
// Run: npm run cameras:snapshot   (after npm run cameras:build; it also runs snapshot-check.ts)
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { CamerasConfig, MultiPoly, Pt } from "../../packages/shared/cameras/types.ts";
import type { CamerasFile, GridFile, ReportFile, SceneFile } from "../../packages/shared/cameras/live.ts";
import { loadPlan } from "../../packages/shared/cameras/live.ts";
import { distToRing, intersectMP, multiArea, multiCentroid, pointInRing, rectRing, ringArea, ringCentroid, unionAll } from "../../packages/shared/cameras/geometry.ts";
import { densityClass, densityIntensity, densityScale, hotspots, scaleFromConfig, scanPoly, type SnapshotCamera, type SnapshotFile } from "../../packages/shared/cameras/heatmap.ts";

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "data", "cameras");
const read = <T>(name: string): T => JSON.parse(readFileSync(join(dir, name), "utf8")) as T;
const scene = read<SceneFile>("scene.json"), grid = read<GridFile>("grid.json");
const plan = loadPlan(scene, read<CamerasFile>("cameras.json"), grid, read<ReportFile>("coverage_report.json"));
type SourceCamera = Pick<SnapshotCamera, "camera_id" | "tip_zona" | "status" | "incredere" | "densitate_m2">;
const src = read<{ ts: string; checkin_total_zi: number; camere: SourceCamera[] }>("snapshot_sursa.json");
const crowd = read<CamerasConfig>("config.json").aglomeratie;
if (!crowd) throw new Error("config.json nu are secțiunea aglomeratie");
const sim = crowd.simulare;
const scaleFile = { scala_densitate: scaleFromConfig(crowd.clase_pers_m2), prag_alerta_pers_m2: crowd.prag_alerta_pers_m2, prag_monitorizare_pers_m2: crowd.prag_monitorizare_pers_m2 };
const scale = densityScale(scaleFile);

const { lat: lat0, lon: lon0 } = scene.georef.origine;
if (scene.georef.rotatie_nord_deg !== 0) throw new Error("snapshot.ts presupune rotatie_nord_deg = 0");
const kLat = 111320, kLon = 111320 * Math.cos((lat0 * Math.PI) / 180);
const toGps = ([x, y]: Pt) => [+(lat0 + y / kLat).toFixed(7), +(lon0 + x / kLon).toFixed(7)];
const closeRing = (r: Pt[]) => [...r, r[0]].map(toGps);

// ---------- 1. ground owned by each app camera ----------
const cs = grid.celula_m;
const rowsBy = new Map<string, Map<number, number[]>>();
for (const cell of grid.celule) {
  if (!cell.proprietar) continue;
  const rows = rowsBy.get(cell.proprietar) ?? rowsBy.set(cell.proprietar, new Map()).get(cell.proprietar)!;
  (rows.get(cell.r) ?? rows.set(cell.r, []).get(cell.r)!).push(cell.c);
}
const owned = new Map<string, MultiPoly>();
for (const cam of plan.cameras) {
  const strips: MultiPoly[] = []; // runs of neighbouring cells on a row, so the union stays small
  for (const [r, cols] of rowsBy.get(cam.id) ?? []) {
    cols.sort((a, b) => a - b);
    let a = cols[0], b = cols[0];
    for (const c of [...cols.slice(1), Infinity]) {
      if (c === b + 1) { b = c; continue; }
      strips.push([[rectRing(a * cs, r * cs, (b + 1) * cs, (r + 1) * cs)]]);
      a = b = c;
    }
  }
  owned.set(cam.id, strips.length ? intersectMP(unionAll(strips), cam.vizibil).filter((p) => ringArea(p[0]) > 0.5) : []);
}

// ---------- 2. zone type of each app camera, from where its owned ground is ----------
type Obstacle = SceneFile["obstacole"][number];
const obst = scene.obstacole.filter((o) => o.tip !== "copac" && o.tip !== "etaj");
const ringOf = (o: Obstacle) => o.contur as Pt[];
const byName = (n: string) => { const o = obst.find((q) => q.nume === n); if (!o) throw new Error(`lipsește ${n} din scene.json`); return o; };
const hot = (n: string) => {
  const z = scene.zone_fierbinti.find((q) => q.nume === n);
  if (!z) throw new Error(`lipsește zona ${n} din scene.json`);
  return z as { contur?: number[][]; centru?: number[]; raza_m?: number };
};
const inHot = (n: string, [x, y]: Pt) => { const z = hot(n); return z.contur ? pointInRing(z.contur as Pt[], x, y) : Math.hypot(x - z.centru![0], y - z.centru![1]) <= z.raza_m!; };
const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const distObj = (o: Obstacle, [x, y]: Pt) => (pointInRing(ringOf(o), x, y) ? 0 : distToRing(ringOf(o), x, y));
const STAGE = { main: ringCentroid(ringOf(byName("Center Stage"))), arena: ringCentroid(ringOf(byName("Scena 02"))), promenada: ringCentroid(ringOf(byName("Scena 01"))) };
const GATES = obst.filter((o) => o.tip === "intrare").map((o) => ringCentroid(ringOf(o)));
// The crowd stands in front of a stage, not behind it: 25 m from the stage towards the site centre (Arena: its enclosure centre).
const SITE = multiCentroid(scene.contur as MultiPoly);
const front = (s: Pt): Pt => { const dx = SITE[0] - s[0], dy = SITE[1] - s[1], l = Math.hypot(dx, dy); return [s[0] + (25 * dx) / l, s[1] + (25 * dy) / l]; };
const FRONT = { main: front(STAGE.main), arena: ringCentroid(hot("Nibiru Arena").contur as Pt[]), promenada: front(STAGE.promenada) };
const GAMES = /basket|hook a duck|ring toss|colours|lobster|blockbuster|rebound|pendul|enterprise|fly tower|ferris|parc de|roller|padel|aryo gaming/i;
const playAreas = scene.incinte.filter((i) => i.model !== "perimeter").map((i) => i.contur as Pt[]);

function zoneType(p: Pt, mount: string, x: number): string {
  if (inHot("fața scenei Center Stage", p) || distObj(byName("Center Stage"), p) <= 45) return "main_stage";
  if (inHot("Nibiru Arena", p) || inHot("fața scenei Scena 02", p)) return "arena";
  if (inHot("fața scenei Scena 01", p) || distObj(byName("Scena 01"), p) <= 30) return "scena_promenada";
  const gate = Math.min(...GATES.map((g) => dist(g, p)));
  if (gate <= 22) return "poarta";
  if (gate <= 55) return "piata_intrare";
  if (playAreas.some((r) => pointInRing(r, p[0], p[1]))) return "atractii";
  let near: Obstacle | null = null, best = 15;
  for (const o of obst) { const d = distObj(o, p); if (d < best) { best = d; near = o; } }
  if (near) {
    if (near.tip === "toaleta") return "toalete";
    if (/medical/i.test(near.nume)) return "medical";
    if (/vip/i.test(near.nume)) return "vip";
    if (near.tip === "bar") return dist(p, STAGE.arena) < 110 ? "bar_arena" : "bar_main";
    if (near.tip === "atractie" || near.tip === "turn" || near.tip === "sfera" || GAMES.test(near.nume)) return "atractii";
    if (near.tip === "stand" || near.tip === "mic") return "food_court";
  }
  if (mount === "gard_perimetru" && x > 470) return "plaja"; // east fence: beach and sea are just outside
  return "promenada";
}
const coreDist = (t: string, p: Pt) =>
  t === "main_stage" || t === "bar_main" ? dist(p, FRONT.main)
  : t === "arena" || t === "bar_arena" || t === "vip" ? dist(p, FRONT.arena)
  : t === "scena_promenada" ? dist(p, FRONT.promenada)
  : t === "poarta" || t === "piata_intrare" ? Math.min(...GATES.map((g) => dist(g, p)))
  : Math.min(dist(p, FRONT.main), dist(p, FRONT.arena), dist(p, FRONT.promenada));

const app = plan.cameras.map((cam) => {
  const m = owned.get(cam.id)!, area = multiArea(m);
  const at: Pt = area > 0 ? multiCentroid(m) : [cam.x, cam.y];
  const tip = zoneType(at, cam.tip, cam.x);
  return { cam, m, area, tip, core: coreDist(tip, at) };
});
type App = (typeof app)[number];

// ---------- 3. pair records and app cameras by zone type ----------
// Same type: the record that was densest in the source goes to the camera closest to the core of that zone (stage
// front, gate...), so cam_01 stays the main stage camera. Records left over go to the cameras left over.
const group = <T>(xs: T[], key: (x: T) => string) => { const m = new Map<string, T[]>(); for (const x of xs) (m.get(key(x)) ?? m.set(key(x), []).get(key(x))!).push(x); return m; };
const recByType = group(src.camere, (r) => r.tip_zona), appByType = group(app, (a) => a.tip);
for (const l of recByType.values()) l.sort((a, b) => b.densitate_m2 - a.densitate_m2);
const pairs = new Map<SourceCamera, App>();
const waiting: App[] = [];
for (const [t, cams] of appByType) {
  cams.sort((a, b) => a.core - b.core);
  const recs = recByType.get(t) ?? [];
  cams.forEach((a, i) => (i < recs.length ? pairs.set(recs[i], a) : waiting.push(a)));
}
const left = src.camere.filter((r) => !pairs.has(r));
if (left.length !== waiting.length) throw new Error(`${left.length} înregistrări rămase, ${waiting.length} camere rămase`);
left.forEach((r, i) => pairs.set(r, waiting[i]));

// ---------- 4. simulated density of every cell (22:30, headliner on the main stage) ----------
const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t));
/** Deterministic noise in [0, 1) per cell. */
const hash = (r: number, c: number, k: number) => {
  let h = (r * 374761393 + c * 668265263 + (sim.seed + k) * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** A source with [near, far] densities up to `radius`, then fading to 0 over `fade` metres. */
const around = (d: number, radius: number, [near, far]: [number, number], fade: number) =>
  d <= radius ? lerp(near, far, d / radius) : d <= radius + fade ? lerp(far, 0, (d - radius) / fade) : 0;
const enclosing = (p: Pt) => scene.zone_fierbinti.find((z) => "contur" in z && pointInRing(z.contur as Pt[], p[0], p[1])) as { contur: Pt[] } | undefined;
const stageInfo = (name: string, openingDeg: number) => {
  const o = byName(name), at = ringCentroid(ringOf(o)), zone = enclosing(at);
  const to = zone ? ringCentroid(zone.contur) : SITE, l = dist(to, at);
  return { o, at, dir: [(to[0] - at[0]) / l, (to[1] - at[1]) / l] as Pt, cos: Math.cos(((openingDeg / 2) * Math.PI) / 180) };
};
const inFront = (st: ReturnType<typeof stageInfo>, p: Pt) => {
  const dx = p[0] - st.at[0], dy = p[1] - st.at[1], l = Math.hypot(dx, dy) || 1;
  return (dx * st.dir[0] + dy * st.dir[1]) / l >= st.cos;
};
const mainStage = stageInfo(sim.scena_principala.obstacol, sim.scena_principala.unghi_deschidere_deg);
const otherStages = sim.alte_scene.obstacole.map((n) => stageInfo(n, sim.alte_scene.unghi_deschidere_deg));
const bars = obst.filter((o) => o.tip === "bar"), food = obst.filter((o) => o.tip === "stand"), wcs = obst.filter((o) => o.tip === "toaleta");
const nearest = (list: Obstacle[], p: Pt, within: number) => { let best = Infinity; for (const o of list) { const c = ringOf(o)[0]; if (Math.abs(c[0] - p[0]) > within + 60 || Math.abs(c[1] - p[1]) > within + 60) continue; best = Math.min(best, distObj(o, p)); } return best; };
const outline = (scene.contur as MultiPoly)[0][0];

/** Density of a cell and the source that decides it (the largest one). */
function cellDensity(r: number, c: number, weight: number): { d: number; src: string } {
  const p: Pt = [(c + 0.5) * cs, (r + 0.5) * cs];
  const m = sim.scena_principala, o = sim.alte_scene;
  const relax = weight < 0.9; // grass and sand (relaxation areas)
  const edge = distToRing(outline, p[0], p[1]) <= sim.margine_m;
  let d = lerp(...(edge ? sim.margine : relax ? sim.relaxare : sim.alei), hash(r, c, 1)), src = edge ? "margine" : relax ? "relaxare" : "alei";
  const take = (v: number, label: string) => { if (v > d) { d = v; src = label; } };
  if (inFront(mainStage, p)) {
    const k = distObj(mainStage.o, p);
    take(k <= m.primii_m ? lerp(m.densitate_primii_m[0], m.densitate_primii_m[1], k / m.primii_m) : around(k - m.primii_m, m.pana_la_m - m.primii_m, m.densitate_rest, m.estompare_m), "scena_principala");
  }
  for (const st of otherStages) if (inFront(st, p)) take(around(distObj(st.o, p), o.pana_la_m, o.densitate, o.estompare_m), "alte_scene");
  take(around(Math.min(...GATES.map((g) => dist(g, p))), sim.porti.raza_m, sim.porti.densitate, sim.porti.estompare_m), "porti");
  for (const [list, q, label] of [[bars, sim.baruri, "baruri"], [food, sim.food_court, "food_court"], [wcs, sim.toalete, "toalete"]] as const)
    take(around(nearest(list, p, q.raza_m + q.estompare_m), q.raza_m, q.densitate, q.estompare_m), label);
  return { d: d * (1 + sim.zgomot * (2 * hash(r, c, 2) - 1)), src };
}
const cellD = new Float32Array(grid.coloane * grid.randuri).fill(NaN);
const bySource = new Map<string, { m2: number; people: number }>();
for (const cell of grid.celule) {
  if (!cell.proprietar) continue;
  const { d, src } = cellDensity(cell.r, cell.c, cell.pondere);
  cellD[cell.r * grid.coloane + cell.c] = d;
  const t = bySource.get(src) ?? bySource.set(src, { m2: 0, people: 0 }).get(src)!;
  t.m2 += cell.suprafata_m2; t.people += cell.suprafata_m2 * d;
}

// Round once: the counts, the file and the hotspots all use the same values.
for (let i = 0; i < cellD.length; i++) cellD[i] = Math.round(cellD[i] * 100) / 100;

// ---------- 5. people per camera: Σ cell density over its owned ground (sampled every 0.5 m) ----------
const RES = 0.5;
function count(m: MultiPoly, area: number) {
  if (!m.length) return { mean: 0, max: 0 };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of m) for (const [x, y] of p[0]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  let n = 0, sum = 0, max = 0;
  scanPoly(m, { x0, y1, res: RES, width: Math.ceil((x1 - x0) / RES), height: Math.ceil((y1 - y0) / RES) }, (_i, _j, x, y) => {
    const d = cellD[Math.floor(y / cs) * grid.coloane + Math.floor(x / cs)];
    if (Number.isNaN(d)) return;
    n++; sum += d; max = Math.max(max, d);
  });
  return { mean: n ? sum / n : 0, max, area };
}
let counts = app.map((a) => count(a.m, a.area));
let total = counts.reduce((s, k, i) => s + Math.round(k.mean * Math.round(app[i].area)), 0);
const scaled = total > src.checkin_total_zi; // more people than check-ins: scale everything down (the plan's ceiling rule)
if (scaled) {
  const k = src.checkin_total_zi / total;
  for (let i = 0; i < cellD.length; i++) cellD[i] = Math.round(cellD[i] * k * 100) / 100;
  counts = app.map((a) => count(a.m, a.area));
}

// ---------- 6. write ----------
const r2 = (x: number) => Math.round(x * 100) / 100, r3 = (x: number) => Math.round(x * 1000) / 1000;
const appIndex = new Map(app.map((a, i) => [a, i]));
const camere: SnapshotCamera[] = src.camere.map((rec) => {
  const a = pairs.get(rec)!, k = counts[appIndex.get(a)!];
  const pieces = [...a.m].sort((p, q) => ringArea(q[0]) - ringArea(p[0]));
  const area = Math.round(a.area), persoane = Math.round(k.mean * area), dens = area ? r3(persoane / area) : 0;
  return {
    camera_id: rec.camera_id,
    camera_aplicatie: a.cam.id,
    tip_zona: a.tip,
    status: rec.status,
    pozitie: { lat: a.cam.json.pozitie.lat, lon: a.cam.json.pozitie.lon },
    camp_vizual_detinut: pieces.length ? closeRing(pieces[0][0]) : [],
    camp_vizual_detinut_complet: pieces.map((p) => p.map(closeRing)),
    suprafata_detinuta_m2: area,
    persoane,
    densitate_m2: dens,
    densitate_max_m2: r2(k.max),
    distanta_echiv_m: dens > 0 ? r2(1 / Math.sqrt(dens)) : 0,
    culoare: densityClass(scale, dens).id,
    intensitate: r3(densityIntensity(scale, dens)),
    incredere: rec.incredere,
    ...(rec.tip_zona !== a.tip ? { tip_zona_snapshot: rec.tip_zona } : {}),
  };
});
total = camere.reduce((s, c) => s + c.persoane, 0);
const densitate_celule_m2: Record<string, number> = {};
for (const cell of grid.celule) { const d = cellD[cell.r * grid.coloane + cell.c]; if (!Number.isNaN(d)) densitate_celule_m2[cell.id] = r2(d); }
const out: SnapshotFile = {
  ts: src.ts,
  numarare_unica: true,
  simulat: true,
  nota:
    "SIMULAT (22:30, headliner pe scena principală). Suprafețele deținute nu se suprapun, deci fiecare om e numărat de o singură cameră. Pozițiile și câmpurile " +
    "sunt cele din planul de camere (data/cameras/cameras.json + grid.json): camp_vizual_detinut = celulele unde camera e proprietar, tăiate la ce vede efectiv " +
    "camera (conturul exterior al celei mai mari bucăți); camp_vizual_detinut_complet = toate bucățile, cu goluri. Densitatea e locală, pe celulele de 5 × 5 m " +
    "(densitate_celule_m2, aceleași id-uri ca în grid.json), simulată după config.json → aglomeratie.simulare; persoane = Σ densitatea celulei × solul deținut " +
    "în ea; densitate_m2 = media pe câmpul deținut, densitate_max_m2 = cea mai aglomerată celulă. Id-urile, statusul și încrederea vin din snapshot_sursa.json. " +
    "Generat cu npm run cameras:snapshot.",
  numar_camere: camere.length,
  suprafata_acoperita_m2: camere.reduce((s, c) => s + c.suprafata_detinuta_m2, 0),
  suprafata_festival_m2: Math.round(scene.suprafata_contur_m2),
  suprafata_libera_m2: Math.round(scene.suprafata_libera_m2),
  total_persoane_camere: total,
  checkin_total_zi: src.checkin_total_zi,
  scalat_de_plafon: scaled,
  ...scaleFile,
  celula_m: cs,
  densitate_celule_m2,
  camere,
};
writeFileSync(join(dir, "snapshot.json"), JSON.stringify(out, null, 2).replace(/\n {4}"(r\d+c\d+)": /g, ' "$1": ') + "\n");

const spots = hotspots(cellD, grid.coloane, grid.randuri, cs, scale.alert);
const tally = (xs: string[]) => [...group(xs, (x) => x)].map(([k, v]) => `${k} ${v.length}`).join(", ");
const classes = tally(Object.values(densitate_celule_m2).map((d) => densityClass(scale, d).id));
console.log("Snapshot aglomerație (SIMULAT) pe planul de camere → data/cameras/snapshot.json");
console.log(`  tipuri de zonă în plan: ${tally(app.map((a) => a.tip))}`);
console.log(`  celule pe culori: ${classes}`);
console.log(`  pe surse (înainte de plafon, aprox.): ${[...bySource].sort((p, q) => q[1].people - p[1].people).map(([k, v]) => `${k} ${Math.round(v.people)} pers / ${Math.round(v.m2)} m²`).join(", ")}`);
console.log(`  ${total} persoane pe ${out.suprafata_acoperita_m2} m² deținuți (acoperit în plan: ${plan.coveredArea} m²), plafon check-in ${src.checkin_total_zi}${scaled ? " → SCALAT" : ""}`);
console.log(`  zone peste ${scale.alert} pers/m²: ${spots.length} (${spots.map((h) => `${h.cells.length} celule, max ${h.max.toFixed(2)}`).join("; ") || "-"})`);
