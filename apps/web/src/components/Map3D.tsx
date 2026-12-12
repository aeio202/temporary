// 3D view of the resort, built procedurally from the official 2D map (nibiru-map-2026.webp):
// the map is draped on the ground, its pink/purple stall areas are extruded into cubes (voxels),
// dark-green tree areas become trees, and POIs float as pins. Same pixel coordinates as the 2D map.
// The light follows the hour (day / sunset / night), like the official map's 3D view.
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import type { MapCard, Poi, PoiCategory } from "../../../../packages/shared/types.ts";
import { FILTERS, MAP_IMAGE, filterFor } from "../lib/map.ts";
import { api } from "../lib/api.ts";
import { useLang } from "../lib/i18n.ts";

type Pt = { x: number; y: number };
const W = MAP_IMAGE.width;
const H = MAP_IMAGE.height;
/** World units per image pixel: the scene was tuned on the old 2414 px map, the official 2026 map is 1.48x larger. */
const K = 1 / 1.4802;
const SAMPLE = 9; // image px per voxel (~3 m)
const toWorld = (x: number, y: number, h = 0) => new THREE.Vector3((x - W / 2) * K, h, (y - H / 2) * K);

let poisPromise: Promise<Poi[]> | null = null;
const loadPois = () => (poisPromise ??= api<Poi[]>("/api/pois").catch(() => []));


