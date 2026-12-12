// The official NIBIRU buildings, planets and trees in 3D (geometry imported from nibiru.net/harta into
// data/cameras/scene.json by `npm run cameras:build`). Used by the main 3D map (Map3D) and the CCTV planner (Cameras3D).
import * as THREE from "three";
import type { Pt } from "../../../../packages/shared/cameras/types.ts";
import type { SceneFile } from "../../../../packages/shared/cameras/live.ts";
import { api } from "../lib/api.ts";

export const BUILDING_COLORS: Record<string, string> = {
  scena: "#ec1c8c", bar: "#b02ad1", stand: "#c9a2ff", cort: "#f1eaff", toaleta: "#4cc3c9", intrare: "#f0b429", turn: "#8f5bd6",
  cladire: "#8d7bb8", etaj: "#d9c2ff", sfera: "#ff5fb0", atractie: "#ff8cc6", mic: "#a99bc4",
};

export type OfficialScene = Pick<SceneFile, "harta" | "obstacole">;

let cached: Promise<OfficialScene> | null = null;
/** GET /api/cameras/scene once per page. */
export function loadOfficialScene(): Promise<OfficialScene> {
  cached ??= api<OfficialScene>("/api/cameras/scene").catch((e) => { cached = null; throw e; });
  return cached;
}

/**
 * Extrudes every footprint to its real height (map metres -> image pixels -> world units).
 * `toWorld(px, py, h)` maps an image pixel (+ height in world units) to the scene; `unitsPerPx` = world units per pixel.
 * Geometries and materials go through `track` so the caller disposes them with the rest of its scene.
 */
export function buildOfficialBuildings(
  scene: OfficialScene,
  toWorld: (px: number, py: number, h?: number) => THREE.Vector3,
  unitsPerPx: number,
  track: <T extends { dispose(): void }>(x: T) => T,
): THREE.Group {
  const { px_pe_m: s, origine_px: [ox, oy] } = scene.harta;
  const U = unitsPerPx * s; // world units per metre
  const W = (x: number, y: number, hM = 0) => toWorld(ox + x * s, oy - y * s, hM * U);
  const shapeOf = (ring: Pt[]) => new THREE.Shape(ring.map(([x, y]) => { const w = W(x, y); return new THREE.Vector2(w.x, -w.z); }));

  const group = new THREE.Group();
  const mats = new Map<string, THREE.Material>();
  const matFor = (tip: string) => mats.get(tip) ?? mats.set(tip, track(new THREE.MeshStandardMaterial({ color: BUILDING_COLORS[tip] ?? "#b9a4dd", roughness: 0.75 }))).get(tip)!;
  const trees: { x: number; y: number; r: number; z0: number; z1: number }[] = [];

  for (const o of scene.obstacole) {
    const ring = o.contur as Pt[];
    if (!ring || ring.length < 3) continue;
    const cx = ring.reduce((a, p) => a + p[0], 0) / ring.length, cy = ring.reduce((a, p) => a + p[1], 0) / ring.length;
    const r = Math.hypot(ring[0][0] - cx, ring[0][1] - cy);
    if (o.tip === "copac") { trees.push({ x: cx, y: cy, r, z0: o.z0, z1: o.z1 }); continue; }
    let mesh: THREE.Mesh;
    if (o.tip === "sfera") {
      const dome = o.nume === "dom";
      mesh = new THREE.Mesh(track(dome ? new THREE.SphereGeometry(r * U, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2) : new THREE.SphereGeometry(r * U, 24, 16)), matFor(o.tip));
      mesh.position.copy(W(cx, cy, dome ? 0 : r));
    } else {
      mesh = new THREE.Mesh(track(new THREE.ExtrudeGeometry(shapeOf(ring), { depth: o.z1 * U, bevelEnabled: false })), matFor(o.tip));
      mesh.rotation.x = -Math.PI / 2;
    }
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }

  if (trees.length) {
    const crown = track(new THREE.IcosahedronGeometry(1, 1));
    const trunk = track(new THREE.CylinderGeometry(0.18 * U, 0.26 * U, 1, 6));
    const crowns = new THREE.InstancedMesh(crown, track(new THREE.MeshStandardMaterial({ color: "#4caf50", flatShading: true, roughness: 0.9 })), trees.length);
    const trunks = new THREE.InstancedMesh(trunk, track(new THREE.MeshStandardMaterial({ color: "#6b4226" })), trees.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion();
    trees.forEach((t, i) => {
      m.compose(W(t.x, t.y, (t.z0 + t.z1) / 2), q, new THREE.Vector3(t.r * U, ((t.z1 - t.z0) / 2) * U, t.r * U));
      crowns.setMatrixAt(i, m);
      m.compose(W(t.x, t.y, t.z0 / 2), q, new THREE.Vector3(1, t.z0 * U, 1));
      trunks.setMatrixAt(i, m);
    });
    crowns.castShadow = trunks.castShadow = true;
    group.add(track(crowns), track(trunks));
  }
  return group;
}
