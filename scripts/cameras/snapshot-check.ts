// Checks data/cameras/snapshot.json against the camera plan and the source snapshot. Exit code 1 if a check fails.
// Run: npm run cameras:snapshot   (or node scripts/cameras/snapshot-check.ts)
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { CamerasConfig, MultiPoly, Pt } from "../../packages/shared/cameras/types.ts";
import type { CamerasFile, GridFile, SceneFile } from "../../packages/shared/cameras/live.ts";
import { differenceMP, distToRing, multiArea, unionAll } from "../../packages/shared/cameras/geometry.ts";
import { densityClass, densityIntensity, densityScale, hotspots, scaleFromConfig, type SnapshotFile } from "../../packages/shared/cameras/heatmap.ts";

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "data", "cameras");
const read = <T>(name: string): T => JSON.parse(readFileSync(join(dir, name), "utf8")) as T;
const scene = read<SceneFile>("scene.json"), cameras = read<CamerasFile>("cameras.json");
const grid = read<GridFile>("grid.json"), crowd = read<CamerasConfig>("config.json").aglomeratie!;
const src = read<SnapshotFile>("snapshot_sursa.json"), snap = read<SnapshotFile>("snapshot.json");
const scale = densityScale(snap);

const { lat: lat0, lon: lon0 } = scene.georef.origine;
const kLat = 111320, kLon = 111320 * Math.cos((lat0 * Math.PI) / 180);
const toM = ([lat, lon]: number[]): Pt => [(lon - lon0) * kLon, (lat - lat0) * kLat];
const multi = (m: number[][][][]): MultiPoly => m.map((p) => p.map((r) => r.slice(0, -1).map(toM)));

let fails = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (!ok) fails++;
  console.log(`${ok ? "OK  " : "EȘEC"}  ${name}${detail ? `  — ${detail}` : ""}`);
};

const C = snap.camere, S = src.camere;
const app = new Map(cameras.map((c) => [c.camera_id, c]));
check("120 de camere", C.length === 120 && snap.numar_camere === 120, `${C.length}`);
check("aceleași camera_id, în aceeași ordine, ca snapshot_sursa.json", C.map((c) => c.camera_id).join() === S.map((c) => c.camera_id).join());
check("status și încredere păstrate", C.every((c, i) => c.status === S[i].status && c.incredere === S[i].incredere));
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

// ---------- densities ----------
check("scala de culori și pragurile = config.json (aglomeratie)",
  JSON.stringify(snap.scala_densitate) === JSON.stringify(scaleFromConfig(crowd.clase_pers_m2)) && snap.prag_alerta_pers_m2 === crowd.prag_alerta_pers_m2 && snap.prag_monitorizare_pers_m2 === crowd.prag_monitorizare_pers_m2);
const ownedCells = grid.celule.filter((c) => c.proprietar);
const dc = snap.densitate_celule_m2;
check("fiecare celulă cu proprietar are o densitate, și doar ele", ownedCells.every((c) => typeof dc[c.id] === "number") && Object.keys(dc).length === ownedCells.length, `${Object.keys(dc).length} celule`);
const vals = Object.values(dc);
check("densitățile celulelor sunt plauzibile (0–8 pers/m²)", vals.every((d) => d >= 0 && d <= 8), `min ${Math.min(...vals)}, max ${Math.max(...vals)}`);
check("densitate_m2 = persoane / suprafața deținută", C.every((c) => !c.suprafata_detinuta_m2 || Math.abs(c.densitate_m2 - c.persoane / c.suprafata_detinuta_m2) < 0.001));
const cellsOf = new Map<string, number[]>();
for (const c of ownedCells) (cellsOf.get(c.proprietar!) ?? cellsOf.set(c.proprietar!, []).get(c.proprietar!)!).push(dc[c.id]);
check("densitate_max_m2 = cea mai aglomerată celulă a camerei (cel mult)", C.every((c) => c.densitate_max_m2 + 1e-6 >= c.densitate_m2 && c.densitate_max_m2 <= Math.max(...(cellsOf.get(c.camera_aplicatie) ?? [0])) + 0.01));
check("culoare, intensitate, distanta_echiv_m calculate din densitate cu scala nouă",
  C.every((c) => c.culoare === densityClass(scale, c.densitate_m2).id && c.intensitate === Math.round(densityIntensity(scale, c.densitate_m2) * 1000) / 1000 && c.distanta_echiv_m === Math.round((1 / Math.sqrt(c.densitate_m2)) * 100) / 100));
const total = C.reduce((s, c) => s + c.persoane, 0);
check("total_persoane_camere = suma camerelor", total === snap.total_persoane_camere, `${total}`);
check("total ≤ check-in-urile zilei", total <= snap.checkin_total_zi, `${total} ≤ ${snap.checkin_total_zi}${snap.scalat_de_plafon ? " (scalat)" : ""}`);
check("suprafata_acoperita_m2 = suma suprafețelor deținute", snap.suprafata_acoperita_m2 === C.reduce((s, c) => s + c.suprafata_detinuta_m2, 0));

// ---------- the 22:30 scenario ----------
const D = new Float32Array(grid.coloane * grid.randuri).fill(NaN);
for (const c of ownedCells) D[c.r * grid.coloane + c.c] = dc[c.id];
const spots = hotspots(D, grid.coloane, grid.randuri, grid.celula_m, scale.alert);
check(`o singură zonă peste ${scale.alert} pers/m² (roșie)`, spots.length === 1, spots.map((h) => `${h.cells.length} celule, max ${h.max.toFixed(2)}`).join("; "));
const stage = scene.obstacole.find((o) => o.nume === crowd.simulare.scena_principala.obstacol)!;
const near = spots.length > 0 && distToRing(stage.contur as Pt[], ...spots[0].at) < crowd.simulare.scena_principala.primii_m + 10;
check(`zona roșie e în fața scenei principale (${stage.nume})`, near);
const front = ownedCells.filter((c) => distToRing(stage.contur as Pt[], (c.c + 0.5) * grid.celula_m, (c.r + 0.5) * grid.celula_m) <= crowd.simulare.scena_principala.primii_m && dc[c.id] >= 4);
check("primii metri din fața scenei principale: 4,5–6 pers/m² (± zgomot)", front.length > 0 && front.every((c) => dc[c.id] <= 6 * (1 + crowd.simulare.zgomot) + 0.01), `${front.length} celule ≥ 4`);

console.log(fails ? `\n${fails} verificări au eșuat` : "\nToate verificările au trecut");
process.exit(fails ? 1 : 0);
