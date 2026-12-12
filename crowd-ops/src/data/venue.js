// Venue layout drawn on top of the official NIBIRU 2026 festival map (public/map/*.webp).
// Coordinates are simulated: the map image is stretched over a local grid around VENUE_CENTER,
// and the landmarks below sit on the matching places of the official map.
import { offsetLatLng } from '../lib/geo.js';

// Center taken from the data contract example (incredere_scazuta point).
export const VENUE_CENTER = [43.931, 28.619];

const at = (east, north) => offsetLatLng(VENUE_CENTER, east, north);

// Festival perimeter (sea on the east side). Used for camera coverage %.
export const PERIMETER = [
  at(-300, 190), at(120, 210), at(270, 170), at(300, 0),
  at(270, -190), at(-120, -210), at(-300, -170),
];

// Official map image placement (meters east/north of VENUE_CENTER for its south-west and north-east corners).
export const MAP_IMAGE = {
  bounds: [at(-324.8, -242.9), at(371.2, 244.0)],
  night: '/map/nibiru-night.webp', // recolored for the dark coordinator dashboard
  day: '/map/nibiru-day.webp', // original colors for the phone, readable outdoors
  attribution: 'Map &copy; NIBIRU 2026 official festival map',
};

// Landmarks. Hotspots in the contract only carry `reper`,
// so the UI looks up coordinates here (unless the hotspot sends lat/lon).
// Positions match the official map: Main Stage = Nibiru Central Stage (B),
// Beach Stage = Nibiru Arena (A), North Gate = north-west fast access gate.
export const LANDMARKS = {
  'Main Stage': at(200, 120),
  'Beach Stage': at(25, -95),
  'North Gate': at(-262, 180),
  'Food Court': at(55, 75),
  'Central Bar': at(-34, 27),
  'Medical Point': at(-272, 57),
  'Chill Zone': at(-185, -80),
};

// The backend may still send Romanian landmark names in `reper`.
// They are mapped to the English display names above, so both work.
const LANDMARK_ALIASES = {
  'Intrare Nord': 'North Gate',
  'Punct Medical': 'Medical Point',
  'Bar Central': 'Central Bar',
  'Zona Chill': 'Chill Zone',
};

export const landmarkName = (reper) => LANDMARK_ALIASES[reper] || reper;
export const landmarkPosition = (reper) => LANDMARKS[landmarkName(reper)] || null;
