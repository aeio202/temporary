// Crowd heatmap from a camera snapshot (SIMULATED). Density is local: one value per 5 × 5 m grid cell
// (densitate_celule_m2); every camera counts the people on the cells it owns, so nobody is counted twice.
// The owned ground is painted cell by cell, blurred a little and coloured, which gives the continuous gradient of
// the plan in Beacon ("Heatmap Nibiru v2"). Pure code (no DOM): the page turns the RGBA buffer into an image/texture.
import type { CrowdConfig, CrowdScenario, CrowdSim, MultiPoly, Pt } from "./types.ts";

export interface SnapshotCamera {
  camera_id: string;
  /** Id of the camera in cameras.json (the app's plan). */
  camera_aplicatie: string;
  tip_zona: string;
  status: string;
  pozitie: { lat: number; lon: number };
  /** Outer ring of the largest owned piece, [lat, lon], closed. */
  camp_vizual_detinut: number[][];
  /** Every owned piece: [outer, ...holes], [lat, lon], closed rings. */
  camp_vizual_detinut_complet: number[][][][];
  suprafata_detinuta_m2: number;
  persoane: number;
  /** Average over the owned ground = persoane / suprafata_detinuta_m2. */
  densitate_m2: number;
  /** Densest owned cell. */
  densitate_max_m2: number;
  distanta_echiv_m: number;
  culoare: string;
  intensitate: number;
  incredere: number;
  tip_zona_snapshot?: string;
}
export interface ScaleClass { culoare: string; pana_la_pers_m2: number | null }
export interface SnapshotFile {
  ts: string;
  numarare_unica: boolean;
  simulat: boolean;
  nota: string;
  numar_camere: number;
  suprafata_acoperita_m2: number;
  suprafata_festival_m2: number;
  suprafata_libera_m2: number;
  total_persoane_camere: number;
  checkin_total_zi: number;
  scalat_de_plafon: boolean;
  scala_densitate: ScaleClass[];
  prag_alerta_pers_m2: number;
  prag_monitorizare_pers_m2: number;
  celula_m: number;
  /** People per m² of each owned cell, by grid.json cell id (rRcC). */
  densitate_celule_m2: Record<string, number>;
  camere: SnapshotCamera[];
  /** Which crowd scenario this is (data/cameras/scenarii/<id>.json). */
  scenariu?: { id: string; nume: string; descriere: string };
}
/** data/cameras/scenarii/index.json: the crowd scenarios, in time order. */
export interface ScenarioInfo {
  id: string;
  nume: string;
  ts: string;
  descriere: string;
  fisier: string;
  total_persoane_camere: number;
  checkin_total_zi: number;
  zone_rosii: number;
  scalat_de_plafon: boolean;
}
export interface ScenarioIndex { simulat: boolean; nota: string; implicit: string; scenarii: ScenarioInfo[] }

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
function merge<T>(base: T, over: unknown): T {
  if (over === undefined) return base;
  if (!isObj(base) || !isObj(over)) return over as T;
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(over)) {
    if (k.startsWith("_")) continue;
    if (v === null) delete out[k];
    else out[k] = merge(out[k], v);
  }
  return out as T;
}
/** The simulation of a scenario: its overrides on top of the common base (objects merge key by key, the rest replaces, null removes). */
export const scenarioSim = (crowd: CrowdConfig, sc: CrowdScenario): CrowdSim => merge(crowd.simulare, sc.simulare);

// ---------- colour scale ----------

const COLORS: Record<string, { color: string; rgb: [number, number, number]; label: string }> = {
  lime: { color: "#bef264", rgb: [190, 242, 100], label: "liber" },
  verde: { color: "#4ade80", rgb: [74, 222, 128], label: "aerisit" },
  galben: { color: "#facc15", rgb: [250, 204, 21], label: "plin" },
  portocaliu: { color: "#f97316", rgb: [249, 115, 22], label: "de monitorizat" },
  rosu: { color: "#dc2626", rgb: [220, 38, 38], label: "risc de aglomerare" },
};
const DARK_RED: [number, number, number] = [127, 29, 29];

export interface DensityScale {
  classes: { id: string; sub: number; color: string; label: string }[];
  /** At or above: crowding risk (red). */
  alert: number;
  /** At or above: to watch. */
  watch: number;
  /** Continuous colour stops: each class has its own colour in the middle of its range; red is reached at the alert threshold. */
  stops: [number, [number, number, number]][];
}

