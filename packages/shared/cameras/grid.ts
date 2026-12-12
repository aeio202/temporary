// The festival split into square cells (aligned with the map), plus the sample points the optimiser works on.
import type { CamerasConfig, Cell, Grid, MultiPoly, Obstacle, Scene } from "./types.ts";
import { bboxOverlap, differenceMP, intersectMP, multiArea, pointInMulti, pointInPoly, pointInRing, rectRing, unionAll } from "./geometry.ts";

/** r = floor(y / size), c = floor(x / size): rows grow upwards on the map (north in the default georeference). */
export const cellId = (r: number, c: number) => `r${r}c${c}`;

export function buildGrid(scene: Scene, cfg: CamerasConfig): Grid {
  const size = cfg.grid.celula_m;
  const n = cfg.grid.esantioane_pe_latura;
  const [minX, minY, maxX, maxY] = scene.bbox;
  if (minX < 0 || minY < 0) throw new Error(`Conturul iese în stânga/jos față de origine (${minX.toFixed(1)}, ${minY.toFixed(1)} m): mută config.harta.origine_px.`);
  const cols = Math.ceil(maxX / size), rows = Math.ceil(maxY / size);
  const solid = scene.obstacole.filter((o) => o.z0 === 0);

  // Which cells does a contour edge pass through, and which solid obstacles overlap each cell?
  const edge = new Uint8Array(cols * rows);
  for (const p of scene.contur) for (const ring of p) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (size / 4)));
      for (let k = 0; k <= steps; k++) {
        const c = Math.floor((a[0] + ((b[0] - a[0]) * k) / steps) / size), r = Math.floor((a[1] + ((b[1] - a[1]) * k) / steps) / size);
        // Mark the neighbours too: an edge running exactly along a cell border belongs to both sides.
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
          const rr = r + dr, cc = c + dc;
          if (rr >= 0 && rr < rows && cc >= 0 && cc < cols) edge[rr * cols + cc] = 1;
        }
      }
    }
  }
  const local: Obstacle[][] = Array.from({ length: cols * rows }, () => []);
  for (const o of solid) {
    const c0 = Math.max(0, Math.floor(o.bbox[0] / size)), c1 = Math.min(cols - 1, Math.floor(o.bbox[2] / size));
    const r0 = Math.max(0, Math.floor(o.bbox[1] / size)), r1 = Math.min(rows - 1, Math.floor(o.bbox[3] / size));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) local[r * cols + c].push(o);
  }

  // Row strips of the contour, so boundary cells are clipped against a small polygon instead of the whole festival.
  const strips = new Map<number, MultiPoly>();
  const strip = (r: number) => {
    let s = strips.get(r);
    if (!s) { s = intersectMP(scene.contur, [[rectRing(0, r * size, cols * size, (r + 1) * size)]]); strips.set(r, s); }
    return s;
  };

  const weightAt = (x: number, y: number) => {
    let w = -1;
    for (const s of scene.suprafete) {
      if (x < s.bbox[0] || x > s.bbox[2] || y < s.bbox[1] || y > s.bbox[3]) continue;
      const sw = cfg.ponderi.suprafete[s.tip] ?? cfg.ponderi.implicit;
      if (sw > w && pointInPoly(s.poly, x, y)) w = sw;
    }
    if (w < 0) w = cfg.ponderi.implicit;
    let hot = 1;
    for (const z of scene.zoneFierbinti) {
      if (z.pondere <= hot) continue;
      if (z.poly ? pointInPoly(z.poly, x, y) : Math.hypot(x - z.centru![0], y - z.centru![1]) <= z.raza!) hot = z.pondere;
    }
    return w * hot;
  };

  const cells: Cell[] = [];
  const index = new Int32Array(cols * rows).fill(-1);
  const sx: number[] = [], sy: number[] = [], sc: number[] = [], sw: number[] = [], sa: number[] = [];
  const start: number[] = [];
  const full = size * size;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const k = r * cols + c;
      const x0 = c * size, y0 = r * size;
      const obs = local[k];
      if (!edge[k] && !pointInMulti(scene.contur, x0 + size / 2, y0 + size / 2)) continue; // wholly outside

      // Valid sample points: inside the festival and not inside a solid obstacle.
      const pts: [number, number][] = [];
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const x = x0 + ((i + 0.5) * size) / n, y = y0 + ((j + 0.5) * size) / n;
        if (edge[k] && !pointInMulti(scene.contur, x, y)) continue;
        if (obs.some((o) => x >= o.bbox[0] && x <= o.bbox[2] && y >= o.bbox[1] && y <= o.bbox[3] && pointInRing(o.ring, x, y))) continue;
        pts.push([x, y]);
      }
      if (!pts.length) continue;

      // Exact free area (Turf) only where something cuts the cell.
      let arie = full;
      if (edge[k] || obs.length) {
        const sq: MultiPoly = [[rectRing(x0, y0, x0 + size, y0 + size)]];
        let free = edge[k] ? intersectMP(sq, strip(r)) : sq;
        const cut = obs.filter((o) => bboxOverlap(o.bbox, [x0, y0, x0 + size, y0 + size]));
        if (free.length && cut.length) free = differenceMP(free, unionAll(cut.map((o) => [[o.ring]] as MultiPoly)));
        arie = multiArea(free);
      }
      if (arie < cfg.grid.arie_minima_utila * full) continue;

      let wsum = 0;
      const ws = pts.map(([x, y]) => { const w = weightAt(x, y); wsum += w; return w; });
      const ci = cells.length;
      index[k] = ci;
      start.push(sx.length);
      cells.push({ id: cellId(r, c), r, c, cx: x0 + size / 2, cy: y0 + size / 2, arie, pondere: wsum / pts.length });
      pts.forEach(([x, y], i) => { sx.push(x); sy.push(y); sc.push(ci); sa.push(arie / pts.length); sw.push((ws[i] * arie) / pts.length); });
    }
  }
  start.push(sx.length);

  return {
    size, cols, rows, cells, index,
    samples: { x: Float32Array.from(sx), y: Float32Array.from(sy), cell: Int32Array.from(sc), w: Float32Array.from(sw), area: Float32Array.from(sa), start: Int32Array.from(start) },
  };
}

/** Index of the cell under a point (map metres), or -1. */
export function cellAt(grid: Grid, x: number, y: number): number {
  const c = Math.floor(x / grid.size), r = Math.floor(y / grid.size);
  if (c < 0 || r < 0 || c >= grid.cols || r >= grid.rows) return -1;
  return grid.index[r * grid.cols + c];
}
