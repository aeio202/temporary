import { useEffect, useState } from 'react';
import { landmarkPosition } from '../data/venue.js';

// v2 instant danger thresholds (camera worker, real time, independent of the 1-minute map cycle)
const PRESSURE_DANGER = 0.8;
const DENSITY_DANGER = 4; // people/m²

let alertSeq = 0;

// v2 `miscare` payload (optional): one object or an array, per zone/landmark:
// { reper, lat?, lon?, densitate?, viteza_medie_ms?, presiune_max?, contraflux?, ts? }
function toDangerAlerts(miscare) {
  const list = Array.isArray(miscare) ? miscare : [miscare];
  return list
    .filter((m) => m && typeof m === 'object')
    .filter((m) => (m.presiune_max ?? 0) >= PRESSURE_DANGER || m.contraflux === true || (m.densitate ?? 0) > DENSITY_DANGER)
    .map((m) => {
      const pos = m.lat != null && m.lon != null ? [m.lat, m.lon] : landmarkPosition(m.reper);
      return { ...m, id: `dz-${Date.now()}-${alertSeq++}`, pos, received_at: Date.now() };
    });
}

// Routes each incoming message by its keys, so one socket can carry the minute message,
// camera updates, blind zones and instant movement (`miscare`) events.
function applyMessage(state, msg) {
  if (!msg || typeof msg !== 'object') return state;
  const next = { ...state };
  if (Array.isArray(msg.camere)) next.cameras = msg.camere;
  if (Array.isArray(msg.zone_oarbe)) next.blindZones = msg.zone_oarbe;
  if (msg.straturi) {
    next.tick = msg;
    next.receivedAt = Date.now();
  }
  if (msg.miscare) {
    const fresh = toDangerAlerts(msg.miscare);
    if (fresh.length) next.dangerAlerts = [...fresh, ...state.dangerAlerts].slice(0, 20);
  }
  return next;
}

export function useLiveData(source) {
  const [state, setState] = useState({ tick: null, cameras: [], blindZones: [], dangerAlerts: [], status: 'connecting', receivedAt: null });

  useEffect(
    () =>
      source.subscribe(
        (msg) => setState((s) => applyMessage(s, msg)),
        (status) => setState((s) => ({ ...s, status })),
      ),
    [source],
  );

  return state;
}