export function densityScale(src?: { scala_densitate?: ScaleClass[]; prag_alerta_pers_m2?: number; prag_monitorizare_pers_m2?: number } | null): DensityScale {
  const s = src?.scala_densitate?.length ? src.scala_densitate : DEFAULT_CLASSES;
  const classes = s.map((c) => ({ id: c.culoare, sub: c.pana_la_pers_m2 ?? Infinity, color: COLORS[c.culoare]?.color ?? "#ffffff", label: COLORS[c.culoare]?.label ?? c.culoare }));
  const rgb = (id: string) => COLORS[id]?.rgb ?? [255, 255, 255];
  const stops: DensityScale["stops"] = [[0, rgb(classes[0].id)]];
  classes.forEach((c, i) => {
    const lo = i ? classes[i - 1].sub : 0;
    stops.push([c.sub === Infinity ? lo : (lo + c.sub) / 2, rgb(c.id)]);
  });
  const top = stops[stops.length - 1][0];
  stops.push([top * 1.4, DARK_RED]);
  return { classes, alert: src?.prag_alerta_pers_m2 ?? top, watch: src?.prag_monitorizare_pers_m2 ?? classes[classes.length - 3]?.sub ?? top, stops };
}
/** Classes from config.json (aglomeratie.clase_pers_m2), in the file format. */
export function scaleFromConfig(limits: Record<string, number>): ScaleClass[] {
  const ids = Object.keys(COLORS);
  return ids.map((id, i) => ({ culoare: id, pana_la_pers_m2: i < ids.length - 1 ? limits[id] : null }));
}
const DEFAULT_CLASSES: ScaleClass[] = scaleFromConfig({ lime: 1, verde: 2, galben: 3.5, portocaliu: 5 });
export const DEFAULT_SCALE = densityScale({ prag_alerta_pers_m2: 5, prag_monitorizare_pers_m2: 3.5 });

export const densityClass = (scale: DensityScale, d: number) => scale.classes.find((c) => d < c.sub) ?? scale.classes[scale.classes.length - 1];
/** intensitate in the snapshot: density relative to the alert threshold, capped at 1. */
export const densityIntensity = (scale: DensityScale, d: number) => Math.min(1, d / scale.alert);
export function densityRgb(scale: DensityScale, d: number): [number, number, number] {
  const s = scale.stops;
  if (d <= s[0][0]) return s[0][1];
  for (let i = 1; i < s.length; i++) {
    if (d < s[i][0]) {
      const [a, ca] = s[i - 1], [b, cb] = s[i], t = (d - a) / (b - a);
      return [ca[0] + (cb[0] - ca[0]) * t, ca[1] + (cb[1] - ca[1]) * t, ca[2] + (cb[2] - ca[2]) * t];
    }
  }
  return s[s.length - 1][1];
}

// ---------- geometry ----------

/** Owned fields in map metres, from the snapshot's [lat, lon] rings. */
export function snapshotFields(snap: SnapshotFile, toMap: (lat: number, lon: number) => Pt) {
  const ring = (r: number[][]) => r.slice(0, -1).map(([lat, lon]) => toMap(lat, lon));
  return snap.camere.map((c) => ({ cam: c, poly: c.camp_vizual_detinut_complet.map((p) => p.map(ring)) as MultiPoly }));
}

/** A raster over map metres: column i covers x0 + [i, i+1)·res, row j covers y1 − [j, j+1)·res (row 0 = north). */
export interface RasterFrame { x0: number; y1: number; res: number; width: number; height: number }

/** Calls `cb(i, j, x, y)` for every raster pixel whose centre is inside the polygon (even-odd, holes included). */
export function scanPoly(poly: MultiPoly, f: RasterFrame, cb: (i: number, j: number, x: number, y: number) => void) {
  const { x0, y1, res, width, height } = f;
  let minY = Infinity, maxY = -Infinity;
  for (const p of poly) for (const [, y] of p[0]) { minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  const j0 = Math.max(0, Math.floor((y1 - maxY) / res)), j1 = Math.min(height - 1, Math.ceil((y1 - minY) / res));
  const xs: number[] = [];
  for (let j = j0; j <= j1; j++) {
    const yc = y1 - (j + 0.5) * res;
    xs.length = 0;
    for (const p of poly) for (const r of p) {
      for (let a = 0, b = r.length - 1; a < r.length; b = a++) {
        const [xa, ya] = r[a], [xb, yb] = r[b];
        if ((ya > yc) !== (yb > yc)) xs.push(xa + ((yc - ya) / (yb - ya)) * (xb - xa));
      }
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.ceil((xs[k] - x0) / res - 0.5)), i1 = Math.min(width - 1, Math.floor((xs[k + 1] - x0) / res - 0.5));
      for (let i = i0; i <= i1; i++) cb(i, j, x0 + (i + 0.5) * res, yc);
    }
  }
}

// ---------- heatmap raster ----------

export interface HeatRaster {
  /** Map metres covered by the image: x0..x1 left to right, y1 (top row) .. y0 (bottom row). */
  x0: number; y0: number; x1: number; y1: number;
  width: number; height: number;
  rgba: Uint8ClampedArray<ArrayBuffer>;
}

