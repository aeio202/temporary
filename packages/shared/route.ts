// Walking routes on the map image. The walk grid (data/walkgrid.bin, built by scripts/build-walkgrid.py)
// has one byte per CELL×CELL block: 0 = blocked, 1 = walkway (preferred), 4 = lawn (walkable, costlier).
// A* with an octile heuristic, then line-of-sight smoothing so routes look like paths, not staircases.

export interface WalkGrid {
  cell: number;
  width: number;
  height: number;
  data: Uint8Array;
}

export interface Route {
  /** Polyline in image pixels, from the user to the target. */
  points: [number, number][];
  /** Length of the polyline in image pixels. */
  lengthPx: number;
}

const SQRT2 = Math.SQRT2;

/** Nearest walkable cell to (cx, cy), searching outwards in square rings. */
function snap(g: WalkGrid, cx: number, cy: number, maxR = 60): number {
  cx = Math.max(0, Math.min(g.width - 1, cx));
  cy = Math.max(0, Math.min(g.height - 1, cy));
  if (g.data[cy * g.width + cx]) return cy * g.width + cx;
  for (let r = 1; r <= maxR; r++) {
    let best = -1;
    let bestD = Infinity;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= g.width || y >= g.height || !g.data[y * g.width + x]) continue;
        const d = dx * dx + dy * dy;
        if (d < bestD) { bestD = d; best = y * g.width + x; }
      }
    }
    if (best >= 0) return best;
  }
  return -1;
}

/** Binary min-heap of (priority, node) stored in parallel typed arrays. */
class Heap {
  private pri = new Float64Array(1024);
  private node = new Int32Array(1024);
  size = 0;
  push(p: number, n: number) {
    if (this.size === this.pri.length) {
      const np = new Float64Array(this.size * 2); np.set(this.pri); this.pri = np;
      const nn = new Int32Array(this.size * 2); nn.set(this.node); this.node = nn;
    }
    let i = this.size++;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.pri[parent] <= p) break;
      this.pri[i] = this.pri[parent]; this.node[i] = this.node[parent]; i = parent;
    }
    this.pri[i] = p; this.node[i] = n;
  }
  pop(): number {
    const top = this.node[0];
    const lp = this.pri[--this.size];
    const ln = this.node[this.size];
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= this.size) break;
      if (c + 1 < this.size && this.pri[c + 1] < this.pri[c]) c++;
      if (this.pri[c] >= lp) break;
      this.pri[i] = this.pri[c]; this.node[i] = this.node[c]; i = c;
    }
    this.pri[i] = lp; this.node[i] = ln;
    return top;
  }
}

/** Every cell on the segment a→b (Bresenham) is walkable and no costlier than `maxCost`. */
function lineOfSight(g: WalkGrid, a: number, b: number, maxCost: number): boolean {
  let x0 = a % g.width, y0 = (a / g.width) | 0;
  const x1 = b % g.width, y1 = (b / g.width) | 0;
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    const c = g.data[y0 * g.width + x0];
    if (!c || c > maxCost) return false;
    if (x0 === x1 && y0 === y1) return true;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}

export function findRoute(g: WalkGrid, from: { x: number; y: number }, to: { x: number; y: number }): Route | null {
  const W = g.width;
  const s = snap(g, Math.floor(from.x / g.cell), Math.floor(from.y / g.cell));
  const t = snap(g, Math.floor(to.x / g.cell), Math.floor(to.y / g.cell));
  if (s < 0 || t < 0) return null;
  const tx = t % W, ty = (t / W) | 0;
  const n = g.width * g.height;
  const gScore = new Float64Array(n).fill(Infinity);
  const came = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const heap = new Heap();
  gScore[s] = 0;
  heap.push(0, s);
  const h = (i: number) => {
    const dx = Math.abs((i % W) - tx), dy = Math.abs(((i / W) | 0) - ty);
    return dx + dy + (SQRT2 - 2) * Math.min(dx, dy);
  };
  let found = s === t;
  while (heap.size && !found) {
    const cur = heap.pop();
    if (closed[cur]) continue;
    if (cur === t) { found = true; break; }
    closed[cur] = 1;
    const cx = cur % W, cy = (cur / W) | 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= g.height) continue;
        const ni = ny * W + nx;
        const cost = g.data[ni];
        if (!cost || closed[ni]) continue;
        // no corner cutting through blocked cells
        if (dx && dy && (!g.data[cy * W + nx] || !g.data[ny * W + cx])) continue;
        const ng = gScore[cur] + (dx && dy ? SQRT2 : 1) * cost;
        if (ng < gScore[ni]) {
          gScore[ni] = ng;
          came[ni] = cur;
          heap.push(ng + h(ni), ni);
        }
      }
    }
  }
  if (!found) return null;

  const cells: number[] = [t];
  while (cells[cells.length - 1] !== s) cells.push(came[cells[cells.length - 1]]);
  cells.reverse();

  // String pulling: from each anchor, jump to the farthest cell still in line of sight
  // (never crossing terrain costlier than what the A* path itself used on that stretch).
  const kept: number[] = [cells[0]];
  let i = 0;
  while (i < cells.length - 1) {
    let maxCost = g.data[cells[i]];
    let best = i + 1;
    for (let j = i + 1; j < cells.length; j++) {
      maxCost = Math.max(maxCost, g.data[cells[j]]);
      if (lineOfSight(g, cells[i], cells[j], maxCost)) best = j;
      else if (j - best > 40) break;
    }
    kept.push(cells[best]);
    i = best;
  }

  const center = (c: number): [number, number] => [((c % W) + 0.5) * g.cell, (((c / W) | 0) + 0.5) * g.cell];
  const points: [number, number][] = [[from.x, from.y], ...kept.map(center), [to.x, to.y]];
  let lengthPx = 0;
  for (let k = 1; k < points.length; k++) lengthPx += Math.hypot(points[k][0] - points[k - 1][0], points[k][1] - points[k - 1][1]);
  return { points, lengthPx };
}
