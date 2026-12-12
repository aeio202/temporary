import { Marker, Polyline, Tooltip } from "react-leaflet";
import type { MapCard } from "../../../../packages/shared/types.ts";
import { MapView } from "./MapView.tsx";
import { poiIcon, toLatLng, userIcon } from "../lib/map.ts";
import { PRESETS } from "../lib/session.ts";
import type { Strings } from "../lib/i18n.ts";

type Pt = { x: number; y: number };

/** Points the map should frame: POIs, the user and the whole walking route. */
function cardFocus(card: MapCard, user: Pt | null): Pt[] {
  return [
    ...card.pois.map((p) => ({ x: p.x, y: p.y })),
    ...(user ? [user] : []),
    ...(card.route?.points ?? []).map(([x, y]) => ({ x, y })),
  ];
}

function CardLayers({ card, user, big }: { card: MapCard; user: Pt | null; big?: boolean }) {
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
          icon={poiIcon(p.category, null, { size: i === 0 ? (big ? 36 : 30) : 24, highlight: i === 0 })}>
          {big && <Tooltip direction="top" offset={[0, -16]} permanent={i === 0}>{p.name}</Tooltip>}
        </Marker>
      ))}
      {user && <Marker position={toLatLng(user.x, user.y)} icon={userIcon()} zIndexOffset={2000} />}
    </>
  );
}

/** Inline mini map in the chat. */
export function MapCardView({ card, t, onOpen }: { card: MapCard; t: Strings; onOpen: () => void }) {
  const user = card.user;
  const target = card.pois[0];
  const focus = cardFocus(card, user);
  const mins = target?.distance_m != null ? Math.max(1, Math.round(target.distance_m / 75)) : null;
  return (
    <button onClick={onOpen} className="block w-full overflow-hidden rounded-2xl border border-white/10 bg-night-3 text-left shadow-lg">
      <div className="pointer-events-none h-44 w-full">
        <MapView interactive={false} focus={focus} focusMaxZoom={0.25}>
          <CardLayers card={card} user={user} />
        </MapView>
      </div>
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <div className="min-w-0">
          <p className="truncate font-semibold">{target?.name}{card.pois.length > 1 ? ` +${card.pois.length - 1}` : ""}</p>
          <p className="text-xs text-white/60">{t.openMap}</p>
        </div>
        {target?.distance_m != null && (
          <div className="shrink-0 rounded-full bg-pink px-3 py-1 text-sm font-semibold">
            {target.distance_m} m · {mins} {t.walk}
          </div>
        )}
      </div>
    </button>
  );
}

/** Full-screen map: shows a card, or lets the user set their position ("Sunt aici"). */
export function FullMap({ card, user, mode, t, onClose, onPickPosition }: {
  card: MapCard | null;
  user: Pt | null;
  mode: "view" | "pick";
  t: Strings;
  onClose: () => void;
  onPickPosition: (p: Pt) => void;
}) {
  const focus = card ? cardFocus(card, user) : user ? [user] : undefined;
  return (
    <div className="fixed inset-0 z-[2000] flex flex-col bg-night">
      <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <p className="font-semibold">{mode === "pick" ? t.setLocation : (card?.pois[0]?.name ?? t.map)}</p>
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
        <MapView focus={mode === "pick" ? undefined : focus} focusMaxZoom={0.5} onMapClick={mode === "pick" ? onPickPosition : undefined}>
          {card ? <CardLayers card={card} user={user} big /> : user && <Marker position={toLatLng(user.x, user.y)} icon={userIcon()} />}
        </MapView>
        {card?.pois[0]?.distance_m != null && (
          <div className="absolute bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 z-[1000] -translate-x-1/2 rounded-full bg-pink px-4 py-2 font-semibold shadow-xl">
            {card.pois[0].distance_m} m · {Math.max(1, Math.round(card.pois[0].distance_m / 75))} {t.walk}
          </div>
        )}
      </div>
    </div>
  );
}
