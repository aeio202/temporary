// Checks data/cameras/scenarii/*.json against the camera plan, the source snapshot and config.json. Exit code 1 if a check fails.
// Geometry once (it is the same in every scenario), densities and red zones per scenario.
// Run: npm run cameras:snapshot   (or node scripts/cameras/snapshot-check.ts)
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { CamerasConfig, CrowdScenario, MultiPoly, Pt } from "../../packages/shared/cameras/types.ts";
import type { CamerasFile, GridFile, SceneFile } from "../../packages/shared/cameras/live.ts";
import { differenceMP, distToRing, multiArea, pointInRing, unionAll } from "../../packages/shared/cameras/geometry.ts";
import { densityClass, densityIntensity, densityScale, hotspots, scaleFromConfig, scenarioSim, type ScenarioIndex, type SnapshotFile } from "../../packages/shared/cameras/heatmap.ts";

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "data", "cameras");
const read = <T>(name: string): T => JSON.parse(readFileSync(join(dir, name), "utf8")) as T;
const scene = read<SceneFile>("scene.json"), cameras = read<CamerasFile>("cameras.json");
const grid = read<GridFile>("grid.json"), crowd = read<CamerasConfig>("config.json").aglomeratie!;
const src = read<SnapshotFile>("snapshot_sursa.json"), index = read<ScenarioIndex>("scenarii/index.json");

const { lat: lat0, lon: lon0 } = scene.georef.origine;
const kLat = 111320, kLon = 111320 * Math.cos((lat0 * Math.PI) / 180);
const toM = ([lat, lon]: number[]): Pt => [(lon - lon0) * kLon, (lat - lat0) * kLat];
const multi = (m: number[][][][]): MultiPoly => m.map((p) => p.map((r) => r.slice(0, -1).map(toM)));

let fails = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (!ok) fails++;
  console.log(`${ok ? "OK  " : "EȘEC"}  ${name}${detail ? `  — ${detail}` : ""}`);
};

// ---------- the list ----------
const byId = new Map(crowd.scenarii.map((s) => [s.id, s]));
const I = index.scenarii;
check("index.json: aceleași scenarii ca în config.json", I.length === crowd.scenarii.length && I.every((s) => byId.has(s.id)), `${I.length} scenarii`);
check("index.json: în ordinea orei, scenariul implicit există", I.every((s, i) => !i || I[i - 1].ts <= s.ts) && index.implicit === crowd.scenariu_implicit && byId.has(index.implicit));
check("fiecare scenariu are fișierul lui", I.every((s) => s.fisier === `scenarii/${s.id}.json` && existsSync(join(dir, s.fisier))));
check("check-in-urile cresc pe parcursul zilei (sunt cumulate)", I.every((s, i) => !i || I[i - 1].checkin_total_zi <= s.checkin_total_zi), I.map((s) => s.checkin_total_zi).join(" → "));
const snaps = I.map((s) => read<SnapshotFile>(s.fisier));

// ---------- geometry: once, on the default scenario, then "the same in every scenario" ----------
const snap = snaps[I.findIndex((s) => s.id === index.implicit)];
const C = snap.camere, S = src.camere;
const app = new Map(cameras.map((c) => [c.camera_id, c]));
console.log(`\nGeometrie (scenariul implicit, ${index.implicit})`);
check("120 de camere", C.length === 120 && snap.numar_camere === 120, `${C.length}`);
const used = new Set(C.map((c) => c.camera_aplicatie));
check("fiecare cameră din plan folosită o singură dată", used.size === cameras.length && [...used].every((id) => app.has(id)));
const moved = C.filter((c) => { const a = app.get(c.camera_aplicatie)!; return a.pozitie.lat !== c.pozitie.lat || a.pozitie.lon !== c.pozitie.lon; });
check("pozițiile = cele din cameras.json", moved.length === 0, moved.map((c) => c.camera_id).join(" "));
const closed = (r: number[][]) => r.length >= 4 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1];
check("camp_vizual_detinut: poligon închis, cel puțin 3 vârfuri", C.every((c) => closed(c.camp_vizual_detinut)));
check("camp_vizual_detinut_complet: toate inelele închise", C.every((c) => c.camp_vizual_detinut_complet.every((p) => p.every(closed))));
check("camp_vizual_detinut = conturul celei mai mari bucăți", C.every((c) => JSON.stringify(c.camp_vizual_detinut) === JSON.stringify(c.camp_vizual_detinut_complet[0][0])));
const owned = C.map((c) => multi(c.camp_vizual_detinut_complet));
const areaErr = Math.max(...C.map((c, i) => Math.abs(multiArea(owned[i]) - c.suprafata_detinuta_m2)));
check("suprafata_detinuta_m2 = aria poligoanelor (±1 m²)", areaErr <= 1, `eroare max ${areaErr.toFixed(2)} m²`);
const unseen = Math.max(...C.map((c, i) => multiArea(differenceMP(owned[i], multi(app.get(c.camera_aplicatie)!.camp_vizual_detaliat)))));
check("fiecare cameră deține doar sol pe care îl vede", unseen < 0.5, `max ${unseen.toFixed(3)} m² în afara câmpului`);
const offSite = Math.max(...owned.map((m) => multiArea(differenceMP(m, scene.contur as MultiPoly))));
check("tot solul deținut e în conturul festivalului", offSite < 0.5, `max ${offSite.toFixed(3)} m² în afară`);
const sum = owned.reduce((s, m) => s + multiArea(m), 0), union = multiArea(unionAll(owned));
check("suprafețele deținute nu se suprapun (numărare unică)", sum - union < 1, `Σ ${sum.toFixed(1)} m², reuniune ${union.toFixed(1)} m²`);
const geo = (f: SnapshotFile) => JSON.stringify(f.camere.map((c) => [c.camera_id, c.camera_aplicatie, c.tip_zona, c.status, c.pozitie, c.camp_vizual_detinut_complet, c.suprafata_detinuta_m2]));
const g0 = geo(snap);
check("geometria, perechile și statusul sunt aceleași în toate scenariile", snaps.every((f) => geo(f) === g0));

