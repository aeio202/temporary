// 3D miniature ("diorama") of one major location: the location's area cut out of our map image, standing on a rounded
// pedestal, with extruded stalls and trees derived from the map (same procedural approach as Map3D). Lazy-loaded.
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { MAP_IMAGE } from "../lib/map.ts";
import { SAMPLE, glowTexture, hash, pinTexture, voxelize } from "./three/procedural.ts";

const W = MAP_IMAGE.width;
const H = MAP_IMAGE.height;

export default function DioramaScene({ crop, focus, pinLabel, accent, className }: {
  crop: [number, number, number, number];
  /** The location's main point (image px): pin, glow, taller "stage" blocks around it. */
  focus: { x: number; y: number };
  pinLabel: string;
  accent: string;
  className?: string;
}) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let disposed = false;
    const disposables: { dispose: () => void }[] = [];
    const track = <T extends { dispose: () => void }>(x: T) => (disposables.push(x), x);

    const [x0, y0, x1, y1] = crop;
    const w = x1 - x0;
    const h = y1 - y0;
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const local = (x: number, y: number, up = 0) => new THREE.Vector3(x - cx, up, y - cy);
    const size = Math.max(w, h);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(el.clientWidth, el.clientHeight);
    renderer.setClearColor(0x000000, 0);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.style.display = "block";
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, el.clientWidth / el.clientHeight, 5, size * 20);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.enablePan = false;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.7;
    controls.maxPolarAngle = 1.2;
    controls.minDistance = size * 0.8;
    controls.maxDistance = size * 3;
    // Target above the model so it sits in the lower part of the frame (panels float over the top).
    controls.target.set(0, size * 0.16, 0);
    // Far enough to see the whole pedestal on a narrow phone screen (fit by width as well as height).
    const fit = Math.max(1.1, 0.95 / (el.clientWidth / el.clientHeight));
    camera.position.set(size * 0.95 * fit, size * 1.15 * fit, size * 1.4 * fit);
    controls.update();
    let resumeTimer: ReturnType<typeof setTimeout> | undefined;
    controls.addEventListener("start", () => { controls.autoRotate = false; clearTimeout(resumeTimer); });
    controls.addEventListener("end", () => { resumeTimer = setTimeout(() => (controls.autoRotate = true), 4000); });

    // Lights
    scene.add(new THREE.HemisphereLight("#f1e6ff", "#3a1670", 1.6));
    const sun = new THREE.DirectionalLight("#fff3e0", 2.4);
    sun.position.set(-size * 0.6, size * 1.4, size * 0.8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -size, right: size, top: size, bottom: -size, near: 10, far: size * 4 });
    sun.shadow.bias = -0.0006;
    scene.add(sun);

    // Pedestal: rounded slab, top surface at y = 0
    const margin = 26;
    const pw = w + margin * 2;
    const ph = h + margin * 2;
    const r = 40;
    const shape = new THREE.Shape();
    shape.moveTo(-pw / 2 + r, -ph / 2);
    shape.lineTo(pw / 2 - r, -ph / 2);
    shape.quadraticCurveTo(pw / 2, -ph / 2, pw / 2, -ph / 2 + r);
    shape.lineTo(pw / 2, ph / 2 - r);
    shape.quadraticCurveTo(pw / 2, ph / 2, pw / 2 - r, ph / 2);
    shape.lineTo(-pw / 2 + r, ph / 2);
    shape.quadraticCurveTo(-pw / 2, ph / 2, -pw / 2, ph / 2 - r);
    shape.lineTo(-pw / 2, -ph / 2 + r);
    shape.quadraticCurveTo(-pw / 2, -ph / 2, -pw / 2 + r, -ph / 2);
    const slab = track(new THREE.ExtrudeGeometry(shape, { depth: 34, bevelEnabled: true, bevelThickness: 6, bevelSize: 6, bevelSegments: 4, curveSegments: 16 }));
    slab.rotateX(-Math.PI / 2);
    slab.computeBoundingBox();
    slab.translate(0, -slab.boundingBox!.max.y - 0.3, 0);
    const pedestal = new THREE.Mesh(slab, track(new THREE.MeshStandardMaterial({ color: "#efe9fb", roughness: 0.35, metalness: 0.05 })));
    pedestal.receiveShadow = true;
    scene.add(pedestal);
    // Accent rim just under the top edge
    const rim = new THREE.Mesh(
      track(new THREE.BoxGeometry(pw - 30, 3, ph - 30)),
      track(new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 0.5 })),
    );
    rim.position.y = -30;
    scene.add(rim);

    // The map, cropped to this location
    const tex = track(new THREE.TextureLoader().load(MAP_IMAGE.url));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    tex.repeat.set(w / W, h / H);
    tex.offset.set(x0 / W, 1 - y1 / H);
    const ground = new THREE.Mesh(track(new THREE.PlaneGeometry(w, h)), track(new THREE.MeshLambertMaterial({ map: tex })));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = 0.3;
    ground.receiveShadow = true;
    scene.add(ground);

    // Highlighted location: pin, glow, pulsing ring
    const pin = new THREE.Sprite(track(new THREE.SpriteMaterial({ map: track(pinTexture(accent, pinLabel, true)), depthWrite: false })));
    pin.scale.set(size * 0.11, size * 0.14, 1);
    pin.center.set(0.5, 0.02);
    pin.position.copy(local(focus.x, focus.y, size * 0.09));
    pin.renderOrder = 10;
    scene.add(pin);
    const glow = new THREE.Sprite(track(new THREE.SpriteMaterial({ map: track(glowTexture()), blending: THREE.AdditiveBlending, depthWrite: false })));
    glow.scale.set(size * 0.5, size * 0.5, 1);
    glow.position.copy(local(focus.x, focus.y, 6));
    scene.add(glow);
    const ring = new THREE.Mesh(track(new THREE.RingGeometry(14, 18, 48)), track(new THREE.MeshBasicMaterial({ color: accent, transparent: true, side: THREE.DoubleSide })));
    ring.rotation.x = -Math.PI / 2;
    ring.position.copy(local(focus.x, focus.y, 1));
    scene.add(ring);

    // Buildings + trees inside the crop (shared, cached voxelisation of the map image)
    voxelize(MAP_IMAGE.url).then(({ buildings, trees }) => {
      if (disposed) return;
      const inside = (p: { x: number; y: number }) => p.x > x0 + 3 && p.x < x1 - 3 && p.y > y0 + 3 && p.y < y1 - 3;
      const bs = buildings.filter(inside);
      const ts = trees.filter(inside);
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const box = track(new THREE.BoxGeometry(1, 1, 1));
      box.translate(0, 0.5, 0);
      const bMesh = new THREE.InstancedMesh(box, track(new THREE.MeshStandardMaterial({ roughness: 0.7 })), Math.max(1, bs.length));
      bMesh.count = bs.length;
      bs.forEach((b, i) => {
        const nearFocus = Math.hypot(b.x - focus.x, b.y - focus.y) < 85;
        const hgt = nearFocus ? 22 + hash(i) * 16 : 6 + Math.floor(hash(i) * 3) * 4;
        m.compose(local(b.x, b.y), q, new THREE.Vector3(SAMPLE * 0.98, hgt, SAMPLE * 0.98));
        bMesh.setMatrixAt(i, m);
        bMesh.setColorAt(i, b.color.clone().offsetHSL(0, 0.06, 0.05));
      });
      bMesh.castShadow = bMesh.receiveShadow = true;
      scene.add(bMesh);

      const crown = track(new THREE.IcosahedronGeometry(5.5, 0));
      crown.translate(0, 13, 0);
      const trunk = track(new THREE.CylinderGeometry(1, 1.3, 9, 5));
      trunk.translate(0, 4.5, 0);
      const crowns = new THREE.InstancedMesh(crown, track(new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.9 })), Math.max(1, ts.length));
      const trunks = new THREE.InstancedMesh(trunk, track(new THREE.MeshStandardMaterial({ color: "#6b4226" })), Math.max(1, ts.length));
      crowns.count = trunks.count = ts.length;
      const greens = ["#3f9d4a", "#4caf50", "#2e7d32", "#5cb85c"].map((c) => new THREE.Color(c));
      ts.forEach((t, i) => {
        const s = 0.8 + hash(i + 7) * 0.6;
        m.compose(local(t.x + (hash(i) - 0.5) * 3, t.y + (hash(i + 3) - 0.5) * 3), q, new THREE.Vector3(s, s, s));
        crowns.setMatrixAt(i, m);
        trunks.setMatrixAt(i, m);
        crowns.setColorAt(i, greens[i % greens.length]);
      });
      crowns.castShadow = trunks.castShadow = true;
      scene.add(crowns, trunks);
    });

    const timer = new THREE.Timer();
    renderer.setAnimationLoop((t) => {
      timer.update(t);
      const s = timer.getElapsed();
      const k = 1 + ((s * 0.7) % 1) * 2.2;
      ring.scale.set(k, k, k);
      (ring.material as THREE.MeshBasicMaterial).opacity = 1 - ((s * 0.7) % 1);
      pin.position.y = size * 0.09 + Math.sin(s * 2) * 3;
      controls.update();
      renderer.render(scene, camera);
    });

    const ro = new ResizeObserver(() => {
      const cw = el.clientWidth, ch = el.clientHeight;
      if (!cw || !ch) return;
      renderer.setSize(cw, ch);
      camera.aspect = cw / ch;
      camera.updateProjectionMatrix();
    });
    ro.observe(el);

    return () => {
      disposed = true;
      clearTimeout(resumeTimer);
      ro.disconnect();
      renderer.setAnimationLoop(null);
      controls.dispose();
      scene.traverse((o) => { if (o instanceof THREE.InstancedMesh) o.dispose(); });
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [crop, focus.x, focus.y, pinLabel, accent]);

  return <div ref={host} className={className ?? "h-full w-full"} />;
}
