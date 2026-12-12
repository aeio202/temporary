import { Suspense, lazy, useEffect, useState } from "react";
import type L from "leaflet";
import { Marker, Polyline, Tooltip, useMap } from "react-leaflet";
import type { MapCard, Poi } from "../../../../packages/shared/types.ts";
import { MapView } from "./MapView.tsx";
import { MapExplorer } from "./MapExplorer.tsx";
import { FILTERS, GEOREF, IMAGE_BOUNDS, filterFor, gpsToPixel, poiIcon, toLatLng, userIcon } from "../lib/map.ts";
import { PRESETS } from "../lib/session.ts";
import { api } from "../lib/api.ts";
import type { Lang, Strings } from "../lib/i18n.ts";

// three.js is only downloaded when the 3D view is opened.
const Map3D = lazy(() => import("./Map3D.tsx"));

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

let poisPromise: Promise<Poi[]> | null = null;
const loadPois = () => (poisPromise ??= api<Poi[]>("/api/pois").catch(() => []));

/** Hour (0-24) in Bucharest from the server's demo clock, for the 3D light. */
function useServerHour() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    api<{ now: string }>("/api/health").then((h) => setNow(new Date(h.now))).catch(() => {});
  }, []);
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Bucharest", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(now);
  const get = (k: string) => Number(parts.find((p) => p.type === k)?.value ?? 0);
  return { now, hour: get("hour") + get("minute") / 60 };
}

/** Exposes the Leaflet map to the buttons drawn outside it. */
function MapGrab({ onMap }: { onMap: (m: L.Map) => void }) {
  const map = useMap();
  useEffect(() => onMap(map), [map, onMap]);
  return null;
}

/** 2D pins for the explorer: the active categories + the selected place (the map flies to it). */
function ExplorerLayers({ pois, active, selected, onSelect }: { pois: Poi[]; active: Set<string>; selected: Poi | null; onSelect: (p: Poi) => void }) {
  const map = useMap();
  useEffect(() => {
    if (selected?.x != null && selected.y != null) map.flyTo(toLatLng(selected.x, selected.y), Math.max(map.getZoom(), -0.5), { duration: 0.6 });
  }, [map, selected]);
  const cats = new Set(FILTERS.filter((f) => active.has(f.id)).flatMap((f) => f.categories));
  return (
    <>
      {pois.filter((p) => p.x != null && p.y != null && cats.has(p.category) && p.id !== selected?.id).map((p) => (
        <Marker key={p.id} position={toLatLng(p.x!, p.y!)} icon={poiIcon(p.category, filterFor(p.category)?.label ?? p.legend_number, { size: 24 })}
          eventHandlers={{ click: () => onSelect(p) }}>
          <Tooltip direction="top" offset={[0, -12]}>{p.name}</Tooltip>
        </Marker>
      ))}
      {selected?.x != null && selected.y != null && (
        <Marker position={toLatLng(selected.x, selected.y)} zIndexOffset={1500} icon={poiIcon(selected.category, selected.legend_number, { size: 36, highlight: true })}>
          <Tooltip direction="top" offset={[0, -18]} permanent>{selected.name}</Tooltip>
        </Marker>
      )}
    </>
  );
}

const ctrl = "grid h-11 w-11 place-items-center rounded-full border border-white/15 bg-night-2/90 text-lg text-white shadow-lg backdrop-blur active:scale-95";

