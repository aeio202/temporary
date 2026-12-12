// The JSON files the rest of the team reads (data/cameras/*.json). Field names follow the team contract; anything
// beyond the contract is additive (extra keys only, nothing renamed).
import type { CamerasConfig, CameraView, CellCamera, Grid, MultiPoly, Ring, Scene, Suggestion } from "./types.ts";
import type { BlindResult } from "./coverage.ts";
import type { Georef } from "./georef.ts";
import { round } from "./georef.ts";
import { matMul } from "./camera.ts";
import { polyArea } from "./geometry.ts";

type LatLon = [number, number];

const ringGps = (geo: Georef, r: Ring): LatLon[] => {
  const out = r.map(([x, y]) => { const [lat, lon] = geo.mapToGps(x, y); return [round(lat, 7), round(lon, 7)] as LatLon; });
  if (out.length) out.push(out[0]); // closed ring, as in the contract example
  return out;
};
const multiGps = (geo: Georef, m: MultiPoly) => m.map((p) => p.map((r) => ringGps(geo, r)));
const ringM = (r: Ring) => r.map(([x, y]) => [round(x, 2), round(y, 2)]);

export function exportCameras(views: CameraView[], cells: CellCamera[][], cfg: CamerasConfig, geo: Georef) {
  const owned = new Map<string, number>();
  for (const list of cells) if (list.length) owned.set(list[0].camera_id, (owned.get(list[0].camera_id) ?? 0) + 1);
  return views.map((v) => {
    const c = v.camera;
    const [lat, lon] = geo.mapToGps(c.x, c.y);
    // Simple outline = the largest visible piece, without its holes. The exact shape is camp_vizual_detaliat.
    const main = v.vizibil.slice().sort((a, b) => polyArea(b) - polyArea(a))[0];
    return {
      camera_id: c.id,
      pozitie: { lat: round(lat, 7), lon: round(lon, 7), x_m: round(c.x, 2), y_m: round(c.y, 2), inaltime_m: round(c.h, 2) },
      yaw_deg: round(geo.yawToCompass(c.yaw), 1),
      tilt_deg: round(c.tilt, 1),
      fov_h_deg: cfg.camera.fov_h_deg,
      fov_v_deg: cfg.camera.fov_v_deg,
      distanta_max_m: cfg.camera.distanta_max_m,
      camp_vizual: main ? ringGps(geo, main[0]) : [],
      omografie: matMul(geo.metresToLonLat, v.H),
      suprafata_utila_m2: round(v.arie, 1),
      // ---- beyond the contract ----
      simulat: true,
      montaj: { tip: c.tipMontaj, loc: c.loc, punct_id: c.punct },
      rezolutie_px: cfg.camera.rezolutie_px,
      omografie_m: v.H,
      camp_vizual_detaliat: multiGps(geo, v.vizibil),
      camp_teoretic: multiGps(geo, v.teoretic),
      celule_proprietar: owned.get(c.id) ?? 0,
    };
  });
}

export function exportGrid(grid: Grid, cells: CellCamera[][], cfg: CamerasConfig, geo: Georef) {
  return {
    celula_m: grid.size,
    origine: { lat: cfg.georef.origine.lat, lon: cfg.georef.origine.lon },
    // ---- beyond the contract ----
    simulat: true,
    rotatie_nord_deg: cfg.georef.rotatie_nord_deg,
    coloane: grid.cols,
    randuri: grid.rows,
    conventie: "Celula rRcC acoperă x_m ∈ [C·celula_m, (C+1)·celula_m) și y_m ∈ [R·celula_m, (R+1)·celula_m), unde x_m / y_m sunt metri spre est / nord față de origine (R crește spre nord). Pentru un punct: C = floor(x_m / celula_m), R = floor(y_m / celula_m). Coordonatele sunt [lat, lon]. proprietar = camera cu cel mai mare scor (procent × calitate); rezerve = următoarele, în ordine.",
    prag_principala: cfg.calitate.prag_principala,
    celule: grid.cells.map((cell, i) => {
      const [lat, lon] = geo.mapToGps(cell.cx, cell.cy);
      const list = cells[i];
      return {
        id: cell.id,
        centru: [round(lat, 7), round(lon, 7)],
        suprafata_m2: round(cell.arie, 2),
        camere: list.map((c) => ({ camera_id: c.camera_id, procent: round(c.procent, 3), calitate: round(c.calitate, 3), rol: c.rol })),
        proprietar: list.length ? list[0].camera_id : null,
        rezerve: list.slice(1).map((c) => c.camera_id),
        r: cell.r,
        c: cell.c,
        pondere: round(cell.pondere, 2),
      };
    }),
  };
}

