// Planar geometry in map metres: small helpers + Turf wrappers for the boolean operations.
// Turf's union / intersect / difference are planar, so they run directly on metre coordinates. Turf's `area` and
// `buffer` are geodesic, so for those the metres are first written as tiny degrees at the equator (1° = 111 319.49 m
// in every direction there), which makes them exact for our purposes.
import { area as turfArea, buffer as turfBuffer, difference as turfDifference, featureCollection, intersect as turfIntersect, multiPolygon, simplify as turfSimplify, union as turfUnion } from "@turf/turf";
import type { BBox, MultiPoly, Poly, Pt, Ring } from "./types.ts";

export const DEG = Math.PI / 180;
const M_PER_DEG = 111319.49079327357; // Turf's earth radius (6 371 008.8 m is used by area; see areaTurf)

// ---------- rings ----------

/** Signed area (positive = counter-clockwise). */
export function ringSignedArea(r: Ring): number {
  let s = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += r[j][0] * r[i][1] - r[i][0] * r[j][1];
  return s / 2;
}
export const ringArea = (r: Ring) => Math.abs(ringSignedArea(r));
export const polyArea = (p: Poly) => p.reduce((s, r, i) => s + (i === 0 ? 1 : -1) * ringArea(r), 0);
export const multiArea = (m: MultiPoly) => m.reduce((s, p) => s + polyArea(p), 0);

export function ringBBox(r: Ring): BBox {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const [x, y] of r) { if (x < a) a = x; if (y < b) b = y; if (x > c) c = x; if (y > d) d = y; }
  return [a, b, c, d];
}
export function multiBBox(m: MultiPoly): BBox {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const p of m) { const q = ringBBox(p[0]); if (q[0] < a) a = q[0]; if (q[1] < b) b = q[1]; if (q[2] > c) c = q[2]; if (q[3] > d) d = q[3]; }
  return [a, b, c, d];
}
export const bboxOverlap = (p: BBox, q: BBox) => p[0] <= q[2] && q[0] <= p[2] && p[1] <= q[3] && q[1] <= p[3];

export function pointInRing(r: Ring, x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const xi = r[i][0], yi = r[i][1], xj = r[j][0], yj = r[j][1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export function pointInPoly(p: Poly, x: number, y: number): boolean {
  if (!pointInRing(p[0], x, y)) return false;
  for (let i = 1; i < p.length; i++) if (pointInRing(p[i], x, y)) return false;
  return true;
}
export const pointInMulti = (m: MultiPoly, x: number, y: number) => m.some((p) => pointInPoly(p, x, y));

/** Area-weighted centroid of a ring. */
export function ringCentroid(r: Ring): Pt {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const f = r[j][0] * r[i][1] - r[i][0] * r[j][1];
    a += f; cx += (r[j][0] + r[i][0]) * f; cy += (r[j][1] + r[i][1]) * f;
  }
  if (Math.abs(a) < 1e-9) return [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length];
  return [cx / (3 * a), cy / (3 * a)];
}
/** Centroid of a multipolygon (holes subtracted). */
export function multiCentroid(m: MultiPoly): Pt {
  let a = 0, cx = 0, cy = 0;
  for (const p of m) p.forEach((r, i) => { const w = (i === 0 ? 1 : -1) * ringArea(r); const c = ringCentroid(r); a += w; cx += c[0] * w; cy += c[1] * w; });
  return a > 1e-9 ? [cx / a, cy / a] : m[0]?.[0]?.[0] ?? [0, 0];
}

export function isConvex(r: Ring): boolean {
  let sign = 0;
  const n = r.length;
  for (let i = 0; i < n; i++) {
    const a = r[i], b = r[(i + 1) % n], c = r[(i + 2) % n];
    const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(cr) < 1e-9) continue;
    const s = cr > 0 ? 1 : -1;
    if (sign === 0) sign = s; else if (s !== sign) return false;
  }
  return true;
}

/** Convex hull (Andrew's monotone chain), counter-clockwise. */
export function convexHull(pts: Pt[]): Ring {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Pt[] = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
  const upper: Pt[] = [];
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
  lower.pop(); upper.pop();
  return lower.concat(upper);
}

export function circleRing(cx: number, cy: number, r: number, n = 8): Ring {
  const out: Ring = [];
  for (let i = 0; i < n; i++) { const a = (2 * Math.PI * i) / n; out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  return out;
}

export function rectRing(x0: number, y0: number, x1: number, y1: number): Ring {
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
}

/** Points every `step` metres along a closed ring (always includes the vertices). */
export function walkRing(r: Ring, step: number): { p: Pt; nx: number; ny: number; vertex: boolean }[] {
  const out: { p: Pt; nx: number; ny: number; vertex: boolean }[] = [];
  const ccw = ringSignedArea(r) > 0;
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    // Inward normal (left of travel for a counter-clockwise ring)
    const nx = (ccw ? -dy : dy) / len, ny = (ccw ? dx : -dx) / len;
    const n = Math.max(1, Math.round(len / step));
    for (let k = 0; k < n; k++) out.push({ p: [a[0] + (dx * k) / n, a[1] + (dy * k) / n], nx, ny, vertex: k === 0 });
  }
  return out;
}

