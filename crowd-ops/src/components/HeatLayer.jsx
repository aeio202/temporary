import { useEffect, useRef } from 'react';
import { useMap } from 'react-leaflet';
import L from '../lib/leafletGlobal.js';
import 'leaflet.heat';

// v2 density scale (team spec). people/m² and the equivalent spacing d between people.
// Heat intensity 1.0 ≈ 5 people/m²; gradient stops sit at each threshold on that scale.
export const DENSITY_SCALE = [
  { color: '#a3e635', name: 'Lime', density: '< 0.25 /m²', spacing: 'd > 2 m', stop: 0.05 },
  { color: '#22c55e', name: 'Green', density: '0.25–0.7 /m²', spacing: 'd 1.2–2 m', stop: 0.14 },
  { color: '#facc15', name: 'Yellow', density: '0.7–1.6 /m²', spacing: 'd 0.8–1.2 m', stop: 0.32 },
  { color: '#f97316', name: 'Orange', density: '1.6–4 /m²', spacing: 'd 0.5–0.8 m', stop: 0.6 },
  { color: '#dc2626', name: 'Red', density: '> 4 /m²', spacing: 'd < 0.5 m · crush risk', stop: 0.85 },
];

export const HEAT_GRADIENT = Object.fromEntries(DENSITY_SCALE.map((s) => [s.stop, s.color]));

export default function HeatLayer({ points, opacity = 1 }) {
  const map = useMap();
  const layerRef = useRef(null);

  useEffect(() => {
    const layer = L.heatLayer([], { radius: 30, blur: 24, max: 0.75, minOpacity: 0.08, gradient: HEAT_GRADIENT });
    // leaflet.heat redraws on the next animation frame; skip it if the layer was removed meanwhile
    // (happens with React StrictMode's double mount under `npm run dev`).
    const redraw = layer._redraw;
    layer._redraw = function guardedRedraw() {
      if (this._map) redraw.call(this);
    };
    layer.addTo(map);
    layerRef.current = layer;
    return () => {
      map.removeLayer(layer);
      layerRef.current = null;
    };
  }, [map]);

  useEffect(() => {
    layerRef.current?.setLatLngs(points || []);
  }, [points]);

  useEffect(() => {
    const canvas = layerRef.current?._canvas;
    if (canvas) {
      canvas.style.transition = 'opacity 300ms';
      canvas.style.opacity = String(opacity);
    }
  }, [opacity, points]);

  return null;
}
