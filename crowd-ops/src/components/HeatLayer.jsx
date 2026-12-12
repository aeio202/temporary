import { useEffect, useRef } from 'react';
import { useMap } from 'react-leaflet';
import L from '../lib/leafletGlobal.js';
import { MAP_IMAGE } from '../data/venue.js';
import { metersPerDegLon } from '../lib/geo.js';

// v2 density scale (team spec), colored with the daylight heat ramp.
// Heat intensity 1.0 ≈ 5 people/m²; gradient stops sit at each threshold on that scale.
export const DENSITY_SCALE = [
  { color: '#FFE7A3', name: 'Pale', density: '< 0.25 /m²', spacing: 'd > 2 m', stop: 0.05 },
  { color: '#FFB648', name: 'Amber', density: '0.25–0.7 /m²', spacing: 'd 1.2–2 m', stop: 0.14 },
  { color: '#F0662F', name: 'Orange', density: '0.7–1.6 /m²', spacing: 'd 0.8–1.2 m', stop: 0.32 },
  { color: '#C8243A', name: 'Red', density: '1.6–4 /m²', spacing: 'd 0.5–0.8 m', stop: 0.6 },
  { color: '#7A0F2E', name: 'Deep red', density: '> 4 /m²', spacing: 'd < 0.5 m · crush risk', stop: 0.85 },
];

export const HEAT_GRADIENT = Object.fromEntries(DENSITY_SCALE.map((s) => [s.stop, s.color]));

// The heatmap is computed ONCE per data update, in venue meters, onto a canvas that covers the map image.
// Leaflet then moves and scales that canvas with CSS like any image overlay, so panning and pinch/wheel
// zoom cost nothing. (leaflet.heat redrew and recolored the whole screen after every move and zoom.)
//
// Each pixel gets a smooth weighted average of nearby samples (Gaussian kernel), so its color matches
// the legend: intensity 0.32 is really ~1.6 people/m², not many overlapping dots piled up.
const M_PER_PX = 1.5; // canvas cell size in meters: ~465 × 325 px for the venue, smoothed by the browser
const SIGMA_M = 15; // kernel width; samples arrive every 14 m around hotspots, 35 m elsewhere
const CUTOFF_M = SIGMA_M * 3;
// Comfortable densities (below ~0.4 people/m²) stay see-through; color is fully on from ~1.9 people/m².
const MAX_ALPHA = 0.88;

const [[SOUTH, WEST], [NORTH, EAST]] = MAP_IMAGE.bounds;
const M_PER_DEG_LON = metersPerDegLon((SOUTH + NORTH) / 2);
const WIDTH = Math.round(((EAST - WEST) * M_PER_DEG_LON) / M_PER_PX);
const HEIGHT = Math.round(((NORTH - SOUTH) * 111320) / M_PER_PX);

// Kernel weights by squared distance in cells, precomputed once.
const R = Math.ceil(CUTOFF_M / M_PER_PX);
const KERNEL = new Float32Array((R + 1) * (R + 1) * 2 + 1);
for (let d2 = 0; d2 < KERNEL.length; d2++) KERNEL[d2] = Math.exp(-(d2 * M_PER_PX * M_PER_PX) / (2 * SIGMA_M * SIGMA_M));

// 256-entry color lookup: intensity (0..1 -> 0..255) -> RGB from the density gradient.
function makePalette() {
  const c = document.createElement('canvas');
  c.width = 1;
  c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  for (const [stop, color] of Object.entries(HEAT_GRADIENT)) g.addColorStop(Number(stop), color);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1, 256);
  return ctx.getImageData(0, 0, 1, 256).data;
}

const sumW = new Float32Array(WIDTH * HEIGHT); // Σ weight × kernel
const sumK = new Float32Array(WIDTH * HEIGHT); // Σ kernel

function drawHeat(canvas, points, palette) {
  const ctx = canvas.getContext('2d');
  sumW.fill(0);
  sumK.fill(0);
  const sx = WIDTH / (EAST - WEST);
  const sy = HEIGHT / (NORTH - SOUTH);
  for (const [lat, lon, w] of points || []) {
    const cx = Math.round((lon - WEST) * sx);
    const cy = Math.round((NORTH - lat) * sy);
    const x0 = Math.max(0, cx - R), x1 = Math.min(WIDTH - 1, cx + R);
    const y0 = Math.max(0, cy - R), y1 = Math.min(HEIGHT - 1, cy + R);
    for (let y = y0; y <= y1; y++) {
      const dy2 = (y - cy) * (y - cy);
      const row = y * WIDTH;
      for (let x = x0; x <= x1; x++) {
        const k = KERNEL[(x - cx) * (x - cx) + dy2];
        if (k < 0.011) continue; // outside 3σ
        sumW[row + x] += w * k;
        sumK[row + x] += k;
      }
    }
  }
  const img = ctx.createImageData(WIDTH, HEIGHT);
  const d = img.data;
  for (let i = 0; i < sumK.length; i++) {
    const k = sumK[i];
    if (!k) continue;
    // weighted average where samples are dense, fading out where they thin (the venue edge)
    const v = Math.min(1, (sumW[i] / k) * Math.min(1, k));
    if (v <= 0.005) continue;
    const c = Math.min(255, Math.round(v * 255)) * 4;
    const j = i * 4;
    d[j] = palette[c];
    d[j + 1] = palette[c + 1];
    d[j + 2] = palette[c + 2];
    d[j + 3] = Math.round(255 * MAX_ALPHA * Math.min(1, Math.max(0, (v - 0.08) / 0.3)));
  }
  ctx.putImageData(img, 0, 0);
}

// ImageOverlay that shows a <canvas> instead of an <img>: Leaflet positions and zoom-animates it
// exactly like the basemap, so the heat stays glued to the map during gestures.
const CanvasOverlay = L.ImageOverlay.extend({
  _initImage() {
    const el = (this._image = this._url);
    L.DomUtil.addClass(el, 'leaflet-image-layer');
    if (this._zoomAnimated) L.DomUtil.addClass(el, 'leaflet-zoom-animated');
    if (this.options.className) L.DomUtil.addClass(el, this.options.className);
    el.onselectstart = L.Util.falseFn;
    el.onmousemove = L.Util.falseFn;
  },
});

export default function HeatLayer({ points, opacity = 1 }) {
  const map = useMap();
  const ref = useRef(null);

  useEffect(() => {
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const layer = new CanvasOverlay(canvas, MAP_IMAGE.bounds, { interactive: false, className: 'heat-layer' }).addTo(map);
    ref.current = { layer, canvas, palette: makePalette() };
    return () => {
      map.removeLayer(layer);
      ref.current = null;
    };
  }, [map]);

  useEffect(() => {
    const h = ref.current;
    if (h) drawHeat(h.canvas, points, h.palette);
  }, [points]);

  useEffect(() => {
    ref.current?.layer.setOpacity(opacity);
  }, [opacity]);

  return null;
}