/** Distance from a point to a ring's boundary. */
export function distToRing(r: Ring, x: number, y: number): number {
  let best = Infinity;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const ax = r[j][0], ay = r[j][1], bx = r[i][0], by = r[i][1];
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    const d = Math.hypot(x - ax - t * dx, y - ay - t * dy);
    if (d < best) best = d;
  }
  return best;
}

/** Clockwise angle from map-up (degrees, 0..360) of the vector (dx, dy). */
export const bearing = (dx: number, dy: number) => ((Math.atan2(dx, dy) / DEG) % 360 + 360) % 360;
/** Smallest absolute difference between two angles in degrees. */
export const angleDiff = (a: number, b: number) => Math.abs((((a - b) % 360) + 540) % 360 - 180);

// ---------- Turf wrappers ----------

type Geo = { type: "Feature"; properties: Record<string, unknown> | null; geometry: { type: "Polygon" | "MultiPolygon"; coordinates: number[][][] | number[][][][] } };

const close = (r: Ring): number[][] => (r.length && (r[0][0] !== r[r.length - 1][0] || r[0][1] !== r[r.length - 1][1]) ? [...r, r[0]] : r);
const open = (r: number[][]): Ring => {
  const out = r.map((p) => [p[0], p[1]] as Pt);
  if (out.length > 1 && out[0][0] === out[out.length - 1][0] && out[0][1] === out[out.length - 1][1]) out.pop();
  return out;
};

export function toFeature(m: MultiPoly, scale = 1) {
  const s = scale === 1 ? close : (r: Ring) => close(r).map((p) => [p[0] * scale, p[1] * scale]);
  return multiPolygon(m.filter((p) => p.length && p[0].length >= 3).map((p) => p.filter((r) => r.length >= 3).map(s)));
}

export function fromFeature(f: unknown, scale = 1): MultiPoly {
  const g = (f as Geo | null)?.geometry;
  if (!g) return [];
  const polys = g.type === "Polygon" ? [g.coordinates as number[][][]] : (g.coordinates as number[][][][]);
  const out: MultiPoly = [];
  for (const p of polys) {
    const rings = p.map((r) => (scale === 1 ? open(r) : open(r).map((q) => [q[0] * scale, q[1] * scale] as Pt))).filter((r) => r.length >= 3);
    if (rings.length && ringArea(rings[0]) > 1e-6) out.push(rings);
  }
  return out;
}

export function unionAll(list: MultiPoly[]): MultiPoly {
  const feats = list.filter((m) => m.length).map((m) => toFeature(m));
  if (feats.length === 0) return [];
  if (feats.length === 1) return fromFeature(feats[0]);
  return fromFeature(turfUnion(featureCollection(feats)));
}
export function intersectMP(a: MultiPoly, b: MultiPoly): MultiPoly {
  if (!a.length || !b.length) return [];
  return fromFeature(turfIntersect(featureCollection([toFeature(a), toFeature(b)])));
}
export function differenceMP(a: MultiPoly, b: MultiPoly): MultiPoly {
  if (!a.length) return [];
  if (!b.length) return a;
  return fromFeature(turfDifference(featureCollection([toFeature(a), toFeature(b)])));
}

/** Grow (d > 0) or shrink (d < 0) by d metres. */
export function bufferMP(m: MultiPoly, d: number): MultiPoly {
  if (!m.length || d === 0) return m;
  return fromFeature(turfBuffer(toFeature(m, 1 / M_PER_DEG), d, { units: "meters", steps: 4 }), M_PER_DEG);
}
export function simplifyMP(m: MultiPoly, tolerance: number): MultiPoly {
  if (!m.length || tolerance <= 0) return m;
  return fromFeature(turfSimplify(toFeature(m), { tolerance, highQuality: true, mutate: false }));
}
/** Area through Turf (geodesic on the tiny-degree trick): used as a cross-check of the planar shoelace value. */
export function areaTurf(m: MultiPoly): number {
  if (!m.length) return 0;
  // turf.area uses a mean earth radius of 6 371 008.8 m while M_PER_DEG is the equatorial degree: rescale.
  const k = (6378137 / 6371008.8) ** 2;
  return turfArea(toFeature(m, 1 / M_PER_DEG)) * k;
}
