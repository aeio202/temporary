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
import { buildOfficialBuildings, loadOfficialScene } from "./officialBuildings3D.ts";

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
      if (x < 200 || x > 3560) continue; // and the DN39 road strip / the sea (its pink boats are not buildings)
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

// ---------- light (follows the sun, like the official map's 3D view) ----------

type Rig = { sky: THREE.Color; hemiSky: THREE.Color; hemiGround: THREE.Color; hemiI: number; sunC: THREE.Color; sunI: number };
const rig = (sky: string, hs: string, hg: string, hi: number, sc: string, si: number): Rig =>
  ({ sky: new THREE.Color(sky), hemiSky: new THREE.Color(hs), hemiGround: new THREE.Color(hg), hemiI: hi, sunC: new THREE.Color(sc), sunI: si });
/** Night = the original NIBIRU look. Day / sunset only brighten and warm it, never darker, so the cubes keep their shading. */
const NIGHT = rig("#1d0a3a", "#c9a6ff", "#2a0f4a", 1.4, "#fff1dc", 2.2);
const DAY = rig("#3b1d6e", "#e6d9ff", "#3a1a5c", 1.6, "#fff6e6", 2.5);
const SUNSET = rig("#3a1450", "#ffd6e8", "#2f0f4a", 1.45, "#ffc59a", 2.3);

/** Sun elevation (-1..1) on a July day in Costinești: sunrise ~5:45, sunset ~20:45 (Bucharest time). */
const sunElevation = (h: number) => Math.sin((Math.PI * (h - 5.75)) / 15);

function lightAt(hour: number) {
  const h = ((hour % 24) + 24) % 24;
  const e = sunElevation(h);
  const day = Math.min(1, Math.max(0, e / 0.35));
  const dusk = Math.max(0, 1 - Math.abs(e - 0.1) / 0.18);
  const mix = (k: keyof Rig) => {
    const a = NIGHT[k], b = DAY[k], c = SUNSET[k];
    if (a instanceof THREE.Color) return (a as THREE.Color).clone().lerp(b as THREE.Color, day).lerp(c as THREE.Color, dusk * 0.7);
    return (a as number) + ((b as number) - (a as number)) * day + ((c as number) - (a as number)) * dusk * 0.5;
  };
  // The sun travels east -> west over the day; at night it stays where the original rig had it.
  const arc = Math.min(Math.PI, Math.max(0, (Math.PI * (h - 5.75)) / 15));
  const sunPos = e > 0
    ? new THREE.Vector3(-1500 * Math.cos(arc), 450 + 1100 * e, 800)
    : new THREE.Vector3(-700, 1400, 900);
  return { sky: mix("sky") as THREE.Color, hemiSky: mix("hemiSky") as THREE.Color, hemiGround: mix("hemiGround") as THREE.Color, hemiI: mix("hemiI") as number, sunC: mix("sunC") as THREE.Color, sunI: mix("sunI") as number, sunPos };
}

// ---------- camera views + the official flight (1.4 s, ease-in-out cubic) ----------

type View = { target: THREE.Vector3; dist: number; theta: number; phi: number };
const FLIGHT_MS = 1400;
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
/** Official "pitch" is the elevation above the horizon; three.js Spherical.phi is measured from straight up. */
const phiFromPitch = (pitch: number) => Math.PI / 2 - pitch;

