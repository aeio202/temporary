import { coverageRatio, pointInPolygon, metersPerDegLon } from './geo.js';

// Everything the camera layer needs, computed from the contract data only.
export function analyzeCameras(perimeter, cameras, offlineIds, cellM = 10) {
  const offline = new Set(offlineIds);
  const online = cameras.filter((c) => !offline.has(c.camera_id));
  const down = cameras.filter((c) => offline.has(c.camera_id));
  const onlineFovs = online.map((c) => c.camp_vizual);

  const coverage = cameras.length ? coverageRatio(perimeter, onlineFovs) : 0;

  // Cells that only the offline cameras were seeing -> new blind area.
  const newBlindCells = [];
  // Online neighbours whose view overlaps an offline camera -> "preia".
  const takeover = {};
  for (const cam of down) {
    const poly = cam.camp_vizual;
    const lats = poly.map((p) => p[0]);
    const lons = poly.map((p) => p[1]);
    const dLat = cellM / 111320;
    const dLon = cellM / metersPerDegLon(lats[0]);
    const helpers = new Map();
    for (let lat = Math.min(...lats); lat < Math.max(...lats); lat += dLat) {
      for (let lon = Math.min(...lons); lon < Math.max(...lons); lon += dLon) {
        const c = [lat + dLat / 2, lon + dLon / 2];
        if (!pointInPolygon(c, poly) || !pointInPolygon(c, perimeter)) continue;
        const seenBy = online.filter((o) => pointInPolygon(c, o.camp_vizual));
        if (!seenBy.length) newBlindCells.push([[lat, lon], [lat + dLat, lon + dLon]]);
        else seenBy.forEach((o) => helpers.set(o.camera_id, (helpers.get(o.camera_id) || 0) + 1));
      }
    }
    // keep the two neighbours that see most of the lost area
    takeover[cam.camera_id] = [...helpers.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2)
      .map(([id]) => id);
  }

  return { coverage, onlineCount: online.length, newBlindCells, takeover };
}
