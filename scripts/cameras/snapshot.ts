// Puts a crowd snapshot (SIMULATED) on the app's camera plan, for the heatmap on /staff/cameras.
//   in:  data/cameras/snapshot_sursa.json  (120 cameras with people counts, on a made-up square layout)
//   out: data/cameras/snapshot.json         (same records, on the cameras of data/cameras/cameras.json)
// For each record: pozitie = the app camera's position; camp_vizual_detinut = the ground that camera owns in the app
// (grid cells where it is "proprietar", cut to what it really sees), so owned fields never overlap and every person
// is counted once. Densities stay the snapshot's, matched by zone type; persoane = densitate × new owned area.
// Run: npm run cameras:snapshot   (after npm run cameras:build; it also runs snapshot-check.ts)
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { MultiPoly, Pt } from "../../packages/shared/cameras/types.ts";
import type { CamerasFile, GridFile, ReportFile, SceneFile } from "../../packages/shared/cameras/live.ts";
import { loadPlan } from "../../packages/shared/cameras/live.ts";
import { distToRing, intersectMP, multiArea, multiCentroid, pointInRing, rectRing, ringArea, ringCentroid, unionAll } from "../../packages/shared/cameras/geometry.ts";
import { ALERT_DENSITY, densityClass, densityIntensity, type SnapshotCamera, type SnapshotFile } from "../../packages/shared/cameras/heatmap.ts";

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "data", "cameras");
const read = <T>(name: string): T => JSON.parse(readFileSync(join(dir, name), "utf8")) as T;
const scene = read<SceneFile>("scene.json"), grid = read<GridFile>("grid.json");
const plan = loadPlan(scene, read<CamerasFile>("cameras.json"), grid, read<ReportFile>("coverage_report.json"));
type SourceCamera = Omit<SnapshotCamera, "camera_aplicatie" | "camp_vizual_detinut_complet">;
const src = read<Omit<SnapshotFile, "camere"> & { camere: SourceCamera[] }>("snapshot_sursa.json");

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
// Same type: the densest record goes to the camera closest to the core of that zone (stage front, gate...).
// An app camera with no record of its type left takes a density interpolated from that type's records, at its rank.
const group = <T>(xs: T[], key: (x: T) => string) => { const m = new Map<string, T[]>(); for (const x of xs) (m.get(key(x)) ?? m.set(key(x), []).get(key(x))!).push(x); return m; };
const recByType = group(src.camere, (r) => r.tip_zona), appByType = group(app, (a) => a.tip);
for (const l of recByType.values()) l.sort((a, b) => b.densitate_m2 - a.densitate_m2);
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
const pairs = new Map<SourceCamera, { a: App; dens: number; reest: boolean }>();
const waiting: { a: App; dens: number }[] = [];
for (const [t, cams] of appByType) {
  cams.sort((a, b) => a.core - b.core);
  const recs = recByType.get(t) ?? [], ds = recs.map((r) => r.densitate_m2);
  cams.forEach((a, i) => {
    if (i < recs.length) { pairs.set(recs[i], { a, dens: recs[i].densitate_m2, reest: false }); return; }
    if (!ds.length) { waiting.push({ a, dens: median(src.camere.map((r) => r.densitate_m2)) }); return; }
    const q = cams.length > 1 ? (i / (cams.length - 1)) * (ds.length - 1) : 0, lo = Math.floor(q), hi = Math.min(ds.length - 1, lo + 1);
    waiting.push({ a, dens: +(ds[lo] + (ds[hi] - ds[lo]) * (q - lo)).toFixed(3) });
  });
}
const left = src.camere.filter((r) => !pairs.has(r));
if (left.length !== waiting.length) throw new Error(`${left.length} înregistrări rămase, ${waiting.length} camere rămase`);
left.forEach((r, i) => pairs.set(r, { ...waiting[i], reest: true }));

