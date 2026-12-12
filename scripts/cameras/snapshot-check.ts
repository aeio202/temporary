// Checks data/cameras/snapshot.json against the camera plan and the source snapshot. Exit code 1 if a check fails.
// Run: npm run cameras:snapshot   (or node scripts/cameras/snapshot-check.ts)
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { MultiPoly, Pt } from "../../packages/shared/cameras/types.ts";
import type { CamerasFile, SceneFile } from "../../packages/shared/cameras/live.ts";
import { differenceMP, multiArea, unionAll } from "../../packages/shared/cameras/geometry.ts";
import { densityClass, densityIntensity, type SnapshotFile } from "../../packages/shared/cameras/heatmap.ts";

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "data", "cameras");
const read = <T>(name: string): T => JSON.parse(readFileSync(join(dir, name), "utf8")) as T;
const scene = read<SceneFile>("scene.json"), cameras = read<CamerasFile>("cameras.json");
const src = read<SnapshotFile>("snapshot_sursa.json"), snap = read<SnapshotFile>("snapshot.json");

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

check("regula culoare / intensitate / distanță se verifică pe snapshot_sursa.json",
  S.every((c) => c.culoare === densityClass(c.densitate_m2).id && Math.abs(c.intensitate - densityIntensity(c.densitate_m2)) < 0.001 && Math.abs(c.distanta_echiv_m - 1 / Math.sqrt(c.persoane / c.suprafata_detinuta_m2)) < 0.006));
check("culoare, intensitate, distanta_echiv_m calculate din densitate",
  C.every((c) => c.culoare === densityClass(c.densitate_m2).id && c.intensitate === +densityIntensity(c.densitate_m2).toFixed(3) && c.distanta_echiv_m === +(1 / Math.sqrt(c.densitate_m2)).toFixed(2)));
check("persoane = densitate × suprafață deținută", snap.scalat_de_plafon || C.every((c) => c.persoane === Math.round(c.densitate_m2 * c.suprafata_detinuta_m2)));
const total = C.reduce((s, c) => s + c.persoane, 0);
check("total_persoane_camere = suma camerelor", total === snap.total_persoane_camere, `${total}`);
check("total ≤ check-in-urile zilei", total <= snap.checkin_total_zi, `${total} ≤ ${snap.checkin_total_zi}`);
check("suprafata_acoperita_m2 = suma suprafețelor deținute", snap.suprafata_acoperita_m2 === C.reduce((s, c) => s + c.suprafata_detinuta_m2, 0));
const kept = C.filter((c) => !c.densitate_reestimata);
check("densitatea păstrată din sursă unde tipul de zonă se potrivește", snap.scalat_de_plafon || kept.every((c) => c.densitate_m2 === S.find((s) => s.camera_id === c.camera_id)!.densitate_m2),
  `${kept.length} păstrate, ${C.length - kept.length} reestimate`);

console.log(fails ? `\n${fails} verificări au eșuat` : "\nToate verificările au trecut");
process.exit(fails ? 1 : 0);
