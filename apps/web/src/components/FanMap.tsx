import { Suspense, lazy, useState } from "react";
import { Marker, Polyline, Tooltip } from "react-leaflet";
import type { MapCard } from "../../../../packages/shared/types.ts";
import { locationByPoi } from "../../../../packages/shared/locations.ts";
import { MapView } from "./MapView.tsx";
import { poiIcon, toLatLng, userIcon } from "../lib/map.ts";
import { PRESETS } from "../lib/session.ts";
import type { Strings } from "../lib/i18n.ts";

// three.js is only downloaded when the 3D view is opened.
const Map3D = lazy(() => import("./Map3D.tsx"));

type Pt = { x: number; y: number };

/** Points the map should frame: POIs, the user and the whole walking route. */
export function cardFocus(card: MapCard, user: Pt | null): Pt[] {
  return [
    ...card.pois.map((p) => ({ x: p.x, y: p.y })),
    ...(user ? [user] : []),
    ...(card.route?.points ?? []).map(([x, y]) => ({ x, y })),
  ];
}

/** Route + POI markers + user dot. `onPoiClick` makes the POI markers tappable (major locations open their card). */
export function CardLayers({ card, user, big, onPoiClick }: { card: MapCard; user: Pt | null; big?: boolean; onPoiClick?: (poiId: string) => void }) {
  const target = card.pois[0];
  return (
    <>
      {user && target && card.route?.points.length ? (
        <>
          {/* walking path: white casing + pink line */}
          <Polyline positions={card.route.points.map(([x, y]) => toLatLng(x, y))}
            pathOptions={{ color: "#ffffff", weight: big ? 9 : 7, opacity: 0.9, lineCap: "round", lineJoin: "round" }} />
          <Polyline positions={card.route.points.map(([x, y]) => toLatLng(x, y))}
            pathOptions={{ color: "#ec1c8c", weight: big ? 5 : 4, opacity: 1, lineCap: "round", lineJoin: "round" }} />
        </>
      ) : user && target ? (
        <Polyline positions={[toLatLng(user.x, user.y), toLatLng(target.x, target.y)]}
          pathOptions={{ color: "#ec1c8c", weight: big ? 4 : 3, dashArray: "8 8", opacity: 0.95 }} />
      ) : null}
      {card.pois.map((p, i) => (
        <Marker key={p.id} position={toLatLng(p.x, p.y)} zIndexOffset={1000 - i}
          icon={poiIcon(p.category, null, { size: i === 0 ? (big ? 36 : 30) : 24, highlight: i === 0 })}
          eventHandlers={onPoiClick ? { click: () => onPoiClick(p.id) } : undefined}>
          {big && <Tooltip direction="top" offset={[0, -16]} permanent={i === 0}>{p.name}</Tooltip>}
        </Marker>
      ))}
      {user && <Marker position={toLatLng(user.x, user.y)} icon={userIcon()} zIndexOffset={2000} />}
    </>
  );
}

/** Inline mini map in the chat. Major locations (Arena, …) get a "Detalii" button that opens their diorama card. */
export function MapCardView({ card, t, onOpen, onDetails }: { card: MapCard; t: Strings; onOpen: () => void; onDetails?: (locationId: string) => void }) {
  const user = card.user;
  const target = card.pois[0];
  const focus = cardFocus(card, user);
  const mins = target?.distance_m != null ? Math.max(1, Math.round(target.distance_m / 75)) : null;
  const loc = locationByPoi(target?.id);
  return (
    <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-night-3 shadow-lg">
      <button onClick={onOpen} className="block w-full text-left" aria-label={t.openMap}>
        <div className="pointer-events-none h-44 w-full">
          <MapView interactive={false} focus={focus} focusMaxZoom={0.25}>
            <CardLayers card={card} user={user} />
          </MapView>
        </div>
      </button>
      {loc && onDetails && (
        <button onClick={() => onDetails(loc.id)}
          className="absolute right-2 top-2 z-[500] rounded-full border border-white/40 bg-night/70 px-3 py-1.5 text-sm font-semibold shadow-lg backdrop-blur">
          ✨ {t.loc.details}
        </button>
      )}
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <button onClick={onOpen} className="min-w-0 text-left">
          <p className="truncate font-semibold">{target?.name}{card.pois.length > 1 ? ` +${card.pois.length - 1}` : ""}</p>
          <p className="text-xs text-white/60">{t.openMap}</p>
        </button>
        {target?.distance_m != null && (
          <span className="shrink-0 rounded-full bg-pink px-3 py-1 text-sm font-semibold">{target.distance_m} m · {mins} {t.walk}</span>
        )}
      </div>
    </div>
  );
}