/**
 * Paints each field with its density (a number, or a function of the point for cell-level density), blurs density
 * and coverage with the same kernel (≈ Gaussian, three box blurs) and divides: the colour stays the local density
 * while the edges blend into the neighbours.
 */
export function heatRaster(fields: { poly: MultiPoly; d: number | ((x: number, y: number) => number) }[], box: [number, number, number, number], scale: DensityScale = DEFAULT_SCALE, opts: { res?: number; sigma?: number; opacity?: number } = {}): HeatRaster {
  const res = opts.res ?? 0.5, sigma = opts.sigma ?? 2.5, opacity = opts.opacity ?? 0.85, quiet = scale.classes[1]?.sub ?? 2;
  const [x0, y0, x1, y1] = box;
  const width = Math.ceil((x1 - x0) / res), height = Math.ceil((y1 - y0) / res);
  const frame: RasterFrame = { x0, y1, res, width, height };
  const D = new Float32Array(width * height), M = new Float32Array(width * height);
  for (const { poly, d } of fields) {
    // Fields do not overlap, so plain assignment is enough.
    if (typeof d === "number") scanPoly(poly, frame, (i, j) => { D[j * width + i] = d; M[j * width + i] = 1; });
    else scanPoly(poly, frame, (i, j, x, y) => { D[j * width + i] = d(x, y); M[j * width + i] = 1; });
  }
  const r = Math.max(1, Math.round((Math.sqrt((12 * (sigma / res) ** 2) / 3 + 1) - 1) / 2));
  const bD = blur(D, width, height, r), bM = blur(M, width, height, r);
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const m = bM[i];
    if (m < 1e-3) continue;
    const d = bD[i] / m, [cr, cg, cb] = densityRgb(scale, d);
    rgba[i * 4] = cr; rgba[i * 4 + 1] = cg; rgba[i * 4 + 2] = cb;
    // Quiet ground is drawn lighter, so the crowds stand out.
    rgba[i * 4 + 3] = Math.min(1, m * 1.15) * opacity * Math.min(1, 0.45 + (0.55 * d) / quiet) * 255;
  }
  return { x0, y0, x1: x0 + width * res, y1, width, height, rgba };
}

/** Three passes of a box blur of radius r, rows then columns, edges clamped. */
function blur(src: Float32Array, w: number, h: number, r: number) {
  let a = Float32Array.from(src), b = new Float32Array(src.length);
  const n = 2 * r + 1;
  const pass = (len: number, lines: number, at: (line: number, k: number) => number) => {
    for (let l = 0; l < lines; l++) {
      let s = 0;
      for (let k = -r - 1; k < r; k++) s += a[at(l, Math.min(len - 1, Math.max(0, k)))];
      for (let k = 0; k < len; k++) {
        s += a[at(l, Math.min(len - 1, k + r))] - a[at(l, Math.max(0, k - r - 1))];
        b[at(l, k)] = s / n;
      }
    }
    [a, b] = [b, a];
  };
  for (let t = 0; t < 3; t++) pass(w, h, (l, k) => l * w + k);
  for (let t = 0; t < 3; t++) pass(h, w, (l, k) => k * w + l);
  return a;
}

// ---------- hotspots ----------

export interface Hotspot { cells: number[]; max: number; at: Pt; maxCell: number }
/**
 * Groups of cells at or above `limit`; cells up to `gap` cells apart belong to the same group (one crowd split by a
 * pillar or a cell without data stays one hotspot). `density[k]` is the cell density by k = r·cols + c, NaN = no data.
 */
export function hotspots(density: Float32Array, cols: number, rows: number, cellM: number, limit: number, gap = 2): Hotspot[] {
  const seen = new Uint8Array(density.length), out: Hotspot[] = [];
  for (let k0 = 0; k0 < density.length; k0++) {
    if (seen[k0] || !(density[k0] >= limit)) continue;
    const cells: number[] = [], stack = [k0];
    seen[k0] = 1;
    let max = -Infinity, maxCell = k0, sx = 0, sy = 0;
    while (stack.length) {
      const k = stack.pop()!, r = Math.floor(k / cols), c = k % cols;
      cells.push(k);
      sx += (c + 0.5) * cellM; sy += (r + 0.5) * cellM;
      if (density[k] > max) { max = density[k]; maxCell = k; }
      for (let dr = -gap - 1; dr <= gap + 1; dr++) for (let dc = -gap - 1; dc <= gap + 1; dc++) {
        const rr = r + dr, cc = c + dc, kk = rr * cols + cc;
        if (rr >= 0 && rr < rows && cc >= 0 && cc < cols && !seen[kk] && density[kk] >= limit) { seen[kk] = 1; stack.push(kk); }
      }
    }
    out.push({ cells, max, maxCell, at: [sx / cells.length, sy / cells.length] });
  }
  return out.sort((a, b) => b.max - a.max);
}
