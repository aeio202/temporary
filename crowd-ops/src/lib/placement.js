import { LANDMARKS, PERIMETER } from '../data/venue.js';
import { polygonAreaM2, metersPerDegLon } from './geo.js';

// Concrete camera placement suggestion for a blind zone, computed from geometry only,
// so it also works for zones coming from the backend. A zone may override it with `sugestie`.

export const PERIMETER_AREA_M2 = polygonAreaM2(PERIMETER);

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

function centroid(poly) {
  const n = poly.length;
  return [poly.reduce((s, p) => s + p[0], 0) / n, poly.reduce((s, p) => s + p[1], 0) / n];
}

function offsetM(from, to) {
  return [(to[1] - from[1]) * metersPerDegLon(from[0]), (to[0] - from[0]) * 111320]; // [east, north]
}

export function suggestPlacement(zone) {
  const area = zone.suprafata_m2 || polygonAreaM2(zone.poligon || []);
  const recovers = Math.max(10, Math.round((area * 0.9) / 10) * 10);
  const pct = (recovers / PERIMETER_AREA_M2) * 100;
  if (zone.sugestie) return { text: zone.sugestie, recovers, pct };

  const c = centroid(zone.poligon || [[0, 0]]);
  let best = null;
  for (const [name, pos] of Object.entries(LANDMARKS)) {
    const [e, n] = offsetM(pos, c);
    const d = Math.hypot(e, n);
    if (!best || d < best.d) best = { name, e, n, d };
  }
  const angle = (Math.atan2(best.e, best.n) * 180) / Math.PI; // 0 = north, clockwise
  const dir = COMPASS[Math.round(((angle + 360) % 360) / 45) % 8];
  const where = best.d < 25 ? `next to ${best.name}` : `${Math.round(best.d / 10) * 10} m ${dir} of ${best.name}`;
  return {
    text: `+1 camera on a pole ${where}, aimed into the zone`,
    recovers,
    pct,
  };
}
