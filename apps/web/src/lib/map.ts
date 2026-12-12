import L from "leaflet";
import type { Poi, PoiCategory } from "../../../../packages/shared/types.ts";
import { MAP_IMAGE, normalize } from "../../../../packages/shared/geo.ts";

export { MAP_IMAGE };

/** Image pixels (origin top-left) -> Leaflet CRS.Simple latlng. */
export const toLatLng = (x: number, y: number): L.LatLngTuple => [-y, x];
export const fromLatLng = (ll: L.LatLng) => ({ x: Math.round(ll.lng), y: Math.round(-ll.lat) });

export const IMAGE_BOUNDS: L.LatLngBoundsExpression = [
  [-MAP_IMAGE.height, 0],
  [0, MAP_IMAGE.width],
];

export const CATEGORY_STYLE: Record<PoiCategory, { color: string; icon: string; label: string; labelEn: string }> = {
  venue: { color: "#7a1d8c", icon: "🎤", label: "Scene", labelEn: "Stages" },
  experience: { color: "#9b34c8", icon: "🎡", label: "Experiențe", labelEn: "Experiences" },
  sport: { color: "#2f6fdc", icon: "🏀", label: "Sport", labelEn: "Sport" },
  music_spot: { color: "#b02ad1", icon: "🎧", label: "Music spot", labelEn: "Music spot" },
  facility_toilet: { color: "#ec1c8c", icon: "🚻", label: "Toalete", labelEn: "Toilets" },
  facility_bar: { color: "#6b1b7c", icon: "🍹", label: "Baruri", labelEn: "Bars" },
  facility_medical: { color: "#e02424", icon: "➕", label: "Medical", labelEn: "Medical" },
  facility_water: { color: "#1e9be0", icon: "💧", label: "Apă", labelEn: "Water" },
  facility_atm: { color: "#4b5563", icon: "💳", label: "ATM / Top-up", labelEn: "ATM / Top-up" },
  facility_locker: { color: "#4b5563", icon: "🔒", label: "Lockere", labelEn: "Lockers" },
  facility_info: { color: "#4b5563", icon: "ℹ️", label: "Info", labelEn: "Info" },
  food: { color: "#7a1d8c", icon: "🍕", label: "Food Corner", labelEn: "Food" },
  cafe: { color: "#7a1d8c", icon: "☕", label: "Cafenele / baruri", labelEn: "Cafés / bars" },
  fashion: { color: "#ec1c8c", icon: "👗", label: "Fashion Street", labelEn: "Fashion" },
  partner: { color: "#ec1c8c", icon: "⭐", label: "Parteneri", labelEn: "Partners" },
  transport: { color: "#0f766e", icon: "🚌", label: "Transport", labelEn: "Transport" },
  parking: { color: "#0f766e", icon: "🅿️", label: "Parcare", labelEn: "Parking" },
  entrance: { color: "#ec1c8c", icon: "🚪", label: "Intrări", labelEn: "Entrances" },
};

/** Round pin with the legend number (or category icon). */
export function poiIcon(
  category: PoiCategory,
  label: string | null,
  opts: { size?: number; highlight?: boolean; dim?: boolean; ring?: string; pulse?: boolean } = {},
): L.DivIcon {
  const s = opts.size ?? 22;
  const st = CATEGORY_STYLE[category];
  const text = label ?? st.icon;
  const fontSize = label ? Math.max(9, s * 0.45) : s * 0.55;
  const ring = opts.highlight ? `box-shadow:0 0 0 3px #fff,0 0 0 6px ${opts.ring ?? "#ec1c8c"};` : "box-shadow:0 1px 3px rgba(0,0,0,.4);";
  return L.divIcon({
    className: "",
    iconSize: [s, s],
    iconAnchor: [s / 2, s / 2],
    html: `${opts.pulse ? `<div class="sel-pulse" style="position:absolute;left:${-s * 0.45}px;top:${-s * 0.45}px;width:${s * 1.9}px;height:${s * 1.9}px;border-radius:9999px;border:4px solid rgba(236,74,164,.85);box-sizing:border-box;pointer-events:none"></div>` : ""}<div style="position:relative;width:${s}px;height:${s}px;border-radius:9999px;background:${st.color};color:#fff;display:flex;align-items:center;justify-content:center;font-weight:600;font-size:${fontSize}px;line-height:1;font-family:inherit;border:2px solid #fff;${ring}opacity:${opts.dim ? 0.45 : 1}">${text}</div>`,
  });
}

export function userIcon(): L.DivIcon {
  return L.divIcon({
    className: "",
    iconSize: [22, 22],
    iconAnchor: [11, 11],
    html: `<div style="position:relative;width:22px;height:22px"><div class="pulse-ring" style="position:absolute;inset:0;border-radius:9999px;background:#3b82f6"></div><div style="position:absolute;inset:3px;border-radius:9999px;background:#3b82f6;border:3px solid #fff"></div></div>`,
  });
}

/**
 * Category filters shared by the 2D and 3D maps (the official map's "Categorii"). All off by default.
 * `label: null` = the pin shows the place's legend number.
 */