function hash(i: number) {
  let x = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

function pinTexture(color: string, label: string, highlight: boolean) {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 160;
  const g = c.getContext("2d")!;
  g.shadowColor = "rgba(0,0,0,.35)";
  g.shadowBlur = 8;
  g.fillStyle = color;
  g.beginPath();
  g.arc(64, 60, 50, Math.PI * 0.8, Math.PI * 2.2);
  g.lineTo(64, 152);
  g.closePath();
  g.fill();
  g.shadowBlur = 0;
  g.lineWidth = highlight ? 10 : 5;
  g.strokeStyle = "#ffffff";
  g.stroke();
  g.fillStyle = "#ffffff";
  g.font = `700 ${label.length > 1 && !/\p{Extended_Pictographic}/u.test(label) ? 40 : 54}px sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(label, 64, 62);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function planetTexture() {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 256;
  const g = c.getContext("2d")!;
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, "#ff9ad5");
  grad.addColorStop(0.5, "#ec1c8c");
  grad.addColorStop(1, "#b0126c");
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 40; i++) {
    g.fillStyle = `rgba(255,${180 + (i % 5) * 10},230,${0.08 + hash(i) * 0.18})`;
    g.beginPath();
    g.ellipse(hash(i * 7) * 512, hash(i * 13) * 256, 20 + hash(i * 3) * 70, 10 + hash(i * 5) * 35, hash(i) * Math.PI, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function glowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  const r = g.createRadialGradient(128, 128, 30, 128, 128, 128);
  r.addColorStop(0, "rgba(255,120,200,0.55)");
  r.addColorStop(1, "rgba(255,120,200,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

/** HTML name tag floating above a pin (CSS2DRenderer: crisp text, no textures). */
function nameTag(text: string, kind: "target" | "suggestion" | "category", color: string) {
  const div = document.createElement("div");
  div.textContent = text;
  Object.assign(div.style, {
    padding: kind === "target" ? "4px 10px" : "2px 8px",
    borderRadius: "9999px",
    background: kind === "target" ? "#ec1c8c" : "rgba(20,5,31,0.86)",
    border: `1.5px solid ${kind === "target" ? "#ffffff" : color}`,
    color: "#ffffff",
    font: `${kind === "target" ? 700 : 600} ${kind === "target" ? 13 : 11}px/1.25 var(--font-space-grotesk), system-ui, sans-serif`,
    whiteSpace: "nowrap",
    maxWidth: "190px",
    overflow: "hidden",
    textOverflow: "ellipsis",
    boxShadow: "0 2px 8px rgba(0,0,0,.45)",
    pointerEvents: "none",
  });
  const obj = new CSS2DObject(div);
  obj.center.set(0.5, 1); // anchor: bottom-centre of the tag
  return obj;
}

/** Classify the downsampled map image into building / tree voxels. */
async function voxelize(url: string) {
  const img = new Image();
  img.src = url;
  await img.decode();
  const w = Math.floor(W / SAMPLE);
  const h = Math.floor(H / SAMPLE);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d", { willReadFrequently: true })!;
  g.imageSmoothingQuality = "high";
  g.drawImage(img, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data;
  const buildings: { x: number; y: number; color: THREE.Color }[] = [];
  const trees: { x: number; y: number }[] = [];
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const x = (i + 0.5) * SAMPLE;
      const y = (j + 0.5) * SAMPLE;
      if (x < 1335 && y > 600) continue; // the printed legend panel stays flat
      if (x > 2700 && y < 420) continue; // so does the printed "NIBIRU · HARTA OFICIALA 2026" title
      if (x < 200) continue; // and the DN39 road strip
      const k = (j * w + i) * 4;
      const r = px[k], gg = px[k + 1], b = px[k + 2];
      const pink = r > 170 && b > 120 && gg < r - 45;
      const purple = b > gg + 25 && r > gg + 15 && Math.max(r, gg, b) < 175;
      // olive/dark-green tree crowns; r > 110 excludes black text antialiased onto the lawn
      const tree = gg > r + 10 && gg > b + 30 && gg < 205 && r < 190 && r > 110;
      if (pink || purple) buildings.push({ x, y, color: new THREE.Color(`rgb(${r},${gg},${b})`) });
      else if (tree && hash(j * w + i) < 0.55) trees.push({ x, y });
    }
  }
  return { buildings, trees };
}

/** Light rig for an hour of the day: day, sunset (the official 3D view defaults to 18:00) and festival night. */
function lightFor(hour: number) {
  const h = ((hour % 24) + 24) % 24;
  if (h >= 7 && h < 17) return { sky: "#8fb8ff", fog: "#a9c4ff", hemi: ["#ffffff", "#7a5aa8", 1.6], sun: ["#fff6e6", 2.6], sunPos: [-500, 1500, 700], night: 0 } as const;
  if (h >= 17 && h < 20.5) return { sky: "#f58a7a", fog: "#f2a08c", hemi: ["#ffd2b3", "#5a2a6e", 1.3], sun: ["#ffb27a", 2.2], sunPos: [-1400, 600, 300], night: 0.35 } as const;
  return { sky: "#120626", fog: "#1d0a3a", hemi: ["#8a6cff", "#1a0833", 0.9], sun: ["#9fb4ff", 0.7], sunPos: [-700, 1400, 900], night: 1 } as const;
}

type Props = {
  card?: MapCard | null;
  user?: Pt | null;
  className?: string;
  /** Category filters shown (ids from FILTERS). When omitted, the 3D view shows its own filter bar. */
  active?: Set<string>;
  /** Place picked in the explorer (search, list or a tapped pin): highlighted, and the camera flies to it. */
  selected?: Poi | null;
  onSelect?: (p: Poi) => void;
  /** Hour of day for the light (0-24). Defaults to the browser's hour. */
  hour?: number;
};

export default function Map3D({ card, user, className, active: activeProp, selected, onSelect, hour }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const { lang } = useLang();
  const [ownActive, setOwnActive] = useState<Set<string>>(() => new Set()); // no category highlighted by default
  const active = activeProp ?? ownActive;
  const activeRef = useRef(active);
  activeRef.current = active;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const groupsRef = useRef(new Map<string, THREE.Group>());
  /** Handles the scene effect hands to the smaller effects (selection, light). */
  const api3d = useRef<{
    scene: THREE.Scene;
    makePin: (x: number, y: number, color: string, label: string, highlight?: boolean) => THREE.Sprite;
    flyTo: (x: number, y: number) => void;
    setLight: (hour: number) => void;
    track: <T extends { dispose: () => void }>(x: T) => T;
  } | null>(null);
  const [ready, setReady] = useState(0);

  // Show / hide category pins without rebuilding the scene.
  useEffect(() => {
    for (const [id, g] of groupsRef.current) g.visible = active.has(id);
  }, [active, ready]);

  const toggle = (id: string) =>
    setOwnActive((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let disposed = false;
    const disposables: { dispose: () => void }[] = [];
    const track = <T extends { dispose: () => void }>(x: T) => (disposables.push(x), x);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(el.clientWidth, el.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.style.display = "block";
    el.appendChild(renderer.domElement);

    // Name tags (HTML) on top of the WebGL canvas
    const labelRenderer = new CSS2DRenderer();
    labelRenderer.setSize(el.clientWidth, el.clientHeight);
    Object.assign(labelRenderer.domElement.style, { position: "absolute", top: "0", left: "0", pointerEvents: "none" });
    el.appendChild(labelRenderer.domElement);
    /** Category name tags, decluttered every few frames (the destination's tag is never hidden). */
    const tags: { obj: CSS2DObject; group: THREE.Object3D; w: number }[] = [];

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#1d0a3a");
    scene.fog = new THREE.Fog("#1d0a3a", 2600, 6500);

    const camera = new THREE.PerspectiveCamera(45, el.clientWidth / el.clientHeight, 5, 20000);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.maxPolarAngle = 1.32;
    controls.minDistance = 120;
    controls.maxDistance = 3800;
    controls.screenSpacePanning = false;

    // Frame the route (or the resort) from the south, tilted.
    const focusPts: Pt[] = [...(card?.route?.points.map(([x, y]) => ({ x, y })) ?? []), ...(card?.pois ?? []), ...(user ? [user] : [])];
    const fx = focusPts.length ? focusPts.map((p) => p.x) : [1533, 3532];
    const fy = focusPts.length ? focusPts.map((p) => p.y) : [370, 1924];
    const cx = (Math.min(...fx) + Math.max(...fx)) / 2;
    const cy = (Math.min(...fy) + Math.max(...fy)) / 2;
    const span = Math.max(250, (Math.max(...fx) - Math.min(...fx)) * K, (Math.max(...fy) - Math.min(...fy)) * K);
    const target = toWorld(cx, cy);
    controls.target.copy(target);
    camera.position.copy(target).add(new THREE.Vector3(0, span * 1.05, span * 0.85));
    controls.update();

    // Smooth camera flight to a place (explorer selection): move the orbit target, keep the viewing angle.
    let flight: { from: THREE.Vector3; to: THREE.Vector3; t: number } | null = null;
    const flyTo = (x: number, y: number) => {
      flight = { from: controls.target.clone(), to: toWorld(x, y), t: 0 };
    };

    // Lights (rig changes with the hour)
    const hemi = new THREE.HemisphereLight("#c9a6ff", "#2a0f4a", 1.4);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight("#fff1dc", 2.2);
    sun.position.set(-700, 1400, 900);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -1400, right: 1400, top: 900, bottom: -900, near: 100, far: 4000 });
    sun.shadow.bias = -0.0005;
    scene.add(sun);
    let nightGlow = 0;
    let buildingMat: THREE.MeshStandardMaterial | null = null;
    const setLight = (h: number) => {
      const L = lightFor(h);
      (scene.background as THREE.Color).set(L.sky);
      (scene.fog as THREE.Fog).color.set(L.fog);
      hemi.color.set(L.hemi[0]);
      hemi.groundColor.set(L.hemi[1]);
      hemi.intensity = L.hemi[2];
      sun.color.set(L.sun[0]);
      sun.intensity = L.sun[1];
      sun.position.set(L.sunPos[0], L.sunPos[1], L.sunPos[2]);
      nightGlow = L.night;
      if (buildingMat) buildingMat.emissiveIntensity = 0.45 * nightGlow;
    };

    // Purple world + grid
    const ground = new THREE.Mesh(track(new THREE.PlaneGeometry(16000, 16000)), track(new THREE.MeshLambertMaterial({ color: "#3a1670" })));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -1;
    scene.add(ground);
    const grid = new THREE.GridHelper(16000, 160, "#6d3fc0", "#4a2295");
    grid.position.y = -0.5;
    scene.add(grid);

    // The official 2D map as the resort ground
    const tex = track(new THREE.TextureLoader().load(MAP_IMAGE.url));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const mapPlane = new THREE.Mesh(track(new THREE.PlaneGeometry(W * K, H * K)), track(new THREE.MeshLambertMaterial({ map: tex })));
    mapPlane.rotation.x = -Math.PI / 2;
    mapPlane.receiveShadow = true;
    scene.add(mapPlane);

    // NIBIRU planet floating over the resort
    const planet = new THREE.Mesh(
      track(new THREE.SphereGeometry(170, 48, 32)),
      track(new THREE.MeshStandardMaterial({ map: track(planetTexture()), emissive: "#ec1c8c", emissiveIntensity: 0.35, roughness: 0.6 })),
    );
    planet.position.copy(toWorld(2495, 59, 380));
    scene.add(planet);
    const glow = new THREE.Sprite(track(new THREE.SpriteMaterial({ map: track(glowTexture()), blending: THREE.AdditiveBlending, depthWrite: false })));
    glow.scale.set(900, 900, 1);
    glow.position.copy(planet.position);
    scene.add(glow);

    // Route: glowing tube + a dot travelling along it
    let routeCurve: THREE.CurvePath<THREE.Vector3> | null = null;
    const pts = card?.route?.points ?? (user && card?.pois[0] ? [[user.x, user.y], [card.pois[0].x, card.pois[0].y]] as [number, number][] : null);
    const mover = new THREE.Mesh(track(new THREE.SphereGeometry(7, 16, 12)), track(new THREE.MeshBasicMaterial({ color: "#ffffff" })));
    if (pts && pts.length > 1) {
      routeCurve = new THREE.CurvePath<THREE.Vector3>();
      for (let i = 1; i < pts.length; i++) routeCurve.add(new THREE.LineCurve3(toWorld(pts[i - 1][0], pts[i - 1][1], 4), toWorld(pts[i][0], pts[i][1], 4)));
      const tube = new THREE.Mesh(
        track(new THREE.TubeGeometry(routeCurve, Math.max(64, pts.length * 12), 4, 8, false)),
        track(new THREE.MeshStandardMaterial({ color: "#ec1c8c", emissive: "#ec1c8c", emissiveIntensity: 0.8 })),
      );
      scene.add(tube);
      scene.add(mover);
    }

    // User marker
    const userGroup = new THREE.Group();
    if (user) {
      const dot = new THREE.Mesh(track(new THREE.SphereGeometry(9, 24, 16)), track(new THREE.MeshStandardMaterial({ color: "#3b82f6", emissive: "#1d4ed8", emissiveIntensity: 0.6 })));
      dot.position.y = 10;
      dot.castShadow = true;
      const ring = new THREE.Mesh(track(new THREE.RingGeometry(12, 16, 40)), track(new THREE.MeshBasicMaterial({ color: "#60a5fa", transparent: true, side: THREE.DoubleSide })));
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 2;
      ring.name = "ring";
      userGroup.add(dot, ring);
      userGroup.position.copy(toWorld(user.x, user.y));
      scene.add(userGroup);
    }

    // Pins: the chat's destination (and its other suggestions) are always shown, highlighted.
    // Everything else lives in one hidden group per category filter, toggled from the filters.
    const makePin = (x: number, y: number, color: string, label: string, highlight = false) => {
      const sp = new THREE.Sprite(track(new THREE.SpriteMaterial({ map: track(pinTexture(color, label, highlight)), depthWrite: false })));
      const s = highlight ? 1.5 : 1;
      sp.scale.set(44 * s, 55 * s, 1);
      sp.center.set(0.5, 0.02);
      sp.position.copy(toWorld(x, y, highlight ? 16 : 10));
      sp.renderOrder = highlight ? 10 : 5;
      return sp;
    };
    const pinLabel = (p: { category: PoiCategory; legend_number?: string | null }) => {
      const f = filterFor(p.category);
      return f?.label ?? p.legend_number ?? f?.icon ?? "★";
    };
    const targetIds = new Set(card?.pois.map((p) => p.id));
    card?.pois.forEach((p, i) => {
      const pin = makePin(p.x, p.y, i === 0 ? "#ec1c8c" : "#b02ad1", pinLabel(p), i === 0);
      scene.add(pin);
      const tag = nameTag(p.name, i === 0 ? "target" : "suggestion", "#b02ad1");
      tag.position.copy(toWorld(p.x, p.y, i === 0 ? 100 : 68));
      scene.add(tag);
    });

    const groups = groupsRef.current;
    groups.clear();
    for (const f of FILTERS) {
      const g = new THREE.Group();
      g.visible = activeRef.current.has(f.id);
      groups.set(f.id, g);
      scene.add(g);
    }
    const pickable: THREE.Sprite[] = [];
    loadPois().then((pois) => {
      if (disposed) return;
      for (const p of pois) {
        const f = filterFor(p.category);
        if (!f || p.x == null || p.y == null || targetIds.has(p.id)) continue;
        const group = groups.get(f.id)!;
        const pin = makePin(p.x, p.y, f.color, pinLabel(p));
        pin.userData.poi = p;
        pickable.push(pin);
        group.add(pin);
        const tag = nameTag(p.name, "category", f.color);
        tag.position.copy(toWorld(p.x, p.y, 68));
        group.add(tag);
        tags.push({ obj: tag, group, w: Math.min(190, p.name.length * 6.6 + 18) });
      }
    });

    // Tap a pin -> select that place (a drag that orbits the camera is not a tap).
    const ray = new THREE.Raycaster();
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY }; };
    const onUp = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
      const r = renderer.domElement.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
      const hit = ray.intersectObjects(pickable.filter((s) => s.parent?.visible), false)[0];
      const poi = hit?.object.userData.poi as Poi | undefined;
      if (poi) onSelectRef.current?.(poi);
    };
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointerup", onUp);

    // Declutter: nearest tags first; hide a tag if it would overlap one already placed or is too far away.
    const proj = new THREE.Vector3();
    const declutter = () => {
      const w2 = el.clientWidth / 2, h2 = el.clientHeight / 2;
      const placed: [number, number, number, number][] = [];
      const shown = tags.filter((t) => t.group.visible);
      const dist = new Map(shown.map((t) => [t, camera.position.distanceTo(t.obj.getWorldPosition(proj))]));
      shown.sort((a, b) => dist.get(a)! - dist.get(b)!);
      for (const t of shown) {
        if (dist.get(t)! > 1500) { t.obj.visible = false; continue; }
        proj.copy(t.obj.getWorldPosition(proj)).project(camera);
        const x = proj.x * w2 + w2, y = -proj.y * h2 + h2;
        const box: [number, number, number, number] = [x - t.w / 2 - 3, y - 22, x + t.w / 2 + 3, y + 2];
        const hit = placed.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]);
        t.obj.visible = !hit;
        if (!hit) placed.push(box);
      }
    };

    // Procedural buildings (cubes) + trees from the map image
    voxelize(MAP_IMAGE.url).then(({ buildings, trees }) => {
      if (disposed) return;
      // Stages are taller: NIBIRU Arena, Central Stage, Berăria
      const venueSpots = [toWorld(2584, 1623), toWorld(3209, 683), toWorld(1773, 731)];
      const box = track(new THREE.BoxGeometry(1, 1, 1));
      box.translate(0, 0.5, 0);
      buildingMat = track(new THREE.MeshStandardMaterial({ roughness: 0.8, emissive: "#ff4fb8", emissiveIntensity: 0.45 * nightGlow }));
      const bMesh = new THREE.InstancedMesh(box, buildingMat, buildings.length);
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const vox = SAMPLE * K * 0.98;
      buildings.forEach((b, i) => {
        const p = toWorld(b.x, b.y);
        const nearVenue = venueSpots.some((v) => v.distanceTo(p) < 75);
        const hgt = nearVenue ? 26 + hash(i) * 14 : 6 + Math.floor(hash(i) * 3) * 4;
        m.compose(p, q, new THREE.Vector3(vox, hgt, vox));
        bMesh.setMatrixAt(i, m);
        bMesh.setColorAt(i, b.color.clone().offsetHSL(0, 0.05, 0.04));
      });
      bMesh.castShadow = true;
      bMesh.receiveShadow = true;
      scene.add(bMesh);

      const crown = track(new THREE.IcosahedronGeometry(5.5, 0));
      crown.translate(0, 13, 0);
      const trunk = track(new THREE.CylinderGeometry(1, 1.3, 9, 5));
      trunk.translate(0, 4.5, 0);
      const crowns = new THREE.InstancedMesh(crown, track(new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.9 })), trees.length);
      const trunks = new THREE.InstancedMesh(trunk, track(new THREE.MeshStandardMaterial({ color: "#6b4226" })), trees.length);
      const greens = ["#3f9d4a", "#4caf50", "#2e7d32", "#5cb85c"].map((c) => new THREE.Color(c));
      trees.forEach((t, i) => {
        const s = 0.8 + hash(i + 7) * 0.6;
        m.compose(toWorld(t.x + (hash(i) - 0.5) * 4, t.y + (hash(i + 3) - 0.5) * 4), q, new THREE.Vector3(s, s, s));
        crowns.setMatrixAt(i, m);
        trunks.setMatrixAt(i, m);
        crowns.setColorAt(i, greens[i % greens.length]);
      });
      crowns.castShadow = trunks.castShadow = true;
      scene.add(crowns, trunks);
    });

    // Render loop
    const timer = new THREE.Timer();
    let frame = 0;
    renderer.setAnimationLoop((now) => {
      timer.update(now);
      const t = timer.getElapsed();
      planet.rotation.y = t * 0.08;
      planet.position.y = 380 + Math.sin(t * 0.6) * 12;
      glow.position.y = planet.position.y;
      const along = routeCurve?.getPointAt(Math.min(0.999, (t * 0.12) % 1)); // CurvePath can return null at segment edges
      if (along) mover.position.copy(along).setY(10);
      const ring = userGroup.getObjectByName("ring");
      if (ring) {
        const k = 1 + ((t * 0.8) % 1) * 1.8;
        ring.scale.set(k, k, k);
        ((ring as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 1 - ((t * 0.8) % 1);
      }
      if (flight) {
        flight.t = Math.min(1, flight.t + timer.getDelta() * 1.6);
        const e = 1 - Math.pow(1 - flight.t, 3);
        const next = flight.from.clone().lerp(flight.to, e);
        camera.position.add(next.clone().sub(controls.target));
        controls.target.copy(next);
        if (flight.t >= 1) flight = null;
      }
      controls.update();
      if (++frame % 6 === 0) declutter();
      renderer.render(scene, camera);
      labelRenderer.render(scene, camera);
    });

    const ro = new ResizeObserver(() => {
      const w = el.clientWidth, h = el.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h);
      labelRenderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    });
    ro.observe(el);

    api3d.current = { scene, makePin, flyTo, setLight, track };
    setReady((n) => n + 1);

    return () => {
      disposed = true;
      api3d.current = null;
      ro.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onDown);
      renderer.domElement.removeEventListener("pointerup", onUp);
      renderer.setAnimationLoop(null);
      controls.dispose();
      scene.traverse((o) => { if (o instanceof THREE.InstancedMesh) o.dispose(); });
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      renderer.domElement.remove();
      labelRenderer.domElement.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card, user?.x, user?.y]);

  // Light for the hour (no rebuild)
  useEffect(() => {
    api3d.current?.setLight(hour ?? new Date().getHours() + new Date().getMinutes() / 60);
  }, [hour, ready]);

  // Selected place: big pin + name tag, camera flies there.
  useEffect(() => {
    const a = api3d.current;
    if (!a || !selected || selected.x == null || selected.y == null) return;
    const f = filterFor(selected.category);
    const pin = a.makePin(selected.x, selected.y, "#ec1c8c", f?.label ?? selected.legend_number ?? f?.icon ?? "★", true);
    const tag = nameTag(selected.name, "target", "#ec1c8c");
    tag.position.copy(toWorld(selected.x, selected.y, 100));
    a.scene.add(pin, tag);
    a.flyTo(selected.x, selected.y);
    return () => {
      a.scene.remove(pin, tag);
      tag.element.remove();
    };
  }, [selected, ready]);

  return (
    <div className={`relative ${className ?? "h-full w-full"}`}>
      <div ref={host} className="h-full w-full overflow-hidden" />
      {/* Own filter bar only when no explorer controls the filters (e.g. the /map3d test page) */}
      {!activeProp && (
        <div className="absolute inset-x-0 top-0 z-10 flex gap-2 overflow-x-auto px-3 py-3 [scrollbar-width:none]">
          {FILTERS.map((f) => {
            const on = active.has(f.id);
            return (
              <button key={f.id} onClick={() => toggle(f.id)} title={f.name} aria-pressed={on}
                className={`flex h-10 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-medium shadow-lg transition ${on ? "bg-night-2 text-white" : "bg-night-2/85 text-white/75 hover:text-white"}`}
                style={{ border: `2px solid ${on ? f.color : "rgba(255,255,255,0.12)"}`, boxShadow: on ? `0 0 14px ${f.color}` : undefined }}>
                <span className="text-base leading-none">{f.icon}</span>
                <span className="whitespace-nowrap">{f.short[lang]}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
