// What a camera really sees on the ground.
//  - raster height field + line of sight: fast and approximate, used by the optimiser on thousands of candidates
//  - exact ground shadows of the obstacles (polygons, Turf): used for the cameras that were chosen
import type { Camera, CamerasConfig, CameraView, MultiPoly, Obstacle, Ring, Scene } from "./types.ts";
import { bboxOverlap, circleRing, convexHull, differenceMP, distToRing, intersectMP, multiArea, multiBBox, pointInRing, polyArea, ringArea, unionAll } from "./geometry.ts";
import { frustumOnGround, homography } from "./camera.ts";

// ---------- raster ----------

export interface HeightField {
  res: number; x0: number; y0: number; cols: number; rows: number;
  /** Height of the solid obstacle in each raster cell (0 = free ground). */
  top: Float32Array;
  /** Tree crowns: blocked between cz0 and cz1 (cz1 = 0 = no crown). */
  cz0: Float32Array;
  cz1: Float32Array;
}

export function buildHeightField(scene: Scene, cfg: CamerasConfig): HeightField {
  const res = cfg.optimizare.rezolutie_raster_m;
  const pad = 2;
  const x0 = scene.bbox[0] - pad, y0 = scene.bbox[1] - pad;
  const cols = Math.ceil((scene.bbox[2] + pad - x0) / res), rows = Math.ceil((scene.bbox[3] + pad - y0) / res);
  const top = new Float32Array(cols * rows), cz0 = new Float32Array(cols * rows), cz1 = new Float32Array(cols * rows);
  for (const o of scene.obstacole) {
    const c0 = Math.max(0, Math.floor((o.bbox[0] - x0) / res)), c1 = Math.min(cols - 1, Math.floor((o.bbox[2] - x0) / res));
    const r0 = Math.max(0, Math.floor((o.bbox[1] - y0) / res)), r1 = Math.min(rows - 1, Math.floor((o.bbox[3] - y0) / res));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      if (!pointInRing(o.ring, x0 + (c + 0.5) * res, y0 + (r + 0.5) * res)) continue;
      const k = r * cols + c;
      if (o.z0 <= 0) { if (o.z1 > top[k]) top[k] = o.z1; }
      else { cz0[k] = cz1[k] > 0 ? Math.min(cz0[k], o.z0) : o.z0; if (o.z1 > cz1[k]) cz1[k] = o.z1; }
    }
  }
  return { res, x0, y0, cols, rows, top, cz0, cz1 };
}

/** Is the ground point (tx, ty) visible from a camera at (cx, cy, h)? Ray-marches the height field. */
export function lineOfSight(hf: HeightField, cx: number, cy: number, h: number, tx: number, ty: number, skip = 0.75): boolean {
  const dx = tx - cx, dy = ty - cy;
  const dist = Math.hypot(dx, dy);
  const n = Math.ceil(dist / (hf.res * 0.8));
  if (n < 2) return true;
  const { res, x0, y0, cols, rows, top, cz0, cz1 } = hf;
  const tEnd = 1 - res / dist; // do not test the target's own raster cell
  for (let i = 1; i < n; i++) {
    const t = i / n;
    if (t * dist < skip) continue;
    if (t > tEnd) break;
    const gx = Math.floor((cx + dx * t - x0) / res), gy = Math.floor((cy + dy * t - y0) / res);
    if (gx < 0 || gy < 0 || gx >= cols || gy >= rows) continue;
    const k = gy * cols + gx, z = h * (1 - t);
    if (top[k] > z) return false;
    if (cz1[k] > z && cz0[k] < z) return false;
  }
  return true;
}

// ---------- exact shadows ----------

const scaleRing = (r: Ring, cx: number, cy: number, k: number): Ring => r.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k]);

/**
 * Ground shadow of an obstacle seen from a camera at (cx, cy, h): every ground point whose line to the camera passes
 * through the prism. A slice of the prism at height z lands on the ground scaled by h / (h - z) around the point
 * under the camera, so the shadow is the sweep of the footprint between the scales of its base and of its top.
 */
export function shadowOf(o: Obstacle, cx: number, cy: number, h: number, far: number): MultiPoly | null {
  if (o.z0 >= h - 0.05) return null; // entirely above the camera
  const inside = pointInRing(o.ring, cx, cy);
  const dmin = inside ? 0 : distToRing(o.ring, cx, cy);
  const open = o.z1 >= h - 0.05; // reaches the camera's height: the shadow never ends
  if (inside && open) { const b = far * 2; return [[[[cx - b, cy - b], [cx + b, cy - b], [cx + b, cy + b], [cx - b, cy + b]]]]; }
  const kCap = inside ? Infinity : far / Math.max(dmin, 0.05);
  const k0 = Math.min(h / (h - o.z0), kCap);
  const k1 = open ? kCap : Math.min(h / (h - o.z1), kCap);
  const a = scaleRing(o.ring, cx, cy, k0), b = scaleRing(o.ring, cx, cy, k1);
  if (o.convex) return [[convexHull([...a, ...b])]]; // sweep of a convex shape is the hull of its two ends
  const parts: MultiPoly[] = [[[a]], [[b]]];
  for (let i = 0; i < a.length; i++) {
    const j = (i + 1) % a.length;
    const quad: Ring = [a[i], a[j], b[j], b[i]];
    if (ringArea(quad) > 1e-3) parts.push([[quad]]);
  }
  return unionAll(parts);
}

/** Ground footprint of a camera, without and with occlusion. */
export function cameraView(cam: Camera, scene: Scene, cfg: CamerasConfig): CameraView {
  const dmax = cfg.camera.distanta_max_m, far = dmax * 3;
  let teoretic = intersectMP([[frustumOnGround(cam, cfg, far)]], [[circleRing(cam.x, cam.y, dmax, 64)]]);
  teoretic = intersectMP(teoretic, scene.contur);
  let vizibil: MultiPoly = [];
  if (teoretic.length) {
    const bb = multiBBox(teoretic);
    const shadows: MultiPoly[] = [];
    for (const o of scene.obstacole) {
      if (o.bbox[0] > cam.x + dmax || o.bbox[2] < cam.x - dmax || o.bbox[1] > cam.y + dmax || o.bbox[3] < cam.y - dmax) continue;
      const sh = shadowOf(o, cam.x, cam.y, cam.h, far);
      if (sh && sh.length && bboxOverlap(multiBBox(sh), bb)) shadows.push(sh);
    }
    vizibil = (shadows.length ? differenceMP(teoretic, unionAll(shadows)) : teoretic).filter((p) => polyArea(p) >= 1);
  }
  return { camera: cam, teoretic, vizibil, arie: multiArea(vizibil), H: homography(cam, cfg) };
}