export interface ReportExtra {
  procent_acoperit_ponderat: number;
  numar_camere: number;
  motiv_oprire: string;
  camere_pe_tip_montaj: Record<string, number>;
  celule_total: number;
  celule_cu_proprietar: number;
  celule_in_zona_principala: number;
  generat_la: string;
}

export function exportReport(blind: BlindResult, suggestions: Suggestion[], extra: ReportExtra, scene: Scene, geo: Georef) {
  return {
    procent_acoperit: round(blind.procent, 4),
    zone_oarbe: blind.zone.map((z) => {
      const [lat, lon] = geo.mapToGps(z.centru[0], z.centru[1]);
      return {
        id: z.id,
        poligon: ringGps(geo, z.poly[0]),
        suprafata_m2: round(z.arie, 1),
        motiv: z.motiv,
        // ---- beyond the contract ----
        ...(z.poly.length > 1 ? { goluri: z.poly.slice(1).map((r) => ringGps(geo, r)) } : {}),
        ...(z.obstacol ? { obstacol: z.obstacol } : {}),
        centru: [round(lat, 7), round(lon, 7)],
      };
    }),
    sugestii_camere_noi: suggestions.map((s) => {
      const [lat, lon] = geo.mapToGps(s.x, s.y);
      return {
        lat: round(lat, 7), lon: round(lon, 7), acoperire_castigata_m2: round(s.castig_m2, 1),
        // ---- beyond the contract ----
        tip_montaj: s.tip, loc: s.loc, stalp_nou: s.sintetic, inaltime_m: s.h, yaw_deg: round(geo.yawToCompass(s.yaw), 1), tilt_deg: s.tilt,
      };
    }),
    // ---- beyond the contract ----
    simulat: true,
    suprafata_libera_m2: round(scene.liberArea, 0),
    suprafata_acoperita_m2: round(blind.ariaAcoperita, 0),
    suprafata_oarba_m2: round(blind.ariaOarba, 0),
    suprafata_neacoperita_m2: round(blind.ariaNeacoperita, 0),
    suprafata_in_spatele_obstacolelor_m2: round(blind.ariaInUmbra, 0),
    ...extra,
  };
}

/** Everything the web page needs to draw the scene (map metres; the page converts to image pixels). */
export function exportScene(scene: Scene, views: CameraView[], cfg: CamerasConfig) {
  const usedBy = new Map<string, string[]>();
  for (const v of views) usedBy.set(v.camera.punct, [...(usedBy.get(v.camera.punct) ?? []), v.camera.id]);
  return {
    simulat: true,
    sursa_harta: "harta oficială nibiru.net/harta (vezi official-map.json)",
    unitati: "metri locali: x spre dreapta, y în sus pe imaginea hărții, origine = harta.origine_px. px = origine_px[0] + x·px_pe_m, py = origine_px[1] − y·px_pe_m",
    harta: { imagine: cfg.harta.imagine, latime_px: cfg.harta.latime_px, inaltime_px: cfg.harta.inaltime_px, px_pe_m: cfg.harta.px_pe_m, origine_px: cfg.harta.origine_px },
    georef: { origine: cfg.georef.origine, rotatie_nord_deg: cfg.georef.rotatie_nord_deg },
    camera: cfg.camera,
    grid: { celula_m: cfg.grid.celula_m },
    calitate: cfg.calitate,
    suprafata_contur_m2: round(scene.conturArea, 0),
    suprafata_libera_m2: round(scene.liberArea, 0),
    contur: scene.contur.map((p) => p.map(ringM)),
    obstacole: scene.obstacole.map((o) => ({ id: o.id, nume: o.nume, tip: o.tip, z0: o.z0, z1: o.z1, contur: ringM(o.ring) })),
    incinte: scene.incinte.map((e) => ({ id: e.id, nume: e.nume, model: e.model, contur: ringM(e.ring) })),
    zone_fierbinti: scene.zoneFierbinti.map((z) => ({ nume: z.nume, pondere: z.pondere, ...(z.poly ? { contur: ringM(z.poly[0]) } : { centru: [round(z.centru![0], 2), round(z.centru![1], 2)], raza_m: round(z.raza!, 1) }) })),
    puncte_montare: scene.puncteMontare.map((m) => ({ id: m.id, tip: m.tip, loc: m.nume, x: round(m.x, 2), y: round(m.y, 2), inaltime_m: m.inaltimi[0], stalp_nou: m.sintetic, camere: usedBy.get(m.id) ?? [] })),
  };
}
