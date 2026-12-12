// Mock chat data (simulated staff, English text). Shapes are what the backend WebSocket
// should send later, so the UI does not change:
//   channel: { id, name, kind: 'broadcast'|'zone'|'department'|'incident', zone?, role?, incident_id?, archived }
//   message: { id, channel, from, text, ts, readBy: [staffId] }   (from = staff id, 'COORD' or 'SYSTEM')

export const COORDINATOR = { id: 'COORD', name: 'Ops Coordinator 1' };

// Shift zone per staff member (staff roster lives in incidents/mockIncidents.js).
export const STAFF_ZONE = {
  'MED-1': 'north-gate',
  'MED-2': 'main-stage',
  'MED-3': 'food-court',
  'MED-4': 'main-stage',
  'SEC-1': 'north-gate',
  'SEC-2': 'north-gate',
  'SEC-3': 'main-stage',
  'SEC-4': 'main-stage',
  'CLN-1': 'food-court',
};

export const BASE_CHANNELS = [
  { id: 'broadcast', name: 'Broadcast', kind: 'broadcast', archived: false },
  { id: 'zone-main-stage', name: '#main-stage', kind: 'zone', zone: 'main-stage', archived: false },
  { id: 'zone-north-gate', name: '#north-gate', kind: 'zone', zone: 'north-gate', archived: false },
  { id: 'zone-food-court', name: '#food-court', kind: 'zone', zone: 'food-court', archived: false },
  { id: 'dept-medical', name: '#medical', kind: 'department', role: 'medical', archived: false },
  { id: 'dept-security', name: '#security', kind: 'department', role: 'security', archived: false },
  { id: 'dept-cleaning', name: '#cleaning', kind: 'department', role: 'cleaning', archived: false },
];

// Timestamps are relative to page load so the demo always looks "recent".
export function buildInitialMessages(now = Date.now()) {
  const ago = (min) => now - min * 60000;
  return [
    { id: 'm-001', channel: 'broadcast', from: 'COORD', ts: ago(25), readBy: ['SEC-1', 'SEC-3', 'CLN-1', 'MED-1', 'SEC-4'],
      text: 'Shift briefing done. Radios on channel 2, report every incident through the app.' },
    { id: 'm-002', channel: 'broadcast', from: 'COORD', ts: ago(6), readBy: ['SEC-1', 'SEC-3', 'CLN-1'],
      text: 'Headliner on Main Stage at 22:00. Expect peak density from 21:50, keep the side exits clear.' },
    { id: 'm-010', channel: 'zone-main-stage', from: 'SEC-3', ts: ago(9), readBy: [],
      text: 'Barrier B2 is getting pushed, front left. Could use one more person.' },
    { id: 'm-011', channel: 'zone-main-stage', from: 'COORD', ts: ago(8), readBy: [],
      text: 'Copy. Security 4 is moving to B2.' },
    { id: 'm-012', channel: 'zone-main-stage', from: 'SEC-3', ts: ago(3), readBy: [],
      text: 'Crowd building near the sound tower, still moving fine.' },
    { id: 'm-020', channel: 'zone-north-gate', from: 'SEC-1', ts: ago(12), readBy: [],
      text: 'Shuttle arrival wave, queue at lane 3 about 40 people.' },
    { id: 'm-021', channel: 'zone-food-court', from: 'CLN-1', ts: ago(15), readBy: [],
      text: 'Bins at the east side are full, will empty after the bar spill.' },
    { id: 'm-030', channel: 'dept-medical', from: 'MED-1', ts: ago(18), readBy: [],
      text: 'Water stock at Medical Point is low, requesting 2 crates.' },
    { id: 'm-031', channel: 'dept-medical', from: 'COORD', ts: ago(17), readBy: [],
      text: 'Logistics notified, ETA 10 min.' },
    { id: 'm-040', channel: 'dept-security', from: 'SEC-2', ts: ago(5), readBy: [],
      text: 'Moved from Central Bar to North Gate as requested.' },
    { id: 'm-050', channel: 'dept-cleaning', from: 'COORD', ts: ago(20), readBy: [],
      text: 'Priority tonight: walkways in front of Main Stage before 22:00.' },
  ];
}

// What each viewer has already seen (ms timestamp per channel), so the demo starts with some unread.
export function buildInitialLastRead(now = Date.now()) {
  const ago = (min) => now - min * 60000;
  return {
    COORD: { 'zone-main-stage': ago(8.5), 'zone-north-gate': ago(13), 'zone-food-court': now, 'dept-medical': now, 'dept-security': ago(6), 'dept-cleaning': now },
  };
}
