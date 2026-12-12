// Simulated CCTV cameras in the contract format:
// { camera_id, pozitie: {lat, lon}, camp_vizual: [[lat, lon], ...], suprafata_m2 }
// heading/fov/range are mock-only fields used to build camp_vizual.
import { VENUE_CENTER } from './venue.js';
import { offsetLatLng, fovPolygon, polygonAreaM2 } from '../lib/geo.js';

const RIGS = [
  // id, east, north, heading (deg), fov (deg), range (m)
  ['cam_01', -320, 200, 125, 85, 280],
  ['cam_02', 40, 240, 200, 80, 230],
  ['cam_03', 300, 200, 225, 90, 300],
  ['cam_04', 320, -10, 260, 80, 220],
  ['cam_05', 290, -220, 320, 90, 280],
  ['cam_06', -60, -240, 0, 90, 230],
  ['cam_07', -320, -200, 50, 90, 290],
  ['cam_08', -330, 10, 90, 80, 200],
  ['cam_09', 30, 15, 230, 90, 130],
  ['cam_10', 30, 15, 50, 90, 130],
];


export function buildCameras() {
  return RIGS.map(([id, e, n, heading, fov, range]) => {
    const pos = offsetLatLng(VENUE_CENTER, e, n);
    const camp = fovPolygon(pos, heading, fov, range).map(([la, lo]) => [+la.toFixed(6), +lo.toFixed(6)]);
    return {
      camera_id: id,
      pozitie: { lat: +pos[0].toFixed(6), lon: +pos[1].toFixed(6) },
      camp_vizual: camp,
      suprafata_m2: Math.round(polygonAreaM2(camp)),
    };
  });
}