// ---------- 4. write ----------
const camere: SnapshotCamera[] = src.camere.map((rec) => {
  const { a, dens, reest } = pairs.get(rec)!;
  const pieces = [...a.m].sort((p, q) => ringArea(q[0]) - ringArea(p[0]));
  const area = Math.round(a.area);
  return {
    camera_id: rec.camera_id,
    camera_aplicatie: a.cam.id,
    tip_zona: a.tip,
    status: rec.status,
    pozitie: { lat: a.cam.json.pozitie.lat, lon: a.cam.json.pozitie.lon },
    camp_vizual_detinut: pieces.length ? closeRing(pieces[0][0]) : [],
    camp_vizual_detinut_complet: pieces.map((p) => p.map(closeRing)),
    suprafata_detinuta_m2: area,
    persoane: Math.round(dens * area),
    densitate_m2: dens,
    distanta_echiv_m: +(1 / Math.sqrt(dens)).toFixed(2),
    culoare: densityClass(dens).id,
    intensitate: +densityIntensity(dens).toFixed(3),
    incredere: rec.incredere,
    ...(reest ? { densitate_reestimata: true } : {}),
    ...(rec.tip_zona !== a.tip ? { tip_zona_snapshot: rec.tip_zona } : {}),
  };
});
let total = camere.reduce((s, c) => s + c.persoane, 0);
const scaled = total > src.checkin_total_zi; // more people than check-ins: scale everything down (the plan's ceiling rule)
if (scaled) {
  const k = src.checkin_total_zi / total;
  for (const c of camere) {
    c.persoane = Math.floor(c.persoane * k);
    c.densitate_m2 = +(c.persoane / Math.max(1, c.suprafata_detinuta_m2)).toFixed(3);
    Object.assign(c, { distanta_echiv_m: +(1 / Math.sqrt(c.densitate_m2)).toFixed(2), culoare: densityClass(c.densitate_m2).id, intensitate: +densityIntensity(c.densitate_m2).toFixed(3) });
  }
  total = camere.reduce((s, c) => s + c.persoane, 0);
}
const out: SnapshotFile = {
  ts: src.ts,
  numarare_unica: true,
  simulat: true,
  nota:
    "SIMULAT. Suprafețele deținute nu se suprapun, deci fiecare om e numărat de o singură cameră. Pozițiile și câmpurile sunt cele din planul de camere " +
    "(data/cameras/cameras.json + grid.json): camp_vizual_detinut = celulele unde camera e proprietar, tăiate la ce vede efectiv camera (conturul exterior " +
    "al celei mai mari bucăți); camp_vizual_detinut_complet = toate bucățile, cu goluri. Densitățile vin din snapshot_sursa.json, potrivite pe tipul de zonă; " +
    "persoane = densitate × suprafața deținută. densitate_reestimata = tipul de zonă are în plan mai multe camere decât în snapshot, densitatea e interpolată " +
    "din valorile acelui tip. Generat cu npm run cameras:snapshot.",
  numar_camere: camere.length,
  suprafata_acoperita_m2: camere.reduce((s, c) => s + c.suprafata_detinuta_m2, 0),
  suprafata_festival_m2: Math.round(scene.suprafata_contur_m2),
  suprafata_libera_m2: Math.round(scene.suprafata_libera_m2),
  total_persoane_camere: total,
  checkin_total_zi: src.checkin_total_zi,
  scalat_de_plafon: scaled,
  camere,
};
writeFileSync(join(dir, "snapshot.json"), JSON.stringify(out, null, 2) + "\n");

const tally = (xs: string[]) => [...group(xs, (x) => x)].map(([k, v]) => `${k} ${v.length}`).join(", ");
console.log("Snapshot aglomerație (SIMULAT) pe planul de camere → data/cameras/snapshot.json");
console.log(`  tipuri de zonă în plan:     ${tally(app.map((a) => a.tip))}`);
console.log(`  tipuri de zonă în snapshot: ${tally(src.camere.map((r) => r.tip_zona))}`);
console.log(`  densitate păstrată ${camere.filter((c) => !c.densitate_reestimata).length}, reestimată ${camere.filter((c) => c.densitate_reestimata).length}`);
console.log(`  ${total} persoane pe ${out.suprafata_acoperita_m2} m² deținuți (acoperit în plan: ${plan.coveredArea} m²), plafon check-in ${src.checkin_total_zi}${scaled ? " → SCALAT" : ""}`);
console.log(`  peste ${ALERT_DENSITY} pers/m²: ${camere.filter((c) => c.densitate_m2 >= ALERT_DENSITY).map((c) => `${c.camera_id} (${c.camera_aplicatie})`).join(", ") || "-"}`);
