// 3D layer of the CCTV planner, drawn inside Map3D through its `overlay` hook: the official buildings extruded to
// their real heights, every camera on its mount, its frustum and what it really sees on the ground.
import * as THREE from "three";
import { CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import type { Overlay3D } from "./Map3D.tsx";
import type { MultiPoly, Pt } from "../../../../packages/shared/cameras/types.ts";
import type { Plan, PlanCamera } from "../../../../packages/shared/cameras/live.ts";
import { basis } from "../../../../packages/shared/cameras/camera.ts";
import { DEG } from "../../../../packages/shared/cameras/geometry.ts";
import type { HeatRaster } from "../../../../packages/shared/cameras/heatmap.ts";

export interface Cameras3DState {
  down: ReadonlySet<string>;
  selected: string | null;
  /** Ground that lost its coverage because of the cameras that are down. */
  lost: MultiPoly;
  /** Crowd heatmap image lying on the ground, or null. */
  heat: HeatRaster | null;
  show: { fov: boolean; frustums: boolean; blind: boolean; buildings: boolean };
}
export interface Cameras3D {
  update(s: Cameras3DState): void;
  /** Fly to a point given in map metres. */
  focus(x: number, y: number, radius?: number): void;
  dispose(): void;
}

const BUILDING_COLORS: Record<string, string> = {
  scena: "#ec1c8c", bar: "#b02ad1", stand: "#c9a2ff", cort: "#f1eaff", toaleta: "#4cc3c9", intrare: "#f0b429", turn: "#8f5bd6",
  cladire: "#8d7bb8", etaj: "#d9c2ff", sfera: "#ff5fb0", atractie: "#ff8cc6", mic: "#a99bc4",
};

/** The heatmap's RGBA buffer as a canvas (row 0 = north). */
export function rasterCanvas(r: HeatRaster) {
  const c = document.createElement("canvas");
  c.width = r.width;
  c.height = r.height;
  c.getContext("2d")!.putImageData(new ImageData(r.rgba, r.width, r.height), 0, 0);
  return c;
}

function dotTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  g.beginPath(); g.arc(32, 32, 24, 0, Math.PI * 2);
  g.fillStyle = "#ffffff"; g.fill();
  g.lineWidth = 7; g.strokeStyle = "rgba(10,5,20,0.9)"; g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildCameras3D(ctx: Overlay3D, plan: Plan, onPick: (id: string | null) => void): Cameras3D {
  const U = ctx.unitsPerPx * plan.scene.harta.px_pe_m; // world units per metre
  const W = (x: number, y: number, hM = 0) => { const [px, py] = plan.toPx(x, y); return ctx.toWorld(px, py, hM * U); };
  const root = new THREE.Group();
  ctx.scene.add(root);
  const bin: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T) => (bin.push(x), x);

  const shapeOf = (poly: Pt[][]) => {
    const pts = (r: Pt[]) => r.map(([x, y]) => { const w = W(x, y); return new THREE.Vector2(w.x, -w.z); });
    const sh = new THREE.Shape(pts(poly[0]));
    for (let i = 1; i < poly.length; i++) sh.holes.push(new THREE.Path(pts(poly[i])));
    return sh;
  };
  /** Flat polygons lying on the map. */
  const flat = (m: MultiPoly, y: number, mat: THREE.Material, order: number, own = true) => {
    const geo = new THREE.ShapeGeometry(m.filter((p) => p[0]?.length >= 3).map(shapeOf));
    const mesh = new THREE.Mesh(own ? keep(geo) : geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = y;
    mesh.renderOrder = order;
    return mesh;
  };
  // Layers lying on the map: a depth offset keeps them from fighting with the map plane when seen from far away.
  const ground = (color: string, opacity: number) => keep(new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -16 }));

  // The illustration is very bright: darken it so the coloured layers stay readable (same as the 2D view).
  ctx.tintMap("#857f9c");

  // ---------- official buildings, planets and trees ----------
  const buildings = new THREE.Group();
  root.add(buildings);
  const mats = new Map<string, THREE.Material>();
  const matFor = (tip: string) => mats.get(tip) ?? mats.set(tip, keep(new THREE.MeshStandardMaterial({ color: BUILDING_COLORS[tip] ?? "#b9a4dd", roughness: 0.75 }))).get(tip)!;
  const trees: { x: number; y: number; r: number; z0: number; z1: number }[] = [];
  for (const o of plan.scene.obstacole) {
    const ring = o.contur as Pt[];
    const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length, cy = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    const r = Math.hypot(ring[0][0] - cx, ring[0][1] - cy);
    if (o.tip === "copac") { trees.push({ x: cx, y: cy, r, z0: o.z0, z1: o.z1 }); continue; }
    let mesh: THREE.Mesh;
    if (o.tip === "sfera") {
      const dome = o.nume === "dom";
      mesh = new THREE.Mesh(keep(dome ? new THREE.SphereGeometry(r * U, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2) : new THREE.SphereGeometry(r * U, 24, 16)), matFor(o.tip));
      mesh.position.copy(W(cx, cy, dome ? 0 : r));
    } else {
      mesh = new THREE.Mesh(keep(new THREE.ExtrudeGeometry(shapeOf([ring]), { depth: o.z1 * U, bevelEnabled: false })), matFor(o.tip));
      mesh.rotation.x = -Math.PI / 2;
    }
    mesh.castShadow = mesh.receiveShadow = true;
    buildings.add(mesh);
  }
  if (trees.length) {
    const crown = keep(new THREE.IcosahedronGeometry(1, 1));
    const trunk = keep(new THREE.CylinderGeometry(0.18 * U, 0.26 * U, 1, 6));
    const crowns = new THREE.InstancedMesh(crown, keep(new THREE.MeshStandardMaterial({ color: "#4caf50", flatShading: true, roughness: 0.9 })), trees.length);
    const trunks = new THREE.InstancedMesh(trunk, keep(new THREE.MeshStandardMaterial({ color: "#6b4226" })), trees.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion();
    trees.forEach((t, i) => {
      m.compose(W(t.x, t.y, (t.z0 + t.z1) / 2), q, new THREE.Vector3(t.r * U, ((t.z1 - t.z0) / 2) * U, t.r * U));
      crowns.setMatrixAt(i, m);
      m.compose(W(t.x, t.y, t.z0 / 2), q, new THREE.Vector3(1, t.z0 * U, 1));
      trunks.setMatrixAt(i, m);
    });
    crowns.castShadow = trunks.castShadow = true;
    buildings.add(crowns, trunks);
    bin.push(crowns, trunks);
  }

  // ---------- blind zones ----------
  const blind = new THREE.Group();
  root.add(blind);
  const uncovered = plan.zones.filter((z) => z.motiv === "neacoperit").map((z) => z.poly);
  const shadowed = plan.zones.filter((z) => z.motiv !== "neacoperit").map((z) => z.poly);
  if (uncovered.length) blind.add(flat(uncovered, 0.4, ground("#ff3b3b", 0.42), 2));
  if (shadowed.length) blind.add(flat(shadowed, 0.5, ground("#ff9f1a", 0.6), 2));
  const lostMat = ground("#ff0033", 0.62);
  let lostMesh: THREE.Mesh | null = null, lostRef: MultiPoly | null = null;

  // ---------- crowd heatmap: one textured plane under the other ground layers ----------
  const heatMat = ground("#ffffff", 1);
  let heatMesh: THREE.Mesh | null = null, heatRef: HeatRaster | null = null;
  const dropHeat = () => {
    if (!heatMesh) return;
    root.remove(heatMesh);
    heatMesh.geometry.dispose();
    heatMat.map?.dispose();
    heatMat.map = null;
    heatMesh = null;
  };

  // ---------- cameras ----------
  const cam = plan.scene.camera;
  const tanH = Math.tan((cam.fov_h_deg / 2) * DEG), tanV = Math.tan((cam.fov_v_deg / 2) * DEG);
  /** The 4 edge rays of the frustum, cut at the ground or at the useful distance. */
  const corners = (c: PlanCamera) => {
    const { f, r, d } = basis(c.yaw, c.tilt);
    return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([a, b]) => {
      const dx = f[0] + a * tanH * r[0] + b * tanV * d[0], dy = f[1] + a * tanH * r[1] + b * tanV * d[1], dz = f[2] + b * tanV * d[2];
      const t = Math.min(dz < -1e-6 ? c.h / -dz : Infinity, cam.distanta_max_m / Math.max(1e-6, Math.hypot(dx, dy)));
      return W(c.x + dx * t, c.y + dy * t, Math.max(0, c.h + dz * t));
    });
  };
  const dot = keep(dotTexture());
  const sprite = (color: string) => keep(new THREE.SpriteMaterial({ map: dot, color, sizeAttenuation: false, depthTest: false, transparent: true }));
  const sOn = sprite("#22d3ee"), sDown = sprite("#ef4444"), sSel = sprite("#fde047");
  const head = keep(new THREE.BoxGeometry(0.7 * U, 0.6 * U, 1.5 * U));
  const hOn = keep(new THREE.MeshStandardMaterial({ color: "#e5f9ff", emissive: "#0891b2", emissiveIntensity: 0.6 }));
  const hDown = keep(new THREE.MeshStandardMaterial({ color: "#7f1d1d", emissive: "#ef4444", emissiveIntensity: 0.4 }));
  const lOn = keep(new THREE.LineBasicMaterial({ color: "#67e8f9", transparent: true, opacity: 0.4 }));
  const lSel = keep(new THREE.LineBasicMaterial({ color: "#fde047" }));
  const fOn = ground("#22d3ee", 0.22), fSel = ground("#fde047", 0.55);
  const faceMat = keep(new THREE.MeshBasicMaterial({ color: "#fde047", transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide }));

  const masts: number[] = [];
  const items = plan.cameras.map((c) => {
    const apex = W(c.x, c.y, c.h);
    const base = W(c.x, c.y, 0);
    masts.push(base.x, base.y, base.z, apex.x, apex.y, apex.z);
    const cs = corners(c);
    // Two cameras can share a mount: push each one a little along its own direction so they do not overlap.
    const yr = c.yaw * DEG;
    const out = W(c.x + Math.sin(yr) * 0.9, c.y + Math.cos(yr) * 0.9, c.h);
    const body = new THREE.Mesh(head, hOn);
    body.position.copy(out);
    const { f } = basis(c.yaw, c.tilt);
    body.lookAt(out.clone().add(new THREE.Vector3(f[0], f[2], -f[1])));
    const pin = new THREE.Sprite(sOn);
    pin.position.copy(W(c.x + Math.sin(yr) * 2.2, c.y + Math.cos(yr) * 2.2, c.h + 1.2));
    pin.scale.set(0.016, 0.016, 1);
    pin.renderOrder = 20;
    pin.userData.id = c.id;
    const lines = new THREE.LineSegments(keep(new THREE.BufferGeometry().setFromPoints([apex, cs[0], apex, cs[1], apex, cs[2], apex, cs[3], cs[0], cs[1], cs[1], cs[2], cs[2], cs[3], cs[3], cs[0]])), lOn);
    const fov = c.vizibil.length ? flat(c.vizibil, 0.7, fOn, 3) : null;
    root.add(body, pin, lines);
    if (fov) root.add(fov);
    return { c, apex, cs, body, pin, lines, fov };
  });
  const mastGeo = keep(new THREE.BufferGeometry());
  mastGeo.setAttribute("position", new THREE.Float32BufferAttribute(masts, 3));
  root.add(new THREE.LineSegments(mastGeo, keep(new THREE.LineBasicMaterial({ color: "#f5f3ff" }))));

  // ---------- selection: solid frustum + name tag ----------
  const tagEl = document.createElement("div");
  Object.assign(tagEl.style, { padding: "3px 9px", borderRadius: "9999px", background: "#fde047", color: "#14051f", font: "700 12px/1.25 var(--font-space-grotesk), system-ui, sans-serif", whiteSpace: "nowrap", boxShadow: "0 2px 8px rgba(0,0,0,.5)", pointerEvents: "none" });
  const tag = new CSS2DObject(tagEl);
  tag.center.set(0.5, 1.6);
  tag.visible = false;
  root.add(tag);
  let faces: THREE.Mesh | null = null, selected: string | null = null;

  const focus = (x: number, y: number, radius = 45, theta?: number) =>
    ctx.flyTo({ target: W(x, y), dist: Math.max(170, radius * U * 2.6), phi: 0.8, ...(theta === undefined ? {} : { theta }) });

  // ---------- picking ----------
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let down: { x: number; y: number } | null = null;
  const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY }; };
  const onUp = (e: PointerEvent) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
    const r = ctx.dom.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, ctx.camera);
    const hit = ray.intersectObjects(items.map((i) => i.pin), false)[0];
    onPick((hit?.object.userData.id as string | undefined) ?? null);
  };
  ctx.dom.addEventListener("pointerdown", onDown);
  ctx.dom.addEventListener("pointerup", onUp);

  return {
    focus,
    update(s) {
      buildings.visible = s.show.buildings;
      blind.visible = s.show.blind;
      for (const it of items) {
        const off = s.down.has(it.c.id), sel = s.selected === it.c.id;
        it.pin.material = sel ? sSel : off ? sDown : sOn;
        it.pin.scale.setScalar(sel ? 0.03 : 0.016);
        it.pin.renderOrder = sel ? 30 : off ? 25 : 20;
        it.body.material = off ? hDown : hOn;
        it.lines.visible = sel || (s.show.frustums && !off);
        it.lines.material = sel ? lSel : lOn;
        if (it.fov) { it.fov.visible = !off && (s.show.fov || sel); it.fov.material = sel ? fSel : fOn; it.fov.position.y = sel ? 0.9 : 0.7; }
      }
      if (s.lost !== lostRef) {
        lostRef = s.lost;
        if (lostMesh) { root.remove(lostMesh); lostMesh.geometry.dispose(); lostMesh = null; }
        if (s.lost.length) { lostMesh = flat(s.lost, 1.1, lostMat, 4, false); root.add(lostMesh); }
      }
      if (s.heat !== heatRef) {
        heatRef = s.heat;
        dropHeat();
        if (s.heat) {
          const h = s.heat, tex = new THREE.CanvasTexture(rasterCanvas(h));
          tex.colorSpace = THREE.SRGBColorSpace;
          heatMat.map = tex;
          heatMat.needsUpdate = true;
          heatMesh = new THREE.Mesh(new THREE.PlaneGeometry((h.x1 - h.x0) * U, (h.y1 - h.y0) * U), heatMat);
          heatMesh.rotation.x = -Math.PI / 2; // plane +y -> north
          const c = W((h.x0 + h.x1) / 2, (h.y0 + h.y1) / 2);
          heatMesh.position.set(c.x, 0.3, c.z);
          heatMesh.renderOrder = 1;
          root.add(heatMesh);
        }
      }
      if (s.selected !== selected) {
        selected = s.selected;
        if (faces) { root.remove(faces); faces.geometry.dispose(); faces = null; }
        const it = items.find((i) => i.c.id === selected);
        tag.visible = !!it;
        if (it) {
          const [a, b, c, d] = it.cs, p = it.apex;
          faces = new THREE.Mesh(new THREE.BufferGeometry().setFromPoints([p, a, b, p, b, c, p, c, d, p, d, a]), faceMat);
          faces.renderOrder = 6;
          root.add(faces);
          tagEl.textContent = `${it.c.id} · ${it.c.loc}`;
          tag.position.copy(it.apex);
          const y = it.c.yaw * DEG;
          focus(it.c.x + Math.sin(y) * 16, it.c.y + Math.cos(y) * 16, 45, -y); // look the same way the camera looks
        }
      }
    },
    dispose() {
      ctx.dom.removeEventListener("pointerdown", onDown);
      ctx.dom.removeEventListener("pointerup", onUp);
      ctx.scene.remove(root);
      ctx.tintMap(null);
      tagEl.remove();
      lostMesh?.geometry.dispose();
      faces?.geometry.dispose();
      dropHeat();
      bin.forEach((x) => x.dispose());
    },
  };
}
