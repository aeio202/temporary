// Plans the (simulated) CCTV cameras on the Nibiru map and writes the JSON files the team uses:
//   data/cameras/cameras.json, grid.json, coverage_report.json  (+ scene.json for the web page)
// Inputs: data/cameras/config.json (all parameters) and data/cameras/official-map.json (npm run cameras:import).
// Run: npm run cameras:build
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { CamerasConfig, OfficialMap } from "../../packages/shared/cameras/index.ts";
import {
  applyH, blindZones, buildGrid, buildHeightField, buildScene, cameraView, cellCoverage, differenceMP, exportCameras, exportGrid,
  exportReport, exportScene, makeGeoref, multiArea, optimize, project, unionAll, weightedCoverage,
} from "../../packages/shared/cameras/index.ts";

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "data", "cameras");
const read = <T>(name: string): T => JSON.parse(readFileSync(join(dir, name), "utf8")) as T;
const write = (name: string, data: unknown, pretty = false) => {
  const text = JSON.stringify(data, null, pretty ? 2 : undefined);
  writeFileSync(join(dir, name), text + "\n");
  return `${name} (${(text.length / 1024).toFixed(0)} KB)`;
};
let t0 = performance.now();
const lap = (label: string) => { const t = performance.now(); console.log(`  ${label.padEnd(34)} ${((t - t0) / 1000).toFixed(1)} s`); t0 = t; };
const ha = (m2: number) => `${(m2 / 10000).toFixed(2)} ha`;
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

const cfg = read<CamerasConfig>("config.json");
const official = read<OfficialMap>("official-map.json");
const geo = makeGeoref(cfg);

console.log("Camere Nibiru (SIMULAT): planificare acoperire");
const scene = buildScene(official, cfg);
lap("scenă (contur, obstacole, montaj)");
const grid = buildGrid(scene, cfg);
lap("grid");
const hf = buildHeightField(scene, cfg);
const plan = optimize(scene, grid, hf, cfg);
lap("optimizare greedy");
const views = plan.cameras.map((c) => cameraView(c, scene, cfg));
lap("câmpuri vizuale (umbre exacte)");
const cells = cellCoverage(views, grid, cfg);
lap("acoperire pe celule (Turf)");
const blind = blindZones(views, scene, cfg);
lap("zone oarbe");

// Exact area each suggestion would add, one after the other.
let covered = blind.acoperit;
for (const s of plan.suggestions) {
  const v = cameraView({ id: "sugestie", punct: "", tipMontaj: s.tip, loc: s.loc, x: s.x, y: s.y, h: s.h, yaw: s.yaw, tilt: s.tilt }, scene, cfg);
  s.castig_m2 = multiArea(differenceMP(v.vizibil, covered));
  covered = unionAll([covered, v.vizibil]);
}
lap("sugestii");

// Self-check of the homographies: a ground point projected into the image must come back to itself.
let worst = 0;
for (const v of views) {
  for (const [u, w] of [[960, 540], [200, 900], [1700, 300], [960, 1000]]) {
    const [x, y] = applyH(v.H, u, w);
    const p = project(v.camera, cfg, x, y);
    if (p) worst = Math.max(worst, Math.hypot(p.u - u, p.v - w));
  }
}

const owners = cells.filter((l) => l.length).length;
const primary = cells.filter((l) => l.some((c) => c.rol === "principala")).length;
const ponderat = weightedCoverage(cells, grid);
const byMount: Record<string, number> = {};
for (const c of plan.cameras) byMount[c.tipMontaj] = (byMount[c.tipMontaj] ?? 0) + 1;

const files = [
  write("scene.json", exportScene(scene, views, cfg)),
  write("cameras.json", exportCameras(views, cells, cfg, geo)),
  write("grid.json", exportGrid(grid, cells, cfg, geo)),
  write("coverage_report.json", exportReport(blind, plan.suggestions, {
    procent_acoperit_ponderat: Math.round(ponderat * 10000) / 10000,
    numar_camere: plan.cameras.length,
    motiv_oprire: plan.motivOprire,
    camere_pe_tip_montaj: byMount,
    celule_total: grid.cells.length,
    celule_cu_proprietar: owners,
    celule_in_zona_principala: primary,
    generat_la: new Date().toISOString(),
  }, scene, geo), true),
];
lap("scriere fișiere");

const mounts = scene.puncteMontare;
console.log(`
Festival:   contur ${ha(scene.conturArea)}, liber (fără clădiri) ${ha(scene.liberArea)}
Obstacole:  ${scene.obstacole.filter((o) => o.z0 === 0).length} solide + ${scene.obstacole.filter((o) => o.z0 > 0).length} copaci, ${scene.incinte.length} incinte deschise
Montaj:     ${mounts.filter((m) => !m.sintetic).length} puncte reale (${[...new Set(mounts.filter((m) => !m.sintetic).map((m) => m.tip))].map((t) => `${t} ${mounts.filter((m) => m.tip === t).length}`).join(", ")}) + ${mounts.filter((m) => m.sintetic).length} stâlpi noi posibili (doar pentru sugestii)
Grid:       ${grid.cols} × ${grid.rows} celule de ${grid.size} m, ${grid.cells.length} în festival, ${grid.samples.x.length} puncte de eșantionare
Camere:     ${plan.cameras.length} din ${plan.candidati} candidați (oprire: ${plan.motivOprire}) — ${Object.entries(byMount).map(([k, v]) => `${k} ${v}`).join(", ")}
Acoperire:  ${pct(blind.procent)} din suprafață (${ha(blind.ariaAcoperita)}), ${pct(ponderat)} ponderat; estimarea optimizatorului: ${pct(plan.acoperire)} / ${pct(plan.acoperirePonderata)}
Celule:     ${owners} cu proprietar, ${primary} în zona principală a cel puțin unei camere
Zone oarbe: ${blind.zone.length} listate (≥ ${cfg.zone_oarbe.arie_minima_m2} m²): neacoperit ${ha(blind.ariaNeacoperita)}, în spatele obstacolelor ${ha(blind.ariaInUmbra)}
Sugestii:   ${plan.suggestions.map((s) => `${s.sintetic ? "stâlp nou" : s.tip} +${s.castig_m2.toFixed(0)} m²`).join(", ") || "—"}
Omografii:  eroare maximă dus-întors ${worst.toExponential(1)} px
Fișiere:    ${files.join(", ")}`);