export const FILTERS: { id: string; icon: string; name: string; short: { ro: string; en: string }; color: string; label: string | null; categories: PoiCategory[] }[] = [
  { id: "venues", icon: "🎤", name: "Scene / arene", short: { ro: "Scene", en: "Stages" }, color: "#8b2fa8", label: null, categories: ["venue", "music_spot"] },
  { id: "medical", icon: "➕", name: "Medical", short: { ro: "Medical", en: "Medical" }, color: "#ef4444", label: "+", categories: ["facility_medical"] },
  { id: "food", icon: "🍴", name: "Mâncare", short: { ro: "Mâncare", en: "Food" }, color: "#c2410c", label: null, categories: ["food"] },
  { id: "cafe", icon: "☕", name: "Cafenele", short: { ro: "Cafenele", en: "Cafés" }, color: "#92400e", label: null, categories: ["cafe"] },
  { id: "shopping", icon: "🛍️", name: "Shopping", short: { ro: "Shopping", en: "Shopping" }, color: "#db2777", label: null, categories: ["fashion"] },
  { id: "bars", icon: "🍸", name: "Baruri", short: { ro: "Baruri", en: "Bars" }, color: "#6b1b7c", label: "🍸", categories: ["facility_bar"] },
  { id: "toilets", icon: "🚻", name: "Toalete", short: { ro: "Toalete", en: "Toilets" }, color: "#4cc3c9", label: "WC", categories: ["facility_toilet"] },
  { id: "water", icon: "💧", name: "Apă", short: { ro: "Apă", en: "Water" }, color: "#1e9be0", label: "💧", categories: ["facility_water"] },
  { id: "entrances", icon: "🚪", name: "Intrări", short: { ro: "Intrări", en: "Entrances" }, color: "#f0b429", label: "→", categories: ["entrance"] },
  { id: "transport", icon: "🚌", name: "Transport / parcare", short: { ro: "Transport", en: "Transport" }, color: "#10b981", label: "🚌", categories: ["transport", "parking"] },
  { id: "lockers", icon: "🔒", name: "Lockere", short: { ro: "Lockere", en: "Lockers" }, color: "#475569", label: "🔒", categories: ["facility_locker"] },
  { id: "atm", icon: "💳", name: "ATM / Top-up", short: { ro: "ATM", en: "ATM" }, color: "#475569", label: "💳", categories: ["facility_atm"] },
  { id: "info", icon: "ℹ️", name: "Info / MAI / VIP", short: { ro: "Info", en: "Info" }, color: "#475569", label: "i", categories: ["facility_info"] },
  { id: "experiences", icon: "🎡", name: "Experiențe / sport", short: { ro: "Experiențe", en: "Experiences" }, color: "#9b34c8", label: null, categories: ["experience", "sport"] },
  { id: "partners", icon: "⭐", name: "Parteneri", short: { ro: "Parteneri", en: "Partners" }, color: "#ec1c8c", label: null, categories: ["partner"] },
];
export const filterFor = (c: PoiCategory) => FILTERS.find((f) => f.categories.includes(c));

/** Search over name, legend number, tags and description (diacritics-insensitive). Best matches first. */
export function searchPois<T extends Poi>(pois: T[], query: string, limit = 8): T[] {
  const q = normalize(query);
  if (!q) return [];
  const scored: [number, T][] = [];
  for (const p of pois) {
    if (p.x == null || p.y == null) continue;
    const name = normalize(p.name);
    let s = name === q ? 100 : name.startsWith(q) ? 80 : name.split(" ").some((w) => w.startsWith(q)) ? 60 : name.includes(q) ? 40 : 0;
    if (!s && p.legend_number && normalize(p.legend_number) === q) s = 70;
    if (!s && p.tags.some((tg) => normalize(tg).includes(q))) s = 30;
    if (!s && p.description && normalize(p.description).includes(q)) s = 10;
    if (s) scored.push([s, p]);
  }
  return scored.sort((a, b) => b[0] - a[0]).slice(0, limit).map(([, p]) => p);
}

/**
 * GPS -> map pixel ("Locația mea"). The official map is an illustration, so it needs reference points measured
 * on site: three spots with their GPS position (lat, lng) and their pixel on nibiru-map-2026.webp, e.g. the Arena,
 * the Central Stage and the rail crossing. Until they are filled in, "My location" falls back to tapping the map.
 */
export const GEOREF = null as { lat: number; lng: number; x: number; y: number }[] | null;

export function gpsToPixel(lat: number, lng: number): { x: number; y: number } | null {
  const g = GEOREF;
  if (!g || g.length < 3) return null;
  // Affine fit through the first three reference points: [x, y] = A · [lng, lat, 1]
  const [a, b, c] = g;
  const det = (a.lng - c.lng) * (b.lat - c.lat) - (b.lng - c.lng) * (a.lat - c.lat);
  if (!det) return null;
  const solve = (va: number, vb: number, vc: number) => {
    const p = ((va - vc) * (b.lat - c.lat) - (vb - vc) * (a.lat - c.lat)) / det;
    const q = ((a.lng - c.lng) * (vb - vc) - (b.lng - c.lng) * (va - vc)) / det;
    return p * (lng - c.lng) + q * (lat - c.lat) + vc;
  };
  const x = solve(a.x, b.x, c.x);
  const y = solve(a.y, b.y, c.y);
  return x >= 0 && y >= 0 && x <= MAP_IMAGE.width && y <= MAP_IMAGE.height ? { x: Math.round(x), y: Math.round(y) } : null;
}
