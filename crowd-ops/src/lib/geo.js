// Small geo helpers. No dependencies, good enough for a ~1 km festival site.
// Coordinates follow the data contract: [lat, lon].

const M_PER_DEG_LAT = 111320;

export function metersPerDegLon(lat) {
  return M_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180);
}

// Offset (east, north) in meters from an origin [lat, lon] -> [lat, lon]
export function offsetLatLng([lat, lon], east, north) {
  return [lat + north / M_PER_DEG_LAT, lon + east / metersPerDegLon(lat)];
}

// Camera field of view as a polygon: apex at the camera, arc at `range` meters.
// headingDeg: 0 = north, 90 = east (clockwise).
export function fovPolygon(position, headingDeg, fovDeg, range, steps = 10) {
  const pts = [position];
  for (let i = 0; i <= steps; i++) {
    const a = ((headingDeg - fovDeg / 2 + (fovDeg * i) / steps) * Math.PI) / 180;
    pts.push(offsetLatLng(position, Math.sin(a) * range, Math.cos(a) * range));
  }
  return pts;
}

// Ray casting point-in-polygon, polygon = [[lat, lon], ...]
export function pointInPolygon([lat, lon], polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [yi, xi] = polygon[i];
    const [yj, xj] = polygon[j];
    const hit = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (hit) inside = !inside;
  }
  return inside;
}

// Polygon area in m² (shoelace on a local flat projection)
export function polygonAreaM2(polygon) {
  if (!polygon || polygon.length < 3) return 0;
  const lat0 = polygon[0][0];
  const kx = metersPerDegLon(lat0);
  let sum = 0;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i][1] * kx, yi = polygon[i][0] * M_PER_DEG_LAT;
    const xj = polygon[j][1] * kx, yj = polygon[j][0] * M_PER_DEG_LAT;
    sum += xj * yi - xi * yj;
  }
  return Math.abs(sum / 2);
}

// Share of the perimeter covered by at least one of the given FOV polygons (0..1).
// Grid sampling every `stepM` meters: simple and fast enough to run on every update.
export function coverageRatio(perimeter, fovPolygons, stepM = 8) {
  const lats = perimeter.map((p) => p[0]);
  const lons = perimeter.map((p) => p[1]);
  const minLat = Math.min(...lats), maxLat = Math.max(...lats);
  const minLon = Math.min(...lons), maxLon = Math.max(...lons);
  const dLat = stepM / M_PER_DEG_LAT;
  const dLon = stepM / metersPerDegLon(minLat);
  let total = 0, covered = 0;
  for (let lat = minLat + dLat / 2; lat < maxLat; lat += dLat) {
    for (let lon = minLon + dLon / 2; lon < maxLon; lon += dLon) {
      const p = [lat, lon];
      if (!pointInPolygon(p, perimeter)) continue;
      total++;
      if (fovPolygons.some((poly) => pointInPolygon(p, poly))) covered++;
    }
  }
  return total ? covered / total : 0;
}
