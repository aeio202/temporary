import L from "leaflet";
import type { PoiCategory } from "../../../../packages/shared/types.ts";
import { MAP_IMAGE } from "../../../../packages/shared/geo.ts";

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
  opts: { size?: number; highlight?: boolean; dim?: boolean; ring?: string } = {},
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
    html: `<div style="width:${s}px;height:${s}px;border-radius:9999px;background:${st.color};color:#fff;display:flex;align-items:center;justify-content:center;font-weight:600;font-size:${fontSize}px;line-height:1;font-family:inherit;border:2px solid #fff;${ring}opacity:${opts.dim ? 0.45 : 1}">${text}</div>`,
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
