// Procedural helpers shared by the 3D map and the location dioramas (three.js; only imported by lazy-loaded modules).
import * as THREE from "three";
import { MAP_IMAGE } from "../../lib/map.ts";

const W = MAP_IMAGE.width;
const H = MAP_IMAGE.height;
export const SAMPLE = 6; // image px per voxel

export function hash(i: number) {
  let x = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

export function pinTexture(color: string, label: string, highlight: boolean) {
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

export function glowTexture() {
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

/** Classify the downsampled map image into building / tree voxels. */
async function voxelizeOnce(url: string) {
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
      if (x < 930 && y > 400) continue; // the printed legend panel stays flat
      if (x > 1780 && y < 290) continue; // so does the printed "NIBIRU · HARTA OFICIALA" title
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

const voxelCache = new Map<string, ReturnType<typeof voxelizeOnce>>();
/** Buildings + trees derived from the map image (computed once per image, then cached). */
export function voxelize(url: string) {
  let p = voxelCache.get(url);
  if (!p) {
    p = voxelizeOnce(url);
    voxelCache.set(url, p);
  }
  return p;
}
