import type { Zone } from "./types.ts";

/** Official NIBIRU map 2026 (nibiru.net/harta, v2). Every coordinate in the app is a pixel on this image. */
export const MAP_IMAGE = { url: "/map/nibiru-map-2026.webp", width: 3840, height: 2016 } as const;

/** Default metres per pixel; the server can override via PX_TO_M. */
export const DEFAULT_PX_TO_M = 0.338;

export function distancePx(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function pointInPolygon(x: number, y: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** First zone containing the point; falls back to the zone with the nearest centroid. */
export function zoneForPoint(x: number, y: number, zones: Zone[]): Zone | null {
  const hit = zones.find((z) => z.polygon.length >= 3 && pointInPolygon(x, y, z.polygon));
  if (hit) return hit;
  let best: Zone | null = null;
  let bestD = Infinity;
  for (const z of zones) {
    if (!z.polygon.length) continue;
    const c = centroid(z.polygon);
    const d = Math.hypot(c.x - x, c.y - y);
    if (d < bestD) { bestD = d; best = z; }
  }
  return bestD < 370 ? best : null; // ~125 m
}

export function centroid(poly: [number, number][]): { x: number; y: number } {
  const n = poly.length || 1;
  return { x: poly.reduce((s, p) => s + p[0], 0) / n, y: poly.reduce((s, p) => s + p[1], 0) / n };
}

/** Lowercase, strip diacritics (ă â î ș ț and cedilla variants), collapse spaces. */
export function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[şș]/g, "s")
    .replace(/[ţț]/g, "t")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
