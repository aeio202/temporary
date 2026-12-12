// Crowd heatmap from a camera snapshot (SIMULATED): every camera counts the people on the ground it owns, so
// density = persoane / suprafata_detinuta_m2 on each owned field. The fields are painted, blurred a little and
// coloured, which gives the continuous gradient of the plan in Beacon ("Heatmap Nibiru v2").
// Pure code (no DOM): the web page turns the RGBA buffer into a Leaflet image or a three.js texture.
import type { MultiPoly, Pt } from "./types.ts";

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
  densitate_m2: number;
  distanta_echiv_m: number;
  culoare: string;
  intensitate: number;
  incredere: number;
  densitate_reestimata?: boolean;
  tip_zona_snapshot?: string;
}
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
  camere: SnapshotCamera[];
}

/** Density classes of the snapshot (people per m²): the colour names are the ones the snapshot uses. */
export const DENSITY_CLASSES = [
  { id: "lime", sub: 0.25, color: "#bef264", label: "liber" },
  { id: "verde", sub: 0.7, color: "#4ade80", label: "aerisit" },
  { id: "galben", sub: 1.6, color: "#facc15", label: "plin" },
  { id: "portocaliu", sub: 4, color: "#f97316", label: "aglomerat" },
  { id: "rosu", sub: Infinity, color: "#dc2626", label: "risc de aglomerare" },
] as const;
export const ALERT_DENSITY = 4;
export const densityClass = (d: number) => DENSITY_CLASSES.find((c) => d < c.sub)!;
/** intensitate in the snapshot: density relative to the alert threshold, capped at 1. */
export const densityIntensity = (d: number) => Math.min(1, d / ALERT_DENSITY);

/** Continuous colour scale used by the heatmap (stops at the class limits). */
export const DENSITY_STOPS: [number, [number, number, number]][] = [
  [0, [190, 242, 100]], [0.25, [74, 222, 128]], [0.7, [250, 204, 21]], [1.6, [249, 115, 22]], [4, [220, 38, 38]], [6, [127, 29, 29]],
];
export function densityRgb(d: number): [number, number, number] {
  const s = DENSITY_STOPS;
  if (d <= s[0][0]) return s[0][1];
  for (let i = 1; i < s.length; i++) {
    if (d < s[i][0]) {
      const [a, ca] = s[i - 1], [b, cb] = s[i], t = (d - a) / (b - a);
      return [ca[0] + (cb[0] - ca[0]) * t, ca[1] + (cb[1] - ca[1]) * t, ca[2] + (cb[2] - ca[2]) * t];
    }
  }
  return s[s.length - 1][1];
}
/** CSS gradient of the scale between 0 and `max` people/m², for legends. */
export const densityGradientCss = (max = 5) =>
  `linear-gradient(90deg,${DENSITY_STOPS.filter(([d]) => d <= max).map(([d, c]) => `rgb(${c.join(",")}) ${(d / max) * 100}%`).join(",")})`;

/** Owned fields in map metres, from the snapshot's [lat, lon] rings. */
export function snapshotFields(snap: SnapshotFile, toMap: (lat: number, lon: number) => Pt) {
  const ring = (r: number[][]) => r.slice(0, -1).map(([lat, lon]) => toMap(lat, lon));
  return snap.camere.map((c) => ({ cam: c, poly: c.camp_vizual_detinut_complet.map((p) => p.map(ring)) as MultiPoly }));
}

export interface HeatRaster {
  /** Map metres covered by the image: x0..x1 left to right, y1 (top row) .. y0 (bottom row). */
  x0: number; y0: number; x1: number; y1: number;
  width: number; height: number;
  rgba: Uint8ClampedArray<ArrayBuffer>;
}

/**
 * Paints each field with its density, blurs density and coverage with the same kernel (≈ Gaussian, three box blurs)
 * and divides, so the colour inside a field stays its own density while edges blend into the neighbours.
 */
export function heatRaster(fields: { poly: MultiPoly; d: number }[], box: [number, number, number, number], opts: { res?: number; sigma?: number; opacity?: number } = {}): HeatRaster {
  const res = opts.res ?? 0.5, sigma = opts.sigma ?? 3, opacity = opts.opacity ?? 0.85;
  const [x0, y0, x1, y1] = box;
  const width = Math.ceil((x1 - x0) / res), height = Math.ceil((y1 - y0) / res);
  const D = new Float32Array(width * height), M = new Float32Array(width * height);

  // Scanline fill, even-odd over all rings (holes included). Fields do not overlap, so plain assignment is enough.
  const xs: number[] = [];
  for (const { poly, d } of fields) {
    let minY = Infinity, maxY = -Infinity;
    for (const p of poly) for (const [, y] of p[0]) { minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    const j0 = Math.max(0, Math.floor((y1 - maxY) / res)), j1 = Math.min(height - 1, Math.ceil((y1 - minY) / res));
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
        for (let i = i0; i <= i1; i++) { D[j * width + i] = d; M[j * width + i] = 1; }
      }
    }
  }

  const r = Math.max(1, Math.round((Math.sqrt((12 * (sigma / res) ** 2) / 3 + 1) - 1) / 2));
  const bD = blur(D, width, height, r), bM = blur(M, width, height, r);
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const m = bM[i];
    if (m < 1e-3) continue;
    const [cr, cg, cb] = densityRgb(bD[i] / m);
    rgba[i * 4] = cr; rgba[i * 4 + 1] = cg; rgba[i * 4 + 2] = cb;
    rgba[i * 4 + 3] = Math.min(1, m * 1.15) * opacity * 255;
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
