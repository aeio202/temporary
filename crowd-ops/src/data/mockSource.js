// Mock data source. Emits messages in the exact WebSocket contract format,
// so swapping to the real backend only means changing VITE_DATA_SOURCE.
// All numbers are simulated. No real people, phones or GPS traces.
import { LANDMARKS, PERIMETER, VENUE_CENTER } from './venue.js';
import { buildCameras } from './mockCameras.js';
import { buildBlindZones } from './mockBlindZones.js';
import { offsetLatLng, pointInPolygon } from '../lib/geo.js';

const START = new Date(2026, 7, 15, 21, 40); // matches the contract example: 2026-08-15T21:40
const HEADLINER_MIN = 20; // headliner at 22:00 = 20 min after start
const LAYERS = [['acum', 0], ['peste_10', 10], ['peste_20', 20], ['peste_30', 30]];

const sigmoid = (x) => 1 / (1 + Math.exp(-x));
const pad = (n) => String(n).padStart(2, '0');

function formatTs(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// Crowd peak per landmark as a function of simulated minute m (0..1 scale).
const CROWD = {
  'Main Stage': { sigma: 45, peak: (m) => 0.45 + 0.5 * sigmoid((m - (HEADLINER_MIN - 8)) / 4) },
  'Beach Stage': { sigma: 40, peak: (m) => 0.55 - 0.25 * sigmoid((m - 10) / 5) },
  'North Gate': { sigma: 25, peak: (m) => 0.5 + 0.2 * Math.sin(m / 4) },
  'Food Court': { sigma: 35, peak: (m) => 0.4 + 0.08 * Math.sin(m / 6) },
  'Central Bar': { sigma: 25, peak: () => 0.35 },
  'Chill Zone': { sigma: 40, peak: () => 0.2 },
};

const ALERT_RULES = [
  {
    reper: 'Main Stage',
    threshold: 0.8,
    alerta: 'risc_aglomerare',
    motiv: 'Headliner at 22:00, density rising fast',
  },
  {
    reper: 'North Gate',
    threshold: 0.66,
    alerta: 'coada_intrare',
    motiv: 'Arrival wave: check-ins up over the last 10 min',
  },
];

// Deterministic pseudo-noise so the heatmap "breathes" without flickering.
const noise = (seed) => {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};

function heatPoints(m, tickNo) {
  const pts = [];
  for (const [name, { sigma, peak }] of Object.entries(CROWD)) {
    const p = peak(m);
    const step = 14;
    const reach = sigma * 2.5;
    for (let dx = -reach; dx <= reach; dx += step) {
      for (let dy = -reach; dy <= reach; dy += step) {
        const w = p * Math.exp(-(dx * dx + dy * dy) / (2 * sigma * sigma));
        if (w < 0.04) continue;
        const jitter = 0.94 + 0.12 * noise(dx * 7 + dy * 13 + tickNo + name.length);
        const [lat, lon] = offsetLatLng(LANDMARKS[name], dx, dy);
        pts.push([+lat.toFixed(6), +lon.toFixed(6), +(w * jitter).toFixed(3)]);
      }
    }
  }
  // light background crowd everywhere inside the perimeter
  for (let e = -290; e <= 290; e += 35) {
    for (let n = -200; n <= 200; n += 35) {
      const ll = offsetLatLng(VENUE_CENTER, e, n);
      if (!pointInPolygon(ll, PERIMETER)) continue;
      pts.push([+ll[0].toFixed(6), +ll[1].toFixed(6), +(0.06 + 0.06 * noise(e * 3 + n)).toFixed(3)]);
    }
  }
  return pts;
}

function hotspots(m) {
  const out = [];
  for (const rule of ALERT_RULES) {
    const first = LAYERS.find(([, dt]) => CROWD[rule.reper].peak(m + dt) >= rule.threshold);
    if (first) out.push({ reper: rule.reper, cand: first[0], alerta: rule.alerta, motiv: rule.motiv });
  }
  return out;
}

// Low-confidence points inside the field of view of each offline camera.
function lowConfidence(offlineCams) {
  const out = [{ lat: +LANDMARKS['Chill Zone'][0].toFixed(4), lon: +LANDMARKS['Chill Zone'][1].toFixed(4), incredere: 0.6 }];
  for (const cam of offlineCams) {
    const fov = cam.camp_vizual;
    const mid = fov[Math.floor(fov.length / 2)];
    const apex = fov[0];
    for (const t of [0.35, 0.6, 0.85]) {
      out.push({
        lat: +(apex[0] + (mid[0] - apex[0]) * t).toFixed(5),
        lon: +(apex[1] + (mid[1] - apex[1]) * t).toFixed(5),
        incredere: +(0.5 - 0.1 * t).toFixed(2),
      });
    }
  }
  return out;
}

export function createMockSource({ tickMs = 5000 } = {}) {
  const cameras = buildCameras();
  const blind = buildBlindZones();
  const offline = new Set();
  const listeners = new Set();
  const startedAt = Date.now();
  let extraMinutes = 0;
  let tickNo = 0;
  let timer = null;

  const simMinute = () => (Date.now() - startedAt) / 60000 + extraMinutes;

  function buildTick() {
    const m = simMinute();
    const mainBoost = CROWD['Main Stage'].peak(m);
    const straturi = {};
    for (const [key, dt] of LAYERS) straturi[key] = heatPoints(m + dt, tickNo);
    const offCams = cameras.filter((c) => offline.has(c.camera_id));
    return {
      ts: formatTs(new Date(START.getTime() + Math.floor(m) * 60000)),
      total_estimat: Math.round(17400 + 6000 * (mainBoost - 0.45) + 120 * noise(tickNo)),
      checkin_total_zi: 21450 + Math.floor(m) * 35,
      straturi,
      incredere_scazuta: lowConfidence(offCams),
      hotspots: hotspots(m),
      camere_offline: [...offline],
    };
  }

  const emit = (msg) => listeners.forEach((fn) => fn(msg));
  const emitTick = () => {
    tickNo++;
    emit(buildTick());
  };

  return {
    kind: 'mock',
    subscribe(onMessage, onStatus = () => {}) {
      listeners.add(onMessage);
      onStatus('mock');
      // Static data first (cameras + blind zones), then the minute message.
      onMessage({ camere: cameras });
      onMessage({ zone_oarbe: blind });
      onMessage(buildTick());
      if (!timer) timer = setInterval(emitTick, tickMs);
      return () => {
        listeners.delete(onMessage);
        if (!listeners.size) {
          clearInterval(timer);
          timer = null;
        }
      };
    },
    // Demo controls (only exist on the mock source)
    controls: {
      cameraIds: cameras.map((c) => c.camera_id),
      isOffline: (id) => offline.has(id),
      setCameraOffline(id, isOff) {
        isOff ? offline.add(id) : offline.delete(id);
        emitTick();
      },
      jumpMinutes(n) {
        extraMinutes += n;
        emitTick();
      },
      // v2 instant danger event from the camera worker: sent immediately, not on the minute tick.
      triggerPressure(reper = 'Main Stage') {
        const [lat, lon] = LANDMARKS[reper] || LANDMARKS['Main Stage'];
        const m = simMinute();
        emit({
          miscare: {
            reper,
            lat: +lat.toFixed(6),
            lon: +lon.toFixed(6),
            densitate: 4.4,
            viteza_medie_ms: 0.18,
            presiune_max: 0.92,
            contraflux: true,
            ts: formatTs(new Date(START.getTime() + Math.floor(m) * 60000)),
          },
        });
      },
      reset() {
        offline.clear();
        extraMinutes = -(Date.now() - startedAt) / 60000;
        emitTick();
      },
    },
  };
}