/** Full-screen map: explorer (search, categories, place details, routes) in 2D or 3D, or "Sunt aici" position picking. */
export function FullMap({ card: cardProp, user, mode, t, lang, onClose, onPickPosition }: {
  card: MapCard | null;
  user: Pt | null;
  mode: "view" | "pick";
  t: Strings;
  lang: Lang;
  onClose: () => void;
  /** Sets the user's position (from a tap, a preset or GPS). */
  onPickPosition: (p: Pt) => void;
}) {
  const [dim, setDim] = useState<"2d" | "3d">("3d");
  const [pois, setPois] = useState<Poi[]>([]);
  const [active, setActive] = useState<Set<string>>(() => new Set());
  const [selected, setSelected] = useState<Poi | null>(null);
  const [routeCard, setRouteCard] = useState<MapCard | null>(null);
  const [picking, setPicking] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [map, setMap] = useState<L.Map | null>(null);
  const { now, hour } = useServerHour();
  useEffect(() => { loadPois().then(setPois); }, []);

  const card = routeCard ?? cardProp;
  const focus = card ? cardFocus(card, user) : user ? [user] : undefined;
  const pickMode = mode === "pick" || picking;
  const show3d = !pickMode && dim === "3d";

  const select = (p: Poi | null) => { setSelected(p); setNote(null); };

  async function routeTo(p: Poi) {
    if (!user || p.x == null || p.y == null) return;
    const route = await api<{ points: [number, number][]; distance_m: number } | null>(`/api/route?from=${user.x},${user.y}&to=${p.x},${p.y}`).catch(() => null);
    setRouteCard({ user, route, pois: [{ id: p.id, name: p.name, category: p.category, x: p.x, y: p.y, distance_m: route?.distance_m ?? null }] });
    setSelected(null);
  }

  function locate() {
    const fallback = (msg: string) => { setNote(msg); setPicking(true); };
    if (!navigator.geolocation) return fallback(t.explore.gpsOff);
    setNote(t.explore.gpsLocating);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const px = gpsToPixel(pos.coords.latitude, pos.coords.longitude);
        if (!px) return fallback(GEOREF ? t.explore.gpsOutside : t.explore.gpsOff);
        setNote(null);
        onPickPosition(px);
      },
      () => fallback(t.explore.gpsOff),
      { enableHighAccuracy: true, timeout: 8000 },
    );
  }

  const pick = (p: Pt) => {
    onPickPosition(p);
    setPicking(false);
    setNote(null);
  };

  return (
    <div className="fixed inset-0 z-[2000] flex flex-col bg-night">
      <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <p className="min-w-0 truncate font-semibold">{pickMode ? t.setLocation : (card?.pois[0]?.name ?? t.map)}</p>
        {!pickMode && (
          <div className="ml-auto flex shrink-0 rounded-full bg-night-3 p-1 text-sm font-semibold" role="group">
            {(["3d", "2d"] as const).map((d) => (
              <button key={d} onClick={() => setDim(d)} aria-pressed={dim === d} className={`rounded-full px-3 py-1 ${dim === d ? "bg-pink-soft text-night" : "text-white/70"}`}>{d.toUpperCase()}</button>
            ))}
          </div>
        )}
        <button onClick={picking ? () => { setPicking(false); setNote(null); } : onClose} className="rounded-full bg-night-3 px-4 py-1.5 text-sm">{t.close}</button>
      </div>
      {pickMode && (
        <div className="space-y-2 px-4 pb-2">
          <p className="text-sm text-white/70">{note ?? t.tapMap}</p>
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <button key={p.id} onClick={() => pick({ x: p.x, y: p.y })} className="rounded-full bg-night-3 px-3 py-1.5 text-sm">
                📍 {t.presets[p.id]}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="relative flex-1">
        {show3d ? (
          <Suspense fallback={<div className="grid h-full place-items-center text-white/60">3D…</div>}>
            <Map3D card={card} user={user} active={active} selected={selected} onSelect={select} hour={hour} />
          </Suspense>
        ) : (
          <MapView focus={pickMode ? undefined : focus} focusMaxZoom={0.5} zoomControl={false} onMapClick={pickMode ? pick : undefined}>
            <MapGrab onMap={setMap} />
            {card && !pickMode ? <CardLayers card={card} user={user} big /> : user && <Marker position={toLatLng(user.x, user.y)} icon={userIcon()} />}
            {!pickMode && <ExplorerLayers pois={pois} active={active} selected={selected} onSelect={select} />}
          </MapView>
        )}

        {!pickMode && (
          <MapExplorer pois={pois} active={active} setActive={setActive} selected={selected} onSelect={select}
            onRoute={user ? routeTo : null} now={now} lang={lang} t={t} />
        )}

        {/* Map controls (official map style): zoom in / out / whole map in 2D, my location in both */}
        {!pickMode && (
          <div className={`absolute right-3 z-[1100] flex flex-col gap-2 ${selected ? "bottom-[19rem]" : "bottom-[max(4.5rem,calc(env(safe-area-inset-bottom)+4.5rem))]"}`}>
            {!show3d && map && (
              <>
                <button className={ctrl} aria-label={t.explore.zoomIn} title={t.explore.zoomIn} onClick={() => map.zoomIn()}>+</button>
                <button className={ctrl} aria-label={t.explore.zoomOut} title={t.explore.zoomOut} onClick={() => map.zoomOut()}>−</button>
                <button className={ctrl} aria-label={t.explore.reset} title={t.explore.reset} onClick={() => map.fitBounds(IMAGE_BOUNDS)}>⤢</button>
              </>
            )}
            <button className={ctrl} aria-label={t.explore.myLocation} title={t.explore.myLocation} onClick={locate}>◎</button>
          </div>
        )}
        {note && !pickMode && (
          <div className="absolute left-1/2 top-28 z-[1150] -translate-x-1/2 rounded-full bg-night-2/95 px-4 py-2 text-sm shadow-xl">{note}</div>
        )}

        {card?.pois[0]?.distance_m != null && !pickMode && !selected && (
          <div className="absolute bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 z-[1000] -translate-x-1/2 rounded-full bg-pink px-4 py-2 font-semibold shadow-xl">
            {card.pois[0].distance_m} m · {Math.max(1, Math.round(card.pois[0].distance_m / 75))} {t.walk}
          </div>
        )}
      </div>
    </div>
  );
}
