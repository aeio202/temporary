// Layer keys (`acum`, `peste_10`, ...) are data contract keys: never translate them.
// Only `label` is visible UI text.
export const LAYERS = [
  { key: 'acum', label: 'Now', minutes: 0 },
  { key: 'peste_10', label: '+10 min', minutes: 10 },
  { key: 'peste_20', label: '+20 min', minutes: 20 },
  { key: 'peste_30', label: '+30 min', minutes: 30 },
];

// Display confidence per forecast horizon. UI default, overridden by the optional
// `incredere_straturi` field if the model sends it (see README, contract notes).
export const DEFAULT_LAYER_CONFIDENCE = { acum: 1, peste_10: 0.85, peste_20: 0.7, peste_30: 0.55 };

// `alerta` values come from the backend (contract values); these are their English labels.
const ALERT_LABELS = {
  risc_aglomerare: 'Crowding risk',
  coada_intrare: 'Entrance queue',
};
export const alertLabel = (a) => ALERT_LABELS[a] || String(a || '').replace(/_/g, ' ');

export const layerByKey = (k) => LAYERS.find((l) => l.key === k) || LAYERS[0];

// Stable id for a hotspot (used to link the sidebar card with its map marker).
export const hotspotKey = (h) => `${h.reper}-${h.alerta}`;

// "2026-08-15T21:40" (+ minutes) -> "22:00"
export function clockAt(ts, plusMinutes = 0) {
  if (!ts) return '--:--';
  const [, time = '00:00'] = ts.split('T');
  const [h, m] = time.split(':').map(Number);
  const total = (h * 60 + m + plusMinutes) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

export const fmtInt = (n) => (n == null ? '–' : Math.round(n).toLocaleString('en-US'));
