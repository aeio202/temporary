// Simulated staff and preloaded incidents. All people are fictional role codes,
// positions are simulated (no real staff, phones or GPS).
import { offsetLatLng } from '../lib/geo.js';
import { VENUE_CENTER } from '../data/venue.js';

const at = (east, north) => offsetLatLng(VENUE_CENTER, east, north).map((v) => +v.toFixed(6));

// Staff is NOT part of the incident contract: it is the dispatcher's own roster.
// busy_with = incident_id or null; availability = 'available' | 'busy' | 'break'.
export const INITIAL_STAFF = [
  { id: 'MED-1', name: 'Medic 1', role: 'medical', pos: at(-262, 62), busy_with: null, availability: 'available' },
  { id: 'MED-2', name: 'Medic 2', role: 'medical', pos: at(150, 20), busy_with: null, availability: 'available' },
  { id: 'MED-3', name: 'Medic 3', role: 'medical', pos: at(-60, -90), busy_with: null, availability: 'available' },
  { id: 'MED-4', name: 'Medic 4', role: 'medical', pos: at(215, 110), busy_with: 'INC-1040', availability: 'busy' },
  { id: 'SEC-1', name: 'Security 1', role: 'security', pos: at(-250, 165), busy_with: null, availability: 'available' },
  { id: 'SEC-2', name: 'Security 2', role: 'security', pos: at(-200, 120), busy_with: 'INC-1042', availability: 'busy' },
  { id: 'SEC-3', name: 'Security 3', role: 'security', pos: at(185, 135), busy_with: null, availability: 'available' },
  { id: 'SEC-4', name: 'Security 4', role: 'security', pos: at(120, -150), busy_with: 'INC-1040', availability: 'busy' },
  { id: 'CLN-1', name: 'Cleaning 1', role: 'cleaning', pos: at(-30, 15), busy_with: 'INC-1041', availability: 'busy' },
];

// Exact team contract keys:
// incident_id, tip, prioritate, lat, lon, reper, status, atribuit_la, coordonator,
// tag, mutari_concurenta, in_coada, creat_la
// + optional istoric_delegare: [{ staff, rezultat: 'respins_concurenta'|'ocupat'|'atribuit'|'in_coada', motiv, ts }]
export const INITIAL_INCIDENTS = [
  {
    incident_id: 'INC-1040',
    tip: 'medical',
    prioritate: 'normal',
    ...latLon(at(220, 108)),
    reper: 'Main Stage',
    status: 'on_site',
    atribuit_la: ['MED-4', 'SEC-4'],
    coordonator: 'Ops Coordinator 1',
    tag: null,
    mutari_concurenta: 0,
    in_coada: false,
    creat_la: '2026-08-15T21:28',
    istoric_delegare: [
      { staff: 'Medic 4', rezultat: 'atribuit', motiv: 'Nearest free medic · 15 m away', ts: '21:28:03' },
      { staff: 'Security 3', rezultat: 'respins_concurenta', motiv: 'Claimed by a concurrent dispatch at the same moment', ts: '21:28:04' },
      { staff: 'Security 4', rezultat: 'atribuit', motiv: 'Next nearest free security staff · 250 m away', ts: '21:28:05' },
    ],
  },
  {
    incident_id: 'INC-1041',
    tip: 'cleaning',
    prioritate: 'normal',
    ...latLon(at(-28, 20)),
    reper: 'Central Bar',
    status: 'in_progress',
    atribuit_la: ['CLN-1'],
    coordonator: 'Ops Coordinator 1',
    tag: null,
    mutari_concurenta: 0,
    in_coada: false,
    creat_la: '2026-08-15T21:31',
    istoric_delegare: [
      { staff: 'Cleaning 1', rezultat: 'atribuit', motiv: 'Nearest free cleaning staff · 20 m away', ts: '21:31:02' },
    ],
  },
  {
    incident_id: 'INC-1042',
    tip: 'security',
    prioritate: 'high',
    ...latLon(at(-255, 172)),
    reper: 'North Gate',
    status: 'en_route',
    atribuit_la: ['SEC-2'],
    coordonator: 'Ops Coordinator 1',
    tag: 'redistribuit_concurenta',
    mutari_concurenta: 1,
    in_coada: false,
    creat_la: '2026-08-15T21:35',
    istoric_delegare: [
      { staff: 'Security 1', rezultat: 'respins_concurenta', motiv: 'Assigned to a concurrent gate check at the same moment · 12 m away', ts: '21:35:02' },
      { staff: 'Security 2', rezultat: 'atribuit', motiv: 'Reassigned: next nearest free security staff · 65 m away', ts: '21:35:04' },
    ],
  },
  {
    incident_id: 'INC-1043',
    tip: 'cleaning',
    prioritate: 'normal',
    ...latLon(at(60, 62)),
    reper: 'Food Court',
    status: 'queued',
    atribuit_la: [],
    coordonator: 'Ops Coordinator 2',
    tag: null,
    mutari_concurenta: 0,
    in_coada: true,
    creat_la: '2026-08-15T21:38',
    istoric_delegare: [
      { staff: 'Cleaning 1', rezultat: 'ocupat', motiv: 'Busy with INC-1041 · 150 m away', ts: '21:38:01' },
      { staff: '—', rezultat: 'in_coada', motiv: 'No free cleaning staff nearby, added to queue', ts: '21:38:02' },
    ],
  },
];

function latLon([lat, lon]) {
  return { lat, lon };
}
