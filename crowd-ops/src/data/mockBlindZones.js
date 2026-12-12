// Simulated blind zones in the contract format (normally produced by Cazacu's Shapely/Turf step):
// { zone_oarbe: [{ id, poligon: [[lat, lon], ...], suprafata_m2, motiv }] }
import { VENUE_CENTER } from './venue.js';
import { offsetLatLng, polygonAreaM2 } from '../lib/geo.js';

const at = (e, n) => offsetLatLng(VENUE_CENTER, e, n).map((v) => +v.toFixed(6));

const ZONES = [
  {
    id: 'zo_01',
    poligon: [at(20, 15), at(65, 15), at(90, -10), at(70, -40), at(40, -40), at(20, -15)],
    motiv: 'Under the cam_09/cam_10 pole: dead angle directly below the cameras',
  },
  {
    id: 'zo_02',
    poligon: [at(-115, 45), at(-60, 45), at(-60, 30), at(-105, -5), at(-120, 10)],
    motiv: 'West of Central Bar: ride structures block the cam_01 and cam_02 view',
  },
  {
    id: 'zo_03',
    poligon: [at(-5, -195), at(70, -197), at(70, -210), at(-5, -212)],
    motiv: 'Along the south fence, below the cam_06 view angle',
  },
];

export function buildBlindZones() {
  return ZONES.map((z) => ({ ...z, suprafata_m2: Math.round(polygonAreaM2(z.poligon)) }));
}
