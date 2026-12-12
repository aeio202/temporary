import { useEffect, useRef, type ReactNode } from "react";
import L from "leaflet";
import { ImageOverlay, MapContainer, useMap, useMapEvents } from "react-leaflet";
import { IMAGE_BOUNDS, MAP_IMAGE, fromLatLng, toLatLng } from "../lib/map.ts";

interface Props {
  children?: ReactNode;
  className?: string;
  /** Called with image-pixel coords when the map is clicked. */
  onMapClick?: (p: { x: number; y: number }) => void;
  /** Fit the view to these image-pixel points (with padding). Defaults to the whole image. */
  focus?: { x: number; y: number }[];
  /** Max zoom when focusing on points. */
  focusMaxZoom?: number;
  interactive?: boolean;
  zoomControl?: boolean;
}

/** Official 2D map in Leaflet CRS.Simple. Coordinates are image pixels (see lib/map.ts). */
export function MapView({ children, className, onMapClick, focus, focusMaxZoom = 0.5, interactive = true, zoomControl = true }: Props) {
  return (
    <MapContainer
      crs={L.CRS.Simple}
      bounds={IMAGE_BOUNDS}
      maxBounds={L.latLngBounds(IMAGE_BOUNDS as L.LatLngBoundsLiteral).pad(0.15)}
      minZoom={-3}
      maxZoom={2}
      zoomSnap={0.25}
      zoomDelta={0.5}
      attributionControl={false}
      zoomControl={zoomControl && interactive}
      dragging={interactive}
      scrollWheelZoom={interactive}
      doubleClickZoom={interactive}
      touchZoom={interactive}
      keyboard={interactive}
      className={className ?? "h-full w-full"}
    >
      <ImageOverlay url={MAP_IMAGE.url} bounds={IMAGE_BOUNDS} />
      <FitView focus={focus} maxZoom={focusMaxZoom} />
      <AutoResize />
      {onMapClick && <ClickHandler onMapClick={onMapClick} />}
      {children}
    </MapContainer>
  );
}

/** Keeps Leaflet in step with its container (a panel opening below the map, a phone rotating). */
function AutoResize() {
  const map = useMap();
  useEffect(() => {
    const el = map.getContainer();
    const ro = new ResizeObserver(() => map.invalidateSize({ pan: false }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [map]);
  return null;
}

function ClickHandler({ onMapClick }: { onMapClick: (p: { x: number; y: number }) => void }) {
  useMapEvents({ click: (e) => onMapClick(fromLatLng(e.latlng)) });
  return null;
}

function FitView({ focus, maxZoom }: { focus?: { x: number; y: number }[]; maxZoom: number }) {
  const map = useMap();
  const first = useRef(true);
  const key = focus?.map((p) => `${p.x},${p.y}`).join("|") ?? "";
  useEffect(() => {
    // Leaflet needs the real container size (cards animate in), so wait a frame.
    const id = requestAnimationFrame(() => {
      map.invalidateSize();
      // Later changes (a new route) fly there like the official map; the first view just appears.
      if (!first.current && focus && focus.length > 1) {
        map.flyToBounds(L.latLngBounds(focus.map((p) => toLatLng(p.x, p.y))).pad(0.35), { maxZoom, padding: [24, 24], duration: 1.4 });
        return;
      }
      first.current = false;
      if (focus && focus.length > 0) {
        const b = L.latLngBounds(focus.map((p) => toLatLng(p.x, p.y)));
        map.fitBounds(b.pad(focus.length === 1 ? 0.5 : 0.35), { maxZoom, animate: false, padding: [24, 24] });
        if (focus.length === 1) map.setView(toLatLng(focus[0].x, focus[0].y), Math.min(maxZoom, 0), { animate: false });
      } else {
        map.fitBounds(IMAGE_BOUNDS, { animate: false });
      }
    });
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, key, maxZoom]);
  return null;
}