// ---------- per scenario ----------
const ownedCells = grid.celule.filter((c) => c.proprietar);
const obst = scene.obstacole.filter((o) => o.tip !== "copac" && o.tip !== "etaj");
const distTo = (name: string, [x, y]: Pt) => Math.min(...obst.filter((o) => o.nume === name).map((o) => { const r = o.contur as Pt[]; return pointInRing(r, x, y) ? 0 : distToRing(r, x, y); }));
const NEAR_M = 40;
/** Highest density the scenario allows anywhere: the largest "near" value of its sources, plus noise. */
const ceiling = (sc: CrowdScenario) => {
  const sim = scenarioSim(crowd, sc);
  const ranges = [
    ...Object.values(sim.scene).flatMap((s) => [s.densitate_rest, ...(s.primii_m > 0 && s.densitate_primii_m ? [s.densitate_primii_m] : [])]),
    sim.porti.densitate, sim.baruri.densitate, sim.food_court.densitate, sim.toalete.densitate, ...(sim.zone ?? []).map((z) => z.densitate),
    sim.alei, sim.relaxare, sim.margine,
  ];
  return Math.max(...ranges.map((r) => r[0])) * (1 + sim.zgomot) + 0.01;
};

type Result = { ok: boolean; detail?: string };
const perScenario: [string, (f: SnapshotFile, sc: CrowdScenario, i: number) => Result][] = [
  ["aceleași camera_id, în aceeași ordine, ca snapshot_sursa.json", (f) => ({ ok: f.camere.map((c) => c.camera_id).join() === S.map((c) => c.camera_id).join() })],
  ["încrederea = cea din sursă × incredere_factor", (f, sc) => { const k = scenarioSim(crowd, sc).incredere_factor ?? 1; return { ok: f.camere.every((c, i) => c.incredere === Math.round(S[i].incredere * k * 100) / 100), detail: `× ${k}` }; }],
  ["ts, check-in, id și nume = config.json", (f, sc) => ({ ok: f.ts === sc.ts && f.checkin_total_zi === sc.checkin_total_zi && f.scenariu?.id === sc.id && f.scenariu?.nume === sc.nume && f.simulat === true })],
  ["scala de culori și pragurile = config.json", (f) => ({ ok: JSON.stringify(f.scala_densitate) === JSON.stringify(scaleFromConfig(crowd.clase_pers_m2)) && f.prag_alerta_pers_m2 === crowd.prag_alerta_pers_m2 && f.prag_monitorizare_pers_m2 === crowd.prag_monitorizare_pers_m2 })],
  ["fiecare celulă cu proprietar are o densitate, și doar ele", (f) => { const dc = f.densitate_celule_m2; return { ok: ownedCells.every((c) => typeof dc[c.id] === "number") && Object.keys(dc).length === ownedCells.length }; }],
  ["densitățile celulelor: între 0 și maximul surselor scenariului (+ zgomot)", (f, sc) => { const v = Object.values(f.densitate_celule_m2), top = ceiling(sc); return { ok: v.every((d) => d >= 0 && d <= top), detail: `max ${Math.max(...v)} ≤ ${top.toFixed(2)}` }; }],
  ["densitate_m2 = persoane / suprafața deținută", (f) => ({ ok: f.camere.every((c) => !c.suprafata_detinuta_m2 || Math.abs(c.densitate_m2 - c.persoane / c.suprafata_detinuta_m2) < 0.001) })],
  ["densitate_max_m2 = cea mai aglomerată celulă a camerei (cel mult)", (f) => {
    const cellsOf = new Map<string, number[]>();
    for (const c of ownedCells) (cellsOf.get(c.proprietar!) ?? cellsOf.set(c.proprietar!, []).get(c.proprietar!)!).push(f.densitate_celule_m2[c.id]);
    return { ok: f.camere.every((c) => c.densitate_max_m2 + 1e-6 >= c.densitate_m2 && c.densitate_max_m2 <= Math.max(...(cellsOf.get(c.camera_aplicatie) ?? [0])) + 0.01) };
  }],
  ["culoare, intensitate, distanta_echiv_m calculate din densitate", (f) => {
    const scale = densityScale(f);
    return { ok: f.camere.every((c) => c.culoare === densityClass(scale, c.densitate_m2).id && c.intensitate === Math.round(densityIntensity(scale, c.densitate_m2) * 1000) / 1000 && c.distanta_echiv_m === (c.densitate_m2 > 0 ? Math.round((1 / Math.sqrt(c.densitate_m2)) * 100) / 100 : 0)) };
  }],
  ["total = suma camerelor, ≤ check-in-urile până atunci", (f) => { const t = f.camere.reduce((s, c) => s + c.persoane, 0); return { ok: t === f.total_persoane_camere && t <= f.checkin_total_zi, detail: `${t} ≤ ${f.checkin_total_zi}${f.scalat_de_plafon ? " (scalat)" : ""}` }; }],
  ["suprafata_acoperita_m2 = suma suprafețelor deținute", (f) => ({ ok: f.suprafata_acoperita_m2 === f.camere.reduce((s, c) => s + c.suprafata_detinuta_m2, 0) })],
  ["index.json are totalul, zonele roșii și scalarea fișierului", (f, sc, i) => {
    const D = cells(f), spots = hotspots(D, grid.coloane, grid.randuri, grid.celula_m, densityScale(f).alert);
    return { ok: I[i].total_persoane_camere === f.total_persoane_camere && I[i].zone_rosii === spots.length && I[i].scalat_de_plafon === f.scalat_de_plafon };
  }],
  ["zonele roșii (peste pragul de alertă) sunt exact cele din config, lângă obstacolele așteptate", (f, sc) => {
    const D = cells(f), spots = hotspots(D, grid.coloane, grid.randuri, grid.celula_m, densityScale(f).alert);
    // one red zone per expected obstacle, each within NEAR_M m of it
    const free = [...spots];
    const missing = sc.zone_rosii.filter((name) => { const i = free.findIndex((h) => distTo(name, h.at) <= NEAR_M); if (i < 0) return true; free.splice(i, 1); return false; });
    const where = spots.map((h) => `${h.cells.length} celule, max ${h.max.toFixed(2)}`).join("; ");
    return { ok: !missing.length && !free.length, detail: `${spots.length}/${sc.zone_rosii.length}${sc.zone_rosii.length ? ` (${sc.zone_rosii.join(", ")})` : ""}${where ? `: ${where}` : ""}${missing.length ? ` · lipsă: ${missing.join(", ")}` : ""}${free.length ? ` · în plus: ${free.length}` : ""}` };
  }],
];
function cells(f: SnapshotFile) {
  const D = new Float32Array(grid.coloane * grid.randuri).fill(NaN);
  for (const c of ownedCells) D[c.r * grid.coloane + c.c] = f.densitate_celule_m2[c.id];
  return D;
}

console.log(`\nPe scenarii (${I.length})`);
for (const [name, fn] of perScenario) {
  const res = I.map((s, i) => ({ id: s.id, ...fn(snaps[i], byId.get(s.id)!, i) }));
  const bad = res.filter((r) => !r.ok);
  check(`[${res.length - bad.length}/${res.length}] ${name}`, !bad.length, bad.map((r) => `${r.id}${r.detail ? ` (${r.detail})` : ""}`).join("; "));
}
console.log("\nZone roșii pe scenarii");
for (const [i, s] of I.entries()) console.log(`  ${s.id.padEnd(30)} ${perScenario[perScenario.length - 1][1](snaps[i], byId.get(s.id)!, i).detail}`);

console.log(fails ? `\n${fails} verificări au eșuat` : "\nToate verificările au trecut");
process.exit(fails ? 1 : 0);