/** Full-screen map: shows a card, or lets the user set their position ("Sunt aici"). */
export function FullMap({ card, user, mode, t, onClose, onPickPosition, onOpenLocation }: {
  card: MapCard | null;
  user: Pt | null;
  mode: "view" | "pick";
  t: Strings;
  onClose: () => void;
  onPickPosition: (p: Pt) => void;
  /** Tapping the pin of a major location (2D or 3D) opens its diorama card. */
  onOpenLocation?: (locationId: string) => void;
}) {
  const onPoiClick = onOpenLocation
    ? (poiId: string) => { const loc = locationByPoi(poiId); if (loc) onOpenLocation(loc.id); }
    : undefined;
  const focus = card ? cardFocus(card, user) : user ? [user] : undefined;
  const [dim, setDim] = useState<"2d" | "3d">("2d");
  const show3d = mode === "view" && dim === "3d";
  return (
    <div className="fixed inset-0 z-[2000] flex flex-col bg-night">
      <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <p className="min-w-0 truncate font-semibold">{mode === "pick" ? t.setLocation : (card?.pois[0]?.name ?? t.map)}</p>
        {mode === "view" && (
          <div className="ml-auto flex shrink-0 rounded-full bg-night-3 p-1 text-sm font-semibold">
            {(["3d", "2d"] as const).map((d) => (
              <button key={d} onClick={() => setDim(d)} className={`rounded-full px-3 py-1 ${dim === d ? "bg-pink-soft text-night" : "text-white/70"}`}>{d.toUpperCase()}</button>
            ))}
          </div>
        )}
        <button onClick={onClose} className="rounded-full bg-night-3 px-4 py-1.5 text-sm">{t.close}</button>
      </div>
      {mode === "pick" && (
        <div className="space-y-2 px-4 pb-2">
          <p className="text-sm text-white/70">{t.tapMap}</p>
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <button key={p.id} onClick={() => onPickPosition({ x: p.x, y: p.y })} className="rounded-full bg-night-3 px-3 py-1.5 text-sm">
                📍 {t.presets[p.id]}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="relative flex-1">
        {show3d ? (
          <Suspense fallback={<div className="grid h-full place-items-center text-white/60">3D…</div>}>
            <Map3D card={card} user={user} onPoiClick={onPoiClick} />
          </Suspense>
        ) : (
          <MapView focus={mode === "pick" ? undefined : focus} focusMaxZoom={0.5} onMapClick={mode === "pick" ? onPickPosition : undefined}>
            {card ? <CardLayers card={card} user={user} big onPoiClick={onPoiClick} /> : user && <Marker position={toLatLng(user.x, user.y)} icon={userIcon()} />}
          </MapView>
        )}
        {card?.pois[0]?.distance_m != null && (
          <div className="absolute bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 z-[1000] -translate-x-1/2 rounded-full bg-pink px-4 py-2 font-semibold shadow-xl">
            {card.pois[0].distance_m} m · {Math.max(1, Math.round(card.pois[0].distance_m / 75))} {t.walk}
          </div>
        )}
      </div>
    </div>
  );
}
