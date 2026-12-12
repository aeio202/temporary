// Pinhole camera model: ground footprint of the frustum, image -> ground homography and image quality on the ground.
//
// World: x = right, y = up on the map, z = height (metres). Camera: yaw clockwise from map-up, tilt below the horizon.
// Image: u to the right, v down, (0, 0) = top-left pixel corner.
import type { Camera, CamerasConfig, Pt, Ring } from "./types.ts";
import { DEG } from "./geometry.ts";

export interface Optics { W: number; H: number; fx: number; fy: number; cx: number; cy: number; tanH: number; tanV: number }

export function optics(cfg: CamerasConfig): Optics {
  const [W, H] = cfg.camera.rezolutie_px;
  const tanH = Math.tan((cfg.camera.fov_h_deg / 2) * DEG), tanV = Math.tan((cfg.camera.fov_v_deg / 2) * DEG);
  return { W, H, fx: W / 2 / tanH, fy: H / 2 / tanV, cx: W / 2, cy: H / 2, tanH, tanV };
}

/** Camera axes in world coordinates: f = forward (optical axis), r = image right, d = image down. */
export function basis(yawDeg: number, tiltDeg: number) {
  const y = yawDeg * DEG, t = tiltDeg * DEG;
  const f: [number, number, number] = [Math.sin(y) * Math.cos(t), Math.cos(y) * Math.cos(t), -Math.sin(t)];
  const r: [number, number, number] = [Math.cos(y), -Math.sin(y), 0];
  const d: [number, number, number] = [-f[2] * r[1], f[2] * r[0], f[0] * r[1] - f[1] * r[0]]; // f × r
  return { f, r, d };
}

/** Tilt that puts the top of the image exactly at the maximum useful distance (the largest useful footprint). */
export function optimalTilt(h: number, cfg: CamerasConfig): number {
  const t = Math.atan(h / cfg.camera.distanta_max_m) / DEG + cfg.camera.fov_v_deg / 2;
  return Math.min(cfg.camera.tilt_max_deg, Math.max(cfg.camera.tilt_min_deg, t));
}

/**
 * Frustum ∩ ground plane as a polygon (not yet limited to the useful distance: rays at or above the horizon are cut
 * at `far` metres). Intersect it with a disc of radius distanta_max_m to get the useful footprint.
 */
export function frustumOnGround(cam: Camera, cfg: CamerasConfig, far: number, perEdge = 10): Ring {
  const o = optics(cfg);
  const { f, r, d } = basis(cam.yaw, cam.tilt);
  const out: Ring = [];
  const add = (u: number, v: number) => {
    const a = (u - o.cx) / o.fx, b = (v - o.cy) / o.fy;
    const dx = f[0] + a * r[0] + b * d[0], dy = f[1] + a * r[1] + b * d[1], dz = f[2] + a * r[2] + b * d[2];
    let gx: number, gy: number;
    if (dz < -1e-3) { const l = cam.h / -dz; gx = l * dx; gy = l * dy; } else { gx = dx * 1e6; gy = dy * 1e6; }
    const dist = Math.hypot(gx, gy);
    if (dist > far) { gx *= far / dist; gy *= far / dist; }
    out.push([cam.x + gx, cam.y + gy]);
  };
  for (let i = 0; i < perEdge; i++) add((o.W * i) / perEdge, 0);
  for (let i = 0; i < perEdge; i++) add(o.W, (o.H * i) / perEdge);
  for (let i = 0; i < perEdge; i++) add(o.W - (o.W * i) / perEdge, o.H);
  for (let i = 0; i < perEdge; i++) add(0, o.H - (o.H * i) / perEdge);
  return out;
}

/** 3x3 homography: image pixel (u, v, 1) -> ground point in map metres (x, y, 1), up to scale; H[2][2] = 1. */
export function homography(cam: Camera, cfg: CamerasConfig): number[][] {
  const o = optics(cfg);
  const { f, r, d } = basis(cam.yaw, cam.tilt);
  // Ray direction for a pixel = M · (u, v, 1)
  const M = [0, 1, 2].map((k) => [r[k] / o.fx, d[k] / o.fy, f[k] - (o.cx / o.fx) * r[k] - (o.cy / o.fy) * d[k]]);
  const H = [
    [0, 1, 2].map((k) => cam.h * M[0][k] - cam.x * M[2][k]),
    [0, 1, 2].map((k) => cam.h * M[1][k] - cam.y * M[2][k]),
    [0, 1, 2].map((k) => -M[2][k]),
  ];
  const s = H[2][2];
  return Math.abs(s) > 1e-12 ? H.map((row) => row.map((v) => v / s)) : H;
}

export function applyH(H: number[][], u: number, v: number): Pt {
  const w = H[2][0] * u + H[2][1] * v + H[2][2];
  return [(H[0][0] * u + H[0][1] * v + H[0][2]) / w, (H[1][0] * u + H[1][1] * v + H[1][2]) / w];
}

export function matMul(A: number[][], B: number[][]): number[][] {
  return A.map((row) => [0, 1, 2].map((j) => row[0] * B[0][j] + row[1] * B[1][j] + row[2] * B[2][j]));
}

/** Ground point -> image pixel, or null when it is behind the camera. `depth` = distance along the optical axis. */
export function project(cam: Camera, cfg: CamerasConfig, x: number, y: number): { u: number; v: number; depth: number; inView: boolean } | null {
  const o = optics(cfg);
  const { f, r, d } = basis(cam.yaw, cam.tilt);
  const px = x - cam.x, py = y - cam.y, pz = -cam.h;
  const zc = px * f[0] + py * f[1] + pz * f[2];
  if (zc <= 0.05) return null;
  const un = (px * r[0] + py * r[1]) / zc / o.tanH, vn = (px * d[0] + py * d[1] + pz * d[2]) / zc / o.tanV;
  return { u: o.cx + un * o.cx, v: o.cy + vn * o.cy, depth: zc, inView: Math.abs(un) <= 1 && Math.abs(vn) <= 1 };
}

/** Ground resolution in pixels per m² at depth zc (area magnification of a plane h metres from the camera centre). */
export const groundDensity = (o: Optics, h: number, zc: number) => (o.fx * o.fy * h) / (zc * zc * zc);

/**
 * Quality 0..1 of what the camera sees at a ground point: pixels per m² on a log scale between
 * densitate_min and densitate_buna, reduced towards the image edge. 0 = outside the image or the useful distance.
 */
export function qualityAt(cam: Camera, cfg: CamerasConfig, x: number, y: number): number {
  if (Math.hypot(x - cam.x, y - cam.y) > cfg.camera.distanta_max_m + 1e-6) return 0;
  const p = project(cam, cfg, x, y);
  if (!p || !p.inView) return 0;
  const o = optics(cfg), q = cfg.calitate;
  const rho = groundDensity(o, cam.h, p.depth);
  if (rho < q.densitate_min_px_m2) return 0;
  const res = Math.min(1, Math.log(rho / q.densitate_min_px_m2) / Math.log(q.densitate_buna_px_m2 / q.densitate_min_px_m2));
  const e = Math.max(Math.abs(p.u - o.cx) / o.cx, Math.abs(p.v - o.cy) / o.cy);
  return res * (1 - q.penalizare_margine * e * e);
}
