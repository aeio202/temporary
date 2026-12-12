import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import L from "leaflet";
import { Marker, Polyline, Tooltip, useMap, useMapEvents } from "react-leaflet";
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

/** Hour (0-24) in Bucharest from the server's demo clock, refreshed every 30 s (the 3D light follows it). */
function useServerHour() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () => api<{ now: string }>("/api/health").then((h) => setNow(new Date(h.now))).catch(() => {});
    tick();
    const id = window.setInterval(tick, 30_000);
    return () => window.clearInterval(id);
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

/**
 * 2D pins for the explorer: the active categories + the selected place (pulsing ring). The map flies to the selection;
 * on phones it keeps the place above the bottom sheet. Reports the selection's screen position for the floating card.
 */
function ExplorerLayers({ pois, active, selected, onSelect, onAnchor }: {
  pois: Poi[];
  active: Set<string>;
  selected: Poi | null;
  onSelect: (p: Poi) => void;
  onAnchor: (pt: { x: number; y: number } | null) => void;
}) {
  const map = useMap();
  const anchor = () => {
    if (selected?.x == null || selected.y == null) return onAnchor(null);
    const p = map.latLngToContainerPoint(toLatLng(selected.x, selected.y));
    onAnchor({ x: p.x, y: p.y - 14 });
  };
  useMapEvents({ move: anchor, zoom: anchor });
  useEffect(() => {
    if (selected?.x == null || selected.y == null) return onAnchor(null);
    const z = Math.max(map.getZoom(), -0.5);
    let ll = L.latLng(toLatLng(selected.x, selected.y));
    const size = map.getSize();
    if (size.x < 700) ll = map.unproject(map.project(ll, z).add([0, size.y * 0.22]), z); // place sits above the sheet
    map.flyTo(ll, z, { duration: 1.4, easeLinearity: 0.25 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, selected]);
  const cats = new Set(FILTERS.filter((f) => active.has(f.id)).flatMap((f) => f.categories));
  return (
    <>
      {pois.filter((p) => p.x != null && p.y != null && cats.has(p.category) && p.id !== selected?.id).map((p) => (
        <Marker key={p.id} position={toLatLng(p.x!, p.y!)} icon={poiIcon(p.category, filterFor(p.category)?.label ?? p.legend_number, { size: 24 })}
          eventHandlers={{ click: (e) => { L.DomEvent.stopPropagation(e); onSelect(p); } }}>
          <Tooltip direction="top" offset={[0, -12]}>{p.name}</Tooltip>
        </Marker>
      ))}
      {selected?.x != null && selected.y != null && (
        <Marker position={toLatLng(selected.x, selected.y)} zIndexOffset={1500} icon={poiIcon(selected.category, selected.legend_number, { size: 36, highlight: true, pulse: true })}>
          <Tooltip direction="top" offset={[0, -18]} permanent>{selected.name}</Tooltip>
        </Marker>
      )}
    </>
  );
}

const ctrl = "grid h-11 w-11 place-items-center rounded-full border border-white/15 bg-night-2/90 text-lg text-white shadow-lg backdrop-blur transition active:scale-95";

type RouteInfo = { meters: number; from: "user" | "gate"; gateName: string | null; target: Poi };

/** Full-screen map: explorer (search, categories, place card, "Mergi la" routes) in 2D or 3D, or "Sunt aici" position picking. */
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
  const [routeInfo, setRouteInfo] = useState<RouteInfo | null>(null);
  const [picking, setPicking] = useState(false);
  const [note, setNote] = useState<{ text: string; home?: boolean } | null>(null);
  const [locating, setLocating] = useState(false);
  const [map, setMap] = useState<L.Map | null>(null);
  const [focusUserKey, setFocusUserKey] = useState(0);
  const [homeKey, setHomeKey] = useState(0);
  const pendingRoute = useRef<Poi | null>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const { now, hour } = useServerHour();
  useEffect(() => { loadPois().then(setPois); }, []);

  const card = routeCard ?? cardProp;
  const focus = card ? cardFocus(card, user) : user ? [user] : undefined;
  const pickMode = mode === "pick" || picking;
  const show3d = !pickMode && dim === "3d";
  const showNote = (text: string, home = false) => setNote({ text, home });

  const select = useCallback((p: Poi | null) => { setSelected(p); setNote(null); }, []);

  /** Wide screens: the place card floats next to the place (official map), clamped inside the view. */
  const onAnchor = useCallback((pt: { x: number; y: number } | null) => {
    const el = sheetRef.current;
    const box = el?.parentElement;
    if (!el || !box) return;
    const W = box.clientWidth, H = box.clientHeight;
    if (W < 700 || !pt) { el.style.left = ""; el.style.top = ""; return; }
    const w = el.offsetWidth || 320, h = el.offsetHeight || 200;
    el.style.left = `${Math.min(W - w - 10, Math.max(10, pt.x + 22))}px`;
    el.style.top = `${Math.min(H - h - 10, Math.max(10, pt.y - 30))}px`;
  }, []);

  /** "Mergi la": walking route from the user, or from the nearest entrance when we don't know where they are. */
  async function goTo(p: Poi) {
    if (p.x == null || p.y == null) return;
    let from: Pt | null = user;
    let gate: Poi | null = null;
    if (!from) {
      gate = pois.filter((q) => q.category === "entrance" && q.x != null && q.y != null)
        .sort((a, b) => Math.hypot(a.x! - p.x!, a.y! - p.y!) - Math.hypot(b.x! - p.x!, b.y! - p.y!))[0] ?? null;
      if (!gate) return showNote(t.explore.needLocationShort);
      from = { x: gate.x!, y: gate.y! };
    }
    const route = await api<{ points: [number, number][]; distance_m: number } | null>(`/api/route?from=${from.x},${from.y}&to=${p.x},${p.y}`).catch(() => null);
    if (!route) return showNote(t.explore.noRoute);
    if (route.distance_m < 3) return showNote(t.explore.alreadyThere);
    setRouteCard({ user, route, pois: [{ id: p.id, name: p.name, category: p.category, x: p.x, y: p.y, distance_m: route.distance_m }] });
    setRouteInfo({ meters: route.distance_m, from: user ? "user" : "gate", gateName: gate?.name ?? null, target: p });
    setSelected(null);
    setNote(null);
  }

  function closeRoute() {
    setRouteCard(null);
    setRouteInfo(null);
  }

  /** "Locația mea" / "Folosește locația mea". */
  function locate(thenRouteTo: Poi | null = null) {
    pendingRoute.current = thenRouteTo;
    const fallback = (text: string) => { setLocating(false); showNote(text); setPicking(true); };
    if (!navigator.geolocation) return fallback(t.explore.gpsOff);
    setLocating(true);
    showNote(t.explore.gpsLocating);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        if (!GEOREF) return fallback(t.explore.gpsOff);
        const px = gpsToPixel(pos.coords.latitude, pos.coords.longitude);
        if (!px) { pendingRoute.current = null; return showNote(t.explore.offsite, true); }
        setNote(null);
        onPickPosition(px);
        setFocusUserKey((k) => k + 1);
      },
      () => fallback(t.explore.gpsOff),
      { enableHighAccuracy: true, timeout: 8000 },
    );
  }

  // Position just arrived (GPS or a tap) and a route was waiting for it: route from the user now.
  useEffect(() => {
    const target = pendingRoute.current;
    if (user && target) {
      pendingRoute.current = null;
      void goTo(target);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.x, user?.y]);

  const pick = (p: Pt) => {
    onPickPosition(p);
    setPicking(false);
    setNote(null);
    setFocusUserKey((k) => k + 1);
  };

  const wholeMap = () => {
    if (show3d) setHomeKey((k) => k + 1);
    else map?.flyToBounds(IMAGE_BOUNDS, { duration: 1.2 });
  };

  return (
    <div className="fixed inset-0 z-[2000] flex flex-col bg-night">
      <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <p className="min-w-0 truncate font-semibold">{pickMode ? t.setLocation : (card?.pois[0]?.name ?? t.map)}</p>
        {!pickMode && (
          <div className="ml-auto flex shrink-0 rounded-full bg-night-3 p-1 text-sm font-semibold" role="group">
            {(["3d", "2d"] as const).map((d) => (
              <button key={d} onClick={() => setDim(d)} aria-pressed={dim === d} className={`rounded-full px-3 py-1 transition ${dim === d ? "bg-pink-soft text-night" : "text-white/70"}`}>{d.toUpperCase()}</button>
            ))}
          </div>
        )}
        <button onClick={picking ? () => { setPicking(false); setNote(null); pendingRoute.current = null; } : onClose} className="rounded-full bg-night-3 px-4 py-1.5 text-sm">{t.close}</button>
      </div>
      {pickMode && (
        <div className="space-y-2 px-4 pb-2">
          <p className="text-sm text-white/70">{note?.text ?? t.tapMap}</p>
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <button key={p.id} onClick={() => pick({ x: p.x, y: p.y })} className="rounded-full bg-night-3 px-3 py-1.5 text-sm">
                📍 {t.presets[p.id]}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="relative flex-1 overflow-hidden">
        {show3d ? (
          <Suspense fallback={<div className="grid h-full place-items-center text-white/60">3D…</div>}>
            <Map3D card={card} user={user} active={active} selected={selected} onSelect={select} hour={hour}
              onAnchor={onAnchor} focusUserKey={focusUserKey} homeKey={homeKey} />
          </Suspense>
        ) : (
          <MapView focus={pickMode ? undefined : focus} focusMaxZoom={0.5} zoomControl={false} onMapClick={pickMode ? pick : () => select(null)}>
            <MapGrab onMap={setMap} />
            {card && !pickMode ? <CardLayers card={card} user={user} big /> : user && <Marker position={toLatLng(user.x, user.y)} icon={userIcon()} />}
            {!pickMode && <ExplorerLayers pois={pois} active={active} selected={selected} onSelect={select} onAnchor={onAnchor} />}
          </MapView>
        )}

        {!pickMode && (
          <MapExplorer pois={pois} active={active} setActive={setActive} selected={selected} onSelect={select}
            onRoute={goTo} now={now} lang={lang} t={t} sheetRef={sheetRef} />
        )}

        {/* Map controls (official map style): zoom in / out in 2D, whole map and my location in both */}
        {!pickMode && (
          <div className={`absolute right-3 z-[1100] flex flex-col gap-2 transition-all ${selected || routeInfo ? "bottom-[19rem] min-[700px]:bottom-6" : "bottom-[max(4.5rem,calc(env(safe-area-inset-bottom)+4.5rem))]"}`}>
            {!show3d && map && (
              <>
                <button className={ctrl} aria-label={t.explore.zoomIn} title={t.explore.zoomIn} onClick={() => map.zoomIn()}>+</button>
                <button className={ctrl} aria-label={t.explore.zoomOut} title={t.explore.zoomOut} onClick={() => map.zoomOut()}>−</button>
              </>
            )}
            <button className={ctrl} aria-label={t.explore.reset} title={t.explore.reset} onClick={wholeMap}>⤢</button>
            <button className={ctrl} aria-label={t.explore.myLocation} title={t.explore.myLocation} onClick={() => locate()} disabled={locating}>◎</button>
          </div>
        )}
        {note && !pickMode && (
          <div className="sheet-in absolute left-1/2 top-32 z-[1150] flex -translate-x-1/2 items-center gap-2 rounded-full bg-night-2/95 px-4 py-2 text-sm shadow-xl">
            <span>{note.text}</span>
            {note.home && <button onClick={() => { setNote(null); wholeMap(); }} className="rounded-full bg-pink px-3 py-0.5 font-semibold">{t.explore.backToMap}</button>}
            <button onClick={() => setNote(null)} aria-label={t.close} className="text-white/60">✕</button>
          </div>
        )}

        {/* "Mergi la" route panel (official: "X m pe jos", from → to, close, use my location) */}
        {routeInfo && !pickMode && !selected && (
          <div className="sheet-in absolute inset-x-0 bottom-0 z-[1200] px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] min-[700px]:inset-x-auto min-[700px]:left-4 min-[700px]:w-80">
            <div className="relative mx-auto max-w-md rounded-2xl border border-white/10 bg-night-2/95 p-4 shadow-2xl backdrop-blur">
              <button onClick={closeRoute} aria-label={t.explore.closeRoute} className="absolute right-3 top-3 rounded-full bg-night-3 px-3 py-1 text-sm">✕</button>
              <p className="flex items-baseline gap-2">
                <b className="text-2xl">{routeInfo.meters} m</b>
                <span className="text-sm text-white/70">{t.explore.onFoot} · ~{Math.max(1, Math.round(routeInfo.meters / 75))} min</span>
              </p>
              <p className="mt-1 pr-10 text-sm text-white/85">
                {routeInfo.from === "user" ? t.explore.fromYou(routeInfo.target.name) : t.explore.fromGate(routeInfo.gateName ?? "", routeInfo.target.name)}
              </p>
              {routeInfo.from === "gate" && (
                <button onClick={() => locate(routeInfo.target)} disabled={locating} className="mt-3 rounded-full bg-pink px-4 py-1.5 text-sm font-semibold disabled:opacity-60">
                  {locating ? t.explore.locating : t.explore.useMyLocation}
                </button>
              )}
            </div>
          </div>
        )}

        {cardProp && !routeCard && card?.pois[0]?.distance_m != null && !pickMode && !selected && (
          <div className="absolute bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 z-[1000] -translate-x-1/2 rounded-full bg-pink px-4 py-2 font-semibold shadow-xl">
            {card.pois[0].distance_m} m · {Math.max(1, Math.round(card.pois[0].distance_m / 75))} {t.walk}
          </div>
        )}
      </div>
    </div>
  );
}
