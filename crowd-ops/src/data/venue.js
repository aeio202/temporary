// Simulated venue layout around the Nibiru beach area. Not a real site plan:
// positions are invented for the demo and are easy to replace with the team's map.
import { offsetLatLng } from '../lib/geo.js';

// Center taken from the data contract example (incredere_scazuta point).
export const VENUE_CENTER = [43.931, 28.619];

const at = (east, north) => offsetLatLng(VENUE_CENTER, east, north);

// Festival perimeter (sea on the east side). Used for camera coverage %.
export const PERIMETER = [
  at(-300, 190), at(120, 210), at(270, 170), at(300, 0),
  at(270, -190), at(-120, -210), at(-300, -170),
];

// Landmarks ("repere"). Hotspots in the contract only carry `reper`,
// so the UI looks up coordinates here (unless the hotspot sends lat/lon).
export const LANDMARKS = {
  'Main Stage': at(200, 60),
  'Beach Stage': at(170, -130),
  'North Gate': at(-270, 160),
  'Food Court': at(-90, -70),
  'Central Bar': at(40, 10),
  'Medical Point': at(-160, 90),
  'Chill Zone': at(-210, -130),
};

// The backend may still send Romanian `reper` values. Map them to the English names
// so lookup and display keep working without changing the contract.
const LANDMARK_ALIASES = {
  'Intrare Nord': 'North Gate',
  'Bar Central': 'Central Bar',
  'Punct Medical': 'Medical Point',
  'Zona Chill': 'Chill Zone',
};

export const landmarkName = (name) => LANDMARK_ALIASES[name] || name;
export const landmarkPosition = (name) => LANDMARKS[landmarkName(name)] || null;