/** Flat ribbon along a polyline (the route band), joints mitred, lying just above the map. */
function ribbon(points: THREE.Vector3[], halfWidth: number, y: number) {
  const pts = points.filter((p, i) => i === 0 || p.distanceTo(points[i - 1]) > 0.01);
  const pos: number[] = [];
  const idx: number[] = [];
  const perp = (a: THREE.Vector3, b: THREE.Vector3) => { const d = b.clone().sub(a).setY(0).normalize(); return new THREE.Vector3(-d.z, 0, d.x); };
  for (let i = 0; i < pts.length; i++) {
    const nPrev = i > 0 ? perp(pts[i - 1], pts[i]) : null;
    const nNext = i < pts.length - 1 ? perp(pts[i], pts[i + 1]) : null;
    let n = (nPrev && nNext ? nPrev.clone().add(nNext) : (nPrev ?? nNext)!).normalize();
    const cos = nPrev && nNext ? Math.max(0.35, n.dot(nNext)) : 1;
    n = n.multiplyScalar(halfWidth / cos);
    pos.push(pts[i].x + n.x, y, pts[i].z + n.z, pts[i].x - n.x, y, pts[i].z - n.z);
    if (i > 0) { const a = 2 * (i - 1); idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

type Props = {
  card?: MapCard | null;
  user?: Pt | null;
  className?: string;
  /** Category filters shown (ids from FILTERS). When omitted, the 3D view shows its own filter bar. */
  active?: Set<string>;
  /** Selected place: pulsing ring + big pin; the camera rotates and zooms in on it. */
  selected?: Poi | null;
  /** A pin was tapped (null = tap on empty ground). */
  onSelect?: (p: Poi | null) => void;
  /** Hour of day for the light (0-24). Defaults to the browser's hour. */
  hour?: number;
  /** Screen position of the selected place (wide screens float the place card next to it). */
  onAnchor?: (pt: { x: number; y: number } | null) => void;
  /** Bump to fly to the user's position ("Locația mea"). */
  focusUserKey?: number;
  /** Bump to fly back to the whole map ("Înapoi pe hartă"). */
  homeKey?: number;
  /**
   * Extra 3D content from another feature (e.g. the CCTV planner on /staff/cameras). Called when the scene is ready
   * and again when the function changes; return a cleanup that removes what was added.
   */
  overlay?: (ctx: Overlay3D) => void | (() => void);
  /** false = hide the cubes and trees guessed from the map image (the overlay brings the official buildings). */
  procedural?: boolean;
  /**
   * The official buildings, planets and trees (data/cameras/scene.json) instead of the cubes guessed from the image.
   * Default true; the cubes are only the fallback when the geometry can't be loaded. false = neither (an overlay
   * draws its own, e.g. the CCTV planner).
   */
  official?: boolean;
};

/** What an overlay gets to draw with. Positions are image pixels, like everywhere else in the app. */
export type Overlay3D = {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** The WebGL canvas (for picking). */
  dom: HTMLElement;
  /** Image pixel (+ height in world units) -> world position. */
  toWorld: (x: number, y: number, h?: number) => THREE.Vector3;
  /** World units per image pixel. */
  unitsPerPx: number;
  flyTo: (to: Partial<{ target: THREE.Vector3; dist: number; theta: number; phi: number }>) => void;
  /** Darken (multiply) the map image so coloured layers read well on it; null = back to normal. */
  tintMap: (color: THREE.ColorRepresentation | null) => void;
};

type Scene3D = {
  scene: THREE.Scene;
  track: <T extends { dispose: () => void }>(x: T) => T;
  makePin: (x: number, y: number, color: string, label: string, highlight?: boolean) => THREE.Sprite;
  pinLabel: (p: { category: PoiCategory; legend_number?: string | null }) => string;
  view: () => View;
  flyTo: (to: Partial<View>) => void;
  home: () => void;
  setLight: (hour: number) => void;
  pulses: Set<{ obj: THREE.Object3D; amp: number; speed: number }>;
  setSelectedWorld: (p: THREE.Vector3 | null) => void;
  fitDist: (sx: number, sz: number) => number;
  camera: THREE.PerspectiveCamera;
  dom: HTMLElement;
  /** Cubes + trees generated from the map image. */
  procedural: THREE.Group;
  tintMap: (color: THREE.ColorRepresentation | null) => void;
};

export default function Map3D({ card, user, className, active: activeProp, selected, onSelect, hour, onAnchor, focusUserKey, homeKey, overlay, procedural: showProcedural, official = true }: Props) {
  const officialRef = useRef(official); // read once, when the scene is built
  const host = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const { lang } = useLang();
  const [ownActive, setOwnActive] = useState<Set<string>>(() => new Set()); // no category highlighted by default
  const active = activeProp ?? ownActive;
  const activeRef = useRef(active);
  activeRef.current = active;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const onAnchorRef = useRef(onAnchor);
  onAnchorRef.current = onAnchor;
  const groupsRef = useRef(new Map<string, THREE.Group>());
  const s3d = useRef<Scene3D | null>(null);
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

  // ---------- the scene (built once) ----------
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
    const tags: { obj: CSS2DObject; group: THREE.Object3D; w: number }[] = [];

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#1d0a3a");
    scene.fog = new THREE.Fog("#1d0a3a", 2600, 6500);

    const camera = new THREE.PerspectiveCamera(45, el.clientWidth / el.clientHeight, 5, 20000);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.maxPolarAngle = 1.32;
    controls.minDistance = 90;
    controls.maxDistance = 3800;
    controls.screenSpacePanning = false;

    // Camera as (target, distance, azimuth, polar) so flights can rotate and zoom at the same time.
    const sph = new THREE.Spherical();
    const view = (): View => {
      sph.setFromVector3(camera.position.clone().sub(controls.target));
      return { target: controls.target.clone(), dist: sph.radius, theta: sph.theta, phi: sph.phi };
    };
    const setView = (v: View) => {
      controls.target.copy(v.target);
      camera.position.copy(v.target).add(new THREE.Vector3().setFromSphericalCoords(v.dist, v.phi, v.theta));
    };
    const homeView: View = { target: toWorld(2530, 1150), dist: 2050, theta: 0, phi: phiFromPitch(0.88) };
    setView(homeView);
    controls.update();
    let flight: { t0: number; d0: View; d1: View } | null = null;
    const flyTo = (to: Partial<View>) => {
      const d0 = view();
      const d1 = { ...d0, ...to, target: (to.target ?? d0.target).clone() };
      while (d1.theta - d0.theta > Math.PI) d1.theta -= 2 * Math.PI; // shortest turn
      while (d1.theta - d0.theta < -Math.PI) d1.theta += 2 * Math.PI;
      flight = { t0: performance.now(), d0, d1 };
    };
    const home = () => flyTo(homeView);

    // Lights (follow the hour)
    const hemi = new THREE.HemisphereLight("#c9a6ff", "#2a0f4a", 1.4);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight("#fff1dc", 2.2);
    sun.position.set(-700, 1400, 900);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -1400, right: 1400, top: 900, bottom: -900, near: 100, far: 4000 });
    sun.shadow.bias = -0.0005;
    scene.add(sun);
    const setLight = (h: number) => {
      const L = lightAt(h);
      (scene.background as THREE.Color).copy(L.sky);
      (scene.fog as THREE.Fog).color.copy(L.sky);
      hemi.color.copy(L.hemiSky);
      hemi.groundColor.copy(L.hemiGround);
      hemi.intensity = L.hemiI;
      sun.color.copy(L.sunC);
      sun.intensity = L.sunI;
      sun.position.copy(L.sunPos);
    };

    // Purple world + grid
    const ground = new THREE.Mesh(track(new THREE.PlaneGeometry(16000, 16000)), track(new THREE.MeshLambertMaterial({ color: "#3a1670" })));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -1;
    scene.add(ground);
    const grid = new THREE.GridHelper(16000, 160, "#6d3fc0", "#4a2295");
    grid.position.y = -0.5;
    scene.add(grid);
    // Ground, grid and map lie within one unit of each other: seen from far away the depth buffer cannot tell them
    // apart, and the grid lines bleed through the map and flicker when the camera moves. Nothing is ever below the
    // ground, so draw the three in a fixed order instead of relying on depth.
    (ground.material as THREE.Material).depthWrite = false;
    ground.renderOrder = -3;
    Object.assign(grid.material as THREE.Material, { depthTest: false, depthWrite: false });
    grid.renderOrder = -2;

    // The official 2D map as the resort ground
    const tex = track(new THREE.TextureLoader().load(MAP_IMAGE.url));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const mapPlane = new THREE.Mesh(track(new THREE.PlaneGeometry(W * K, H * K)), track(new THREE.MeshLambertMaterial({ map: tex })));
    mapPlane.rotation.x = -Math.PI / 2;
    mapPlane.receiveShadow = true;
    mapPlane.renderOrder = -1;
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

    // Pins keep a readable size at any zoom (official: scale with camera distance).
    const pins = new Set<THREE.Sprite>();
    const makePin = (x: number, y: number, color: string, label: string, highlight = false) => {
      const sp = new THREE.Sprite(track(new THREE.SpriteMaterial({ map: track(pinTexture(color, label, highlight)), depthWrite: false })));
      const s = highlight ? 1.5 : 1;
      sp.userData.base = [44 * s, 55 * s];
      sp.scale.set(44 * s, 55 * s, 1);
      sp.center.set(0.5, 0.02);
      sp.position.copy(toWorld(x, y, highlight ? 16 : 10));
      sp.renderOrder = highlight ? 10 : 5;
      pins.add(sp);
      return sp;
    };
    const pinLabel = (p: { category: PoiCategory; legend_number?: string | null }) => {
      const f = filterFor(p.category);
      return f?.label ?? p.legend_number ?? f?.icon ?? "★";
    };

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
        if (!f || p.x == null || p.y == null) continue;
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

    // Picking: tap a pin -> select it; tap empty ground -> clear; a drag (orbit) is not a tap. Touching stops a flight.
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const hitPoi = (clientX: number, clientY: number) => {
      const r = renderer.domElement.getBoundingClientRect();
      ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const hit = ray.intersectObjects(pickable.filter((s) => s.parent?.visible), false)[0];
      return hit?.object.userData.poi as Poi | undefined;
    };
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY }; flight = null; };
    const onUp = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
      onSelectRef.current?.(hitPoi(e.clientX, e.clientY) ?? null);
    };
    // Hover (mouse only): the place's name follows the pointer.
    let hoverAt: { x: number; y: number } | null = null;
    const onMove = (e: PointerEvent) => { hoverAt = e.pointerType === "mouse" && !e.buttons ? { x: e.clientX, y: e.clientY } : null; };
    const onLeave = () => { hoverAt = null; if (tipRef.current) tipRef.current.style.display = "none"; };
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointerup", onUp);
    renderer.domElement.addEventListener("pointermove", onMove);
    renderer.domElement.addEventListener("pointerleave", onLeave);

    // Declutter: nearest tags first; hide a tag if it would overlap one already placed or is too far away.
    const proj = new THREE.Vector3();
    const declutter = () => {
      const w2 = el.clientWidth / 2, h2 = el.clientHeight / 2;
      const placed: [number, number, number, number][] = [];
      const shown = tags.filter((t) => t.group.visible && t.group.parent);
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

    // Buildings: the official geometry (real footprints and heights); the cubes guessed from the map image are the
    // fallback. Both live in `procedural` so the `procedural` prop hides either.
    const procedural = new THREE.Group();
    scene.add(procedural);
    const buildCubes = () => voxelize(MAP_IMAGE.url).then(({ buildings, trees }) => {
      if (disposed) return;
      // Stages are taller: NIBIRU Arena, Central Stage, Berăria
      const venueSpots = [toWorld(2584, 1623), toWorld(3209, 683), toWorld(1773, 731)];
      const box = track(new THREE.BoxGeometry(1, 1, 1));
      box.translate(0, 0.5, 0);
      const bMesh = new THREE.InstancedMesh(box, track(new THREE.MeshStandardMaterial({ roughness: 0.8 })), buildings.length);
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
      procedural.add(bMesh);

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
      procedural.add(crowns, trunks);
    });
    if (officialRef.current) {
      loadOfficialScene()
        .then((sc) => { if (!disposed) procedural.add(buildOfficialBuildings(sc, toWorld, K, track)); })
        .catch((err) => { console.warn("[map3d] official geometry unavailable, using cubes:", (err as Error).message); if (!disposed) void buildCubes(); });
    } else if (showProcedural !== false) {
      void buildCubes();
    }

    // Pulsing objects (selection ring, user ring): scale = 1 + amp * sin(speed * t)
    const pulses = new Set<{ obj: THREE.Object3D; amp: number; speed: number }>();
    let selectedWorld: THREE.Vector3 | null = null;
    /** Phones: the card is a bottom sheet, so the view slides up to keep the place above it (official: 30 %). */
    let offsetY = 0;

    // Render loop
    const timer = new THREE.Timer();
    let frame = 0;
    const tmp = new THREE.Vector3();
    renderer.setAnimationLoop((now) => {
      timer.update(now);
      const t = timer.getElapsed();
      planet.rotation.y = t * 0.08;
      planet.position.y = 380 + Math.sin(t * 0.6) * 12;
      glow.position.y = planet.position.y;
      for (const p of pulses) { const k = 1 + p.amp * Math.sin(p.speed * now); p.obj.scale.set(k, k, k); }

      if (flight) {
        const k = easeInOutCubic(Math.min(1, (performance.now() - flight.t0) / FLIGHT_MS));
        const { d0, d1 } = flight;
        setView({
          target: d0.target.clone().lerp(d1.target, k),
          dist: d0.dist + (d1.dist - d0.dist) * k,
          theta: d0.theta + (d1.theta - d0.theta) * k,
          phi: d0.phi + (d1.phi - d0.phi) * k,
        });
        if (k >= 1) flight = null;
      }
      controls.update();

      const w = el.clientWidth, h = el.clientHeight;
      const wantY = selectedWorld && w < 700 ? 0.12 : 0;
      offsetY += (wantY - offsetY) * 0.16;
      if (Math.abs(wantY - offsetY) < 0.001) offsetY = wantY;
      if (offsetY > 1e-4) camera.setViewOffset(w, h, 0, h * offsetY, w, h);
      else if (camera.view?.enabled) camera.clearViewOffset();

      for (const sp of pins) {
        let o: THREE.Object3D | null = sp;
        while (o && o !== scene) o = o.parent;
        if (!o) { pins.delete(sp); continue; } // its layer was removed
        const k = Math.min(2.2, Math.max(0.55, camera.position.distanceTo(sp.getWorldPosition(tmp)) / 800));
        const [bw, bh] = sp.userData.base as [number, number];
        sp.scale.set(bw * k, bh * k, 1);
      }
      if (++frame % 6 === 0) declutter();
      if (frame % 2 === 0) {
        // Card anchor + hover tooltip
        if (onAnchorRef.current) {
          if (selectedWorld) {
            tmp.copy(selectedWorld).setY(40).project(camera);
            onAnchorRef.current({ x: (tmp.x * 0.5 + 0.5) * w, y: (-tmp.y * 0.5 + 0.5) * h });
          } else onAnchorRef.current(null);
        }
        const tip = tipRef.current;
        if (tip) {
          const poi = hoverAt ? hitPoi(hoverAt.x, hoverAt.y) : undefined;
          renderer.domElement.style.cursor = poi ? "pointer" : "";
          if (poi && hoverAt) {
            const r = el.getBoundingClientRect();
            tip.textContent = poi.name;
            tip.style.display = "block";
            tip.style.left = `${hoverAt.x - r.left}px`;
            tip.style.top = `${hoverAt.y - r.top}px`;
          } else tip.style.display = "none";
        }
      }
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

    /** Camera distance that fits a ground box of size (sx, sz) on screen, whatever the aspect (phones are portrait). */
    const fitDist = (sx: number, sz: number) => {
      const vf = THREE.MathUtils.degToRad(camera.fov);
      const hf = 2 * Math.atan(Math.tan(vf / 2) * camera.aspect);
      return (Math.max(sx, sz) / 2) / Math.tan(Math.min(vf, hf) / 2) * 1.12;
    };

    s3d.current = {
      scene, track, makePin, pinLabel, view, flyTo, home, setLight, pulses, fitDist, camera, dom: renderer.domElement, procedural,
      tintMap: (color) => { (mapPlane.material as THREE.MeshLambertMaterial).color.set(color ?? "#ffffff"); },
      setSelectedWorld: (p) => { selectedWorld = p; },
    };
    setReady((n) => n + 1);

    return () => {
      disposed = true;
      s3d.current = null;
      ro.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onDown);
      renderer.domElement.removeEventListener("pointerup", onUp);
      renderer.domElement.removeEventListener("pointermove", onMove);
      renderer.domElement.removeEventListener("pointerleave", onLeave);
      renderer.setAnimationLoop(null);
      controls.dispose();
      scene.traverse((o) => { if (o instanceof THREE.InstancedMesh) o.dispose(); });
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      renderer.domElement.remove();
      labelRenderer.domElement.remove();
    };
  }, []);

  // ---------- light for the hour ----------
  useEffect(() => {
    s3d.current?.setLight(hour ?? new Date().getHours() + new Date().getMinutes() / 60);
  }, [hour, ready]);

  // ---------- overlay from another feature (CCTV planner) ----------
  useEffect(() => {
    if (s3d.current) s3d.current.procedural.visible = showProcedural !== false;
  }, [showProcedural, ready]);
  useEffect(() => {
    const a = s3d.current;
    if (!a || !overlay) return;
    return overlay({ scene: a.scene, camera: a.camera, dom: a.dom, toWorld, unitsPerPx: K, flyTo: a.flyTo, tintMap: a.tintMap }) ?? undefined;
  }, [overlay, ready]);

  // ---------- route / chat card: pink band + start/end rings; the camera frames the whole route ----------
  useEffect(() => {
    const a = s3d.current;
    if (!a || !card) return;
    const layer = new THREE.Group();
    card.pois.forEach((p, i) => {
      layer.add(a.makePin(p.x, p.y, i === 0 ? "#ec1c8c" : "#b02ad1", a.pinLabel(p), i === 0));
      const tag = nameTag(p.name, i === 0 ? "target" : "suggestion", "#b02ad1");
      tag.position.copy(toWorld(p.x, p.y, i === 0 ? 100 : 68));
      layer.add(tag);
    });
    const raw = card.route?.points ?? (card.user && card.pois[0] ? [[card.user.x, card.user.y], [card.pois[0].x, card.pois[0].y]] as [number, number][] : null);
    if (raw && raw.length > 1) {
      const pts = raw.map(([x, y]) => toWorld(x, y));
      const halo = new THREE.Mesh(a.track(ribbon(pts, 9, 1.2)), a.track(new THREE.MeshBasicMaterial({ color: "#ff3db8", transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide })));
      const core = new THREE.Mesh(a.track(ribbon(pts, 4, 1.6)), a.track(new THREE.MeshBasicMaterial({ color: "#ff3db8", side: THREE.DoubleSide })));
      halo.renderOrder = 7;
      core.renderOrder = 8;
      layer.add(halo, core);
      for (const end of [pts[0], pts[pts.length - 1]]) {
        const ring = new THREE.Mesh(a.track(new THREE.RingGeometry(12, 17, 48)), a.track(new THREE.MeshBasicMaterial({ color: "#ec4aa4", transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false })));
        ring.rotation.x = -Math.PI / 2;
        ring.position.copy(end).setY(2);
        ring.renderOrder = 8;
        layer.add(ring);
      }
      // Frame the route (official: distance grows with its size, pitch 0.95-1.1)
      // Frame the whole route (official: pitch 0.95-1.1, distance from its size). Turn so its long side runs
      // along the screen's long side, then pull back until both ends fit.
      const box = new THREE.Box3().setFromPoints(pts);
      const size = box.getSize(new THREE.Vector3());
      const cur = a.view();
      const portrait = (host.current?.clientHeight ?? 1) > (host.current?.clientWidth ?? 1);
      const along = size.x > size.z === portrait ? Math.PI / 2 : 0; // camera azimuth so the long side is "up" on portrait
      let theta = Math.round((cur.theta - along) / Math.PI) * Math.PI + along;
      if (Math.abs(theta - cur.theta) > Math.PI / 2) theta = cur.theta;
      const turned = Math.abs(Math.sin(theta)) > 0.7;
      const [sx, sz] = turned ? [size.z, size.x] : [size.x, size.z];
      a.flyTo({ target: box.getCenter(new THREE.Vector3()).setY(0), theta, dist: Math.max(260, Math.min(3400, a.fitDist(sx, sz * 0.75) + 80)), phi: phiFromPitch(1.0) });
    } else if (card.pois[0]) {
      a.flyTo({ target: toWorld(card.pois[0].x, card.pois[0].y), dist: 420, phi: phiFromPitch(0.92) });
    }
    a.scene.add(layer);
    return () => {
      a.scene.remove(layer);
      layer.traverse((o) => { if (o instanceof CSS2DObject) o.element.remove(); });
    };
  }, [card, ready]);

  // ---------- user marker: blue dot + pulsing ring ----------
  useEffect(() => {
    const a = s3d.current;
    if (!a || !user) return;
    const g = new THREE.Group();
    const dot = new THREE.Mesh(a.track(new THREE.SphereGeometry(9, 24, 16)), a.track(new THREE.MeshStandardMaterial({ color: "#3b82f6", emissive: "#1d4ed8", emissiveIntensity: 0.6 })));
    dot.position.y = 10;
    dot.castShadow = true;
    const ring = new THREE.Mesh(a.track(new THREE.RingGeometry(14, 19, 48)), a.track(new THREE.MeshBasicMaterial({ color: "#d91616", transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false })));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 2;
    g.add(dot, ring);
    g.position.copy(toWorld(user.x, user.y));
    a.scene.add(g);
    // official: 1 + 0.22 * (0.5 + 0.5 sin(0.005 t)) -> ~ 1.11 ± 0.11
    const pulse = { obj: ring, amp: 0.11, speed: 0.005 };
    a.pulses.add(pulse);
    return () => { a.pulses.delete(pulse); a.scene.remove(g); };
  }, [user?.x, user?.y, ready]);

  // "Locația mea": fly to the user (official: distance 95 m, pitch >= 0.88)
  useEffect(() => {
    const a = s3d.current;
    if (!a || !focusUserKey || !user) return;
    a.flyTo({ target: toWorld(user.x, user.y), dist: 300, phi: Math.min(a.view().phi, phiFromPitch(0.88)) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusUserKey, ready]);

  // "Înapoi pe hartă" / whole map
  useEffect(() => {
    if (homeKey) s3d.current?.home();
  }, [homeKey]);

  // ---------- selection: pulsing pink ring + big pin; the camera rotates to face the place and zooms in ----------
  useEffect(() => {
    const a = s3d.current;
    if (!a || !selected || selected.x == null || selected.y == null) { a?.setSelectedWorld(null); return; }
    const at = toWorld(selected.x, selected.y);
    const g = new THREE.Group();
    const ring = new THREE.Mesh(a.track(new THREE.RingGeometry(26, 32, 56)), a.track(new THREE.MeshBasicMaterial({ color: "#ec4aa4", transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false })));
    ring.rotation.x = -Math.PI / 2;
    ring.position.copy(at).setY(2.2);
    const pin = a.makePin(selected.x, selected.y, "#ec1c8c", a.pinLabel(selected), true);
    const tag = nameTag(selected.name, "target", "#ec1c8c");
    tag.position.copy(toWorld(selected.x, selected.y, 100));
    g.add(ring, pin, tag);
    a.scene.add(g);
    const pulse = { obj: ring, amp: 0.07, speed: 0.004 }; // official selection ring: 1 + 0.07 sin(0.004 t)
    a.pulses.add(pulse);
    a.setSelectedWorld(at);
    // Face the place from the resort's centre side (the official map turns to the building's front).
    const toCentre = toWorld(2530, 1100).sub(at).setY(0);
    const theta = toCentre.lengthSq() > 1 ? Math.atan2(toCentre.x, toCentre.z) : a.view().theta;
    a.flyTo({ target: at, dist: 480, theta, phi: phiFromPitch(0.92) });
    return () => {
      a.pulses.delete(pulse);
      a.scene.remove(g);
      tag.element.remove();
      a.setSelectedWorld(null);
    };
  }, [selected, ready]);

  return (
    <div className={`relative ${className ?? "h-full w-full"}`}>
      <div ref={host} className="h-full w-full overflow-hidden" />
      <div ref={tipRef} style={{ display: "none" }}
        className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-[130%] whitespace-nowrap rounded-full bg-night-2/95 px-2.5 py-1 text-xs font-semibold text-white shadow-lg" />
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
