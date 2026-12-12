// Coordinate conversions: official metres <-> map metres <-> image pixels <-> GPS. See types.ts for the frames.
import type { CamerasConfig, OfficialMap, Pt } from "./types.ts";
import { DEG } from "./geometry.ts";

export interface Georef {
  /** Pixels per metre on the map image. */
  s: number;
  ox: number;
  oy: number;
  /** Official metres (east, north) -> map metres. */
  officialToMap(e: number, n: number): Pt;
  mapToPx(x: number, y: number): [number, number];
  pxToMap(px: number, py: number): Pt;
  /** [lat, lon] */
  mapToGps(x: number, y: number): [number, number];
  gpsToMap(lat: number, lon: number): Pt;
  /** Yaw in map frame (clockwise from map-up) -> compass yaw of the georeference (clockwise from north). */
  yawToCompass(yawMap: number): number;
  yawFromCompass(yaw: number): number;
  /** 3x3 affine: map metres -> [lon, lat, 1] (used to chain homographies). */
  metresToLonLat: number[][];
}

export function makeGeoref(cfg: CamerasConfig, _official?: OfficialMap): Georef {
  const h = cfg.harta;
  const s = h.px_pe_m;
  const [ox, oy] = h.origine_px;
  const th = h.rotatie_fata_de_nord_deg * DEG;
  const c = Math.cos(th), sn = Math.sin(th);
  // image px = [tx + s (c e - sn n), ty - s (sn e + c n)]  =>  map metres = rotation(th) of official + offset
  const X0 = (h.tx - ox) / s, Y0 = (oy - h.ty) / s;

  const g = cfg.georef;
  const rho = g.rotatie_nord_deg * DEG; // bearing of map-up
  const cr = Math.cos(rho), sr = Math.sin(rho);
  const kLat = 111320, kLon = 111320 * Math.cos(g.origine.lat * DEG);
  const { lat: lat0, lon: lon0 } = g.origine;

  return {
    s, ox, oy,
    officialToMap: (e, n) => [c * e - sn * n + X0, sn * e + c * n + Y0],
    mapToPx: (x, y) => [ox + x * s, oy - y * s],
    pxToMap: (px, py) => [(px - ox) / s, (oy - py) / s],
    mapToGps: (x, y) => [lat0 + (-x * sr + y * cr) / kLat, lon0 + (x * cr + y * sr) / kLon],
    gpsToMap: (lat, lon) => {
      const east = (lon - lon0) * kLon, north = (lat - lat0) * kLat;
      return [east * cr - north * sr, east * sr + north * cr];
    },
    yawToCompass: (y) => (((y + g.rotatie_nord_deg) % 360) + 360) % 360,
    yawFromCompass: (y) => (((y - g.rotatie_nord_deg) % 360) + 360) % 360,
    metresToLonLat: [
      [cr / kLon, sr / kLon, lon0],
      [-sr / kLat, cr / kLat, lat0],
      [0, 0, 1],
    ],
  };
}

export const round = (n: number, d: number) => { const k = 10 ** d; return Math.round(n * k) / k; };
