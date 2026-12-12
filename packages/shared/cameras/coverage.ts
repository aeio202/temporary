// Coverage per cell (percent + quality + owner / backups) and blind zones, from the exact visible polygons.
import type { BlindZone, CamerasConfig, CameraView, CellCamera, Grid, MultiPoly, Obstacle, Scene } from "./types.ts";
import { differenceMP, distToRing, intersectMP, multiArea, multiBBox, multiCentroid, pointInMulti, polyArea, rectRing, simplifyMP, unionAll } from "./geometry.ts";
import { qualityAt } from "./camera.ts";

/**
 * Cells a polygon's boundary passes through (flags by gridRow * cols + c). Cells that are not flagged are either
 * completely inside or completely outside the polygon, so one point test settles them without a Turf call.
 */
function boundaryCells(m: MultiPoly, grid: Grid): Uint8Array {
  const flag = new Uint8Array(grid.cols * grid.rows);
  const { size, cols, rows } = grid, eps = 1e-6;
  for (const p of m) for (const ring of p) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (size / 2)));
      for (let k = 0; k < n; k++) {
        const x0 = a[0] + ((b[0] - a[0]) * k) / n, y0 = a[1] + ((b[1] - a[1]) * k) / n;
        const x1 = a[0] + ((b[0] - a[0]) * (k + 1)) / n, y1 = a[1] + ((b[1] - a[1]) * (k + 1)) / n;
        const c0 = Math.max(0, Math.floor((Math.min(x0, x1) - eps) / size)), c1 = Math.min(cols - 1, Math.floor((Math.max(x0, x1) + eps) / size));
        const r0 = Math.max(0, Math.floor((Math.min(y0, y1) - eps) / size)), r1 = Math.min(rows - 1, Math.floor((Math.max(y0, y1) + eps) / size));
        for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) flag[r * cols + c] = 1;
      }
    }
  }
  return flag;
}

/** For every cell: the cameras that see it, best first ([owner, backup 1, backup 2, ...]). */
export function cellCoverage(views: CameraView[], grid: Grid, cfg: CamerasConfig): CellCamera[][] {
  const out: CellCamera[][] = grid.cells.map(() => []);
  const { size, cols, rows, samples: S } = grid;
  const q = cfg.calitate;
  for (const v of views) {
    if (!v.vizibil.length) continue;
    const bb = multiBBox(v.vizibil);
    const flag = boundaryCells(v.vizibil, grid);
    const c0 = Math.max(0, Math.floor(bb[0] / size)), c1 = Math.min(cols - 1, Math.floor(bb[2] / size));
    const r0 = Math.max(0, Math.floor(bb[1] / size)), r1 = Math.min(rows - 1, Math.floor(bb[3] / size));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const ci = grid.index[r * cols + c];
      if (ci < 0) continue;
      const cell = grid.cells[ci];
      let procent: number, part: MultiPoly | null = null;
      if (flag[r * cols + c]) {
        part = intersectMP([[rectRing(c * size, r * size, (c + 1) * size, (r + 1) * size)]], v.vizibil);
        procent = Math.min(1, multiArea(part) / cell.arie);
      } else procent = pointInMulti(v.vizibil, cell.cx, cell.cy) ? 1 : 0;
      if (procent < q.procent_min) continue;
      // Quality: mean over the cell's sample points the camera sees (fallback: the middle of the visible part).
      let sum = 0, n = 0;
      for (let s = S.start[ci]; s < S.start[ci + 1]; s++) {
        if (part && !pointInMulti(part, S.x[s], S.y[s])) continue;
        sum += qualityAt(v.camera, cfg, S.x[s], S.y[s]); n++;
      }
      let calitate = n ? sum / n : 0;
      if (!n && part && part.length) { const [x, y] = multiCentroid(part); calitate = qualityAt(v.camera, cfg, x, y); }
      if (calitate <= 0) continue;
      out[ci].push({ camera_id: v.camera.id, procent, calitate, rol: calitate >= q.prag_principala ? "principala" : "secundara", scor: procent * calitate });
    }
  }
  for (const list of out) list.sort((a, b) => b.scor - a.scor || (a.camera_id < b.camera_id ? -1 : 1));
  return out;
}

export interface BlindResult {
  /** Union of everything the cameras see. */
  acoperit: MultiPoly;
  ariaAcoperita: number;
  procent: number;
  zone: BlindZone[];
  /** Totals include the small zones that are not listed. */
  ariaOarba: number;
  ariaNeacoperita: number;
  ariaInUmbra: number;
}

function nearestObstacle(obs: Obstacle[], x: number, y: number, maxDist: number): string | null {
  let best: Obstacle | null = null, bd = maxDist;
  for (const o of obs) {
    if (x < o.bbox[0] - bd || x > o.bbox[2] + bd || y < o.bbox[1] - bd || y > o.bbox[3] + bd) continue;
    const d = distToRing(o.ring, x, y);
    if (d < bd) { bd = d; best = o; }
  }
  return best ? best.nume : null;
}

/** Blind zones = free festival ground minus everything the cameras see, split by reason. */
export function blindZones(views: CameraView[], scene: Scene, cfg: CamerasConfig): BlindResult {
  const acoperit = unionAll(views.map((v) => v.vizibil));
  const ariaAcoperita = multiArea(acoperit);
  const blind = differenceMP(scene.liber, acoperit);
  const inField = unionAll(views.map((v) => v.teoretic));
  const neacoperit = differenceMP(blind, inField);   // no camera points there
  const umbra = intersectMP(blind, inField);         // a camera points there but something is in the way
  const zone: BlindZone[] = [];
  const add = (m: MultiPoly, motiv: BlindZone["motiv"]) => {
    for (const p of m) {
      if (polyArea(p) < cfg.zone_oarbe.arie_minima_m2) continue;
      const simple = simplifyMP([p], cfg.zone_oarbe.simplificare_m)[0] ?? p;
      const centru = multiCentroid([simple]);
      zone.push({ id: "", poly: simple, arie: polyArea(p), motiv, obstacol: motiv === "in_spatele_obstacolului" ? nearestObstacle(scene.obstacole, centru[0], centru[1], 25) : null, centru });
    }
  };
  add(neacoperit, "neacoperit");
  add(umbra, "in_spatele_obstacolului");
  zone.sort((a, b) => b.arie - a.arie);
  zone.forEach((z, i) => { z.id = `zo_${i + 1}`; });
  return { acoperit, ariaAcoperita, procent: ariaAcoperita / scene.liberArea, zone, ariaOarba: multiArea(blind), ariaNeacoperita: multiArea(neacoperit), ariaInUmbra: multiArea(umbra) };
}

/** Importance-weighted coverage: share of the cells' weight that has at least one camera. */
export function weightedCoverage(cells: CellCamera[][], grid: Grid): number {
  let tot = 0, cov = 0;
  grid.cells.forEach((cell, i) => {
    const w = cell.arie * cell.pondere;
    tot += w;
    cov += w * Math.min(1, cells[i].reduce((m, c) => Math.max(m, c.procent), 0));
  });
  return tot ? cov / tot : 0;
}
