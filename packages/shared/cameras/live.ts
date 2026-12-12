// Runs in the browser: loads the published plan (the same JSON files the rest of the team reads) and simulates
// "camera down": which cells change owner, which lose every camera, and which ground becomes blind.
import type { BBox, MultiPoly, Pt } from "./types.ts";
import type { exportCameras, exportGrid, exportReport, exportScene } from "./export.ts";
import { bboxOverlap, DEG, differenceMP, multiArea, multiBBox, unionAll } from "./geometry.ts";

export type CamerasFile = ReturnType<typeof exportCameras>;
export type GridFile = ReturnType<typeof exportGrid>;
export type ReportFile = ReturnType<typeof exportReport>;
export type SceneFile = ReturnType<typeof exportScene>;
export type CellJson = GridFile["celule"][number];

export interface PlanCamera {
  id: string;
  /** Map metres + height. */
  x: number; y: number; h: number;
  /** Clockwise from map-up. */
  yaw: number;
  tilt: number;
  tip: string;
  loc: string;
  arie: number;
  vizibil: MultiPoly;
  teoretic: MultiPoly;
  bbox: BBox;
  json: CamerasFile[number];
}

export interface PlanZone { id: string; motiv: string; arie: number; obstacol: string | null; poly: Pt[][]; centru: Pt }
export interface PlanSuggestion { x: number; y: number; castig: number; json: ReportFile["sugestii_camere_noi"][number] }

export interface Plan {
  scene: SceneFile;
  grid: GridFile;
  report: ReportFile;
  cameras: PlanCamera[];
  byId: Map<string, PlanCamera>;
  zones: PlanZone[];
  suggestions: PlanSuggestion[];
  /** Cell index by r * coloane + c, or -1. */
  cellAt: Int32Array;
  freeArea: number;
  coveredArea: number;
  /** [lat, lon] -> map metres. */
  toMap: (lat: number, lon: number) => Pt;
  /** Map metres -> image pixels. */
  toPx: (x: number, y: number) => [number, number];
  pxToMap: (px: number, py: number) => Pt;
}

export function loadPlan(scene: SceneFile, cameras: CamerasFile, grid: GridFile, report: ReportFile): Plan {
  const { lat: lat0, lon: lon0 } = scene.georef.origine;
  const rho = scene.georef.rotatie_nord_deg * DEG, cr = Math.cos(rho), sr = Math.sin(rho);
  const kLat = 111320, kLon = 111320 * Math.cos(lat0 * DEG);
  const toMap = (lat: number, lon: number): Pt => {
    const east = (lon - lon0) * kLon, north = (lat - lat0) * kLat;
    return [east * cr - north * sr, east * sr + north * cr];
  };
  const s = scene.harta.px_pe_m, [ox, oy] = scene.harta.origine_px;
  const ring = (r: number[][]): Pt[] => r.slice(0, -1).map(([lat, lon]) => toMap(lat, lon)); // drop the closing point
  const multi = (m: number[][][][]): MultiPoly => m.map((p) => p.map(ring));

  const cams: PlanCamera[] = cameras.map((c) => {
    const vizibil = multi(c.camp_vizual_detaliat);
    return {
      id: c.camera_id, x: c.pozitie.x_m, y: c.pozitie.y_m, h: c.pozitie.inaltime_m,
      yaw: (((c.yaw_deg - scene.georef.rotatie_nord_deg) % 360) + 360) % 360, tilt: c.tilt_deg,
      tip: c.montaj.tip, loc: c.montaj.loc, arie: c.suprafata_utila_m2,
      vizibil, teoretic: multi(c.camp_teoretic), bbox: vizibil.length ? multiBBox(vizibil) : [c.pozitie.x_m, c.pozitie.y_m, c.pozitie.x_m, c.pozitie.y_m], json: c,
    };
  });
  const cellAt = new Int32Array(grid.coloane * grid.randuri).fill(-1);
  grid.celule.forEach((cell, i) => { cellAt[cell.r * grid.coloane + cell.c] = i; });

  return {
    scene, grid, report, cameras: cams, byId: new Map(cams.map((c) => [c.id, c])),
    zones: report.zone_oarbe.map((z) => ({ id: z.id, motiv: z.motiv, arie: z.suprafata_m2, obstacol: (z as { obstacol?: string }).obstacol ?? null, poly: [ring(z.poligon), ...((z as { goluri?: number[][][] }).goluri ?? []).map(ring)], centru: toMap(z.centru[0], z.centru[1]) })),
    suggestions: report.sugestii_camere_noi.map((g) => { const [x, y] = toMap(g.lat, g.lon); return { x, y, castig: g.acoperire_castigata_m2, json: g }; }),
    cellAt, freeArea: report.suprafata_libera_m2, coveredArea: report.suprafata_acoperita_m2,
    toMap, toPx: (x, y) => [ox + x * s, oy - y * s], pxToMap: (px, py) => [(px - ox) / s, (oy - py) / s],
  };
}

export interface Outage {
  /** Owner per cell after the outage (null = no camera left). */
  owners: (string | null)[];
  /** Number of live cameras per cell. */
  count: Uint8Array;
  /** Cells that had a camera and have none now. */
  orphaned: number;
  /** Cells whose owner changed to a backup camera. */
  reassigned: number;
  withOwner: number;
  /** Ground that was covered and is blind now. */
  lost: MultiPoly;
  lostArea: number;
  procent: number;
}

/** Owners, backups and blind ground when the cameras in `down` are switched off. */
export function simulateOutage(plan: Plan, down: ReadonlySet<string>): Outage {
  const cells = plan.grid.celule;
  const owners: (string | null)[] = new Array(cells.length);
  const count = new Uint8Array(cells.length);
  let orphaned = 0, reassigned = 0, withOwner = 0;
  cells.forEach((cell, i) => {
    let owner: string | null = null, n = 0;
    for (const c of cell.camere) if (!down.has(c.camera_id)) { owner ??= c.camera_id; n++; }
    owners[i] = owner; count[i] = n;
    if (owner) withOwner++;
    if (cell.proprietar && !owner) orphaned++;
    else if (owner !== cell.proprietar) reassigned++;
  });

  // A dead camera's field stays covered only where a live neighbour also sees it.
  const parts: MultiPoly[] = [];
  for (const cam of plan.cameras) {
    if (!down.has(cam.id) || !cam.vizibil.length) continue;
    const others = plan.cameras.filter((o) => !down.has(o.id) && o.vizibil.length && bboxOverlap(o.bbox, cam.bbox)).map((o) => o.vizibil);
    const lost = others.length ? differenceMP(cam.vizibil, unionAll(others)) : cam.vizibil;
    if (lost.length) parts.push(lost);
  }
  const lost = parts.length > 1 ? unionAll(parts) : parts[0] ?? [];
  const lostArea = multiArea(lost);
  return { owners, count, orphaned, reassigned, withOwner, lost, lostArea, procent: Math.max(0, plan.coveredArea - lostArea) / plan.freeArea };
}
