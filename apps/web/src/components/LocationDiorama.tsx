// Full-screen location card in the "destination concept" style: light lavender backdrop, frosted-glass panels,
// serif title, and the location's real photo shown as a thick tile tilted on a white pedestal (floating gently).
// Live data from GET /api/locations/:id: tonight's program, crowd level, route, nearby facilities.
import { useEffect, useState } from "react";
import type { MapCard, PoiCategory } from "../../../../packages/shared/types.ts";
import { locationById, type LocationInfo } from "../../../../packages/shared/locations.ts";
import { api } from "../lib/api.ts";
import { CATEGORY_STYLE } from "../lib/map.ts";
import type { Lang, Strings } from "../lib/i18n.ts";
import { MapView } from "./MapView.tsx";
import { CardLayers, cardFocus } from "./FanMap.tsx";

type Pt = { x: number; y: number };
const glass = "rounded-[22px] border border-white/70 bg-white/55 shadow-[0_8px_30px_rgba(60,40,110,0.18)] backdrop-blur-xl";
const CROWD = { calm: { color: "#059669", icon: "🙂" }, moderate: { color: "#d97706", icon: "👥" }, busy: { color: "#e11d48", icon: "🔥" } } as const;
const ink = "#1d1533";

/** The real photo as a thick tile tilted in 3D on a white pedestal. */
function PhotoPedestal({ src, alt, credit }: { src: string; alt: string; credit: string }) {
  return (
    <div className="relative mx-auto w-[96%]" style={{ perspective: "1100px" }}>
      <div className="relative" style={{ transformStyle: "preserve-3d", animation: "photo-float 7s ease-in-out infinite" }}>
        {/* pedestal thickness: stacked slabs */}
        {Array.from({ length: 14 }, (_, i) => (
          <div key={i} className="absolute inset-0 rounded-[30px]"
            style={{ transform: `translateZ(${-3 - i * 2}px)`, background: i > 10 ? "#cfc8e3" : "#f4f1fb", boxShadow: i === 13 ? "0 40px 60px rgba(60,40,110,0.35)" : undefined }} />
        ))}
        <div className="relative rounded-[30px] bg-white p-2.5 shadow-[inset_0_0_0_1px_rgba(0,0,0,0.04)]">
          <img src={src} alt={alt} className="block aspect-[4/3] w-full rounded-[22px] object-cover" draggable={false} />
          <span className="absolute bottom-4 right-5 rounded-full bg-black/45 px-2 py-0.5 text-[9px] text-white/85">© {credit}</span>
        </div>
      </div>
    </div>
  );
}

export function LocationDiorama({ locationId, user, t, lang, onClose, onGo, onOpenPoi }: {
  locationId: string;
  user: Pt | null;
  t: Strings;
  lang: Lang;
  onClose: () => void;
  /** "Mergi acolo": show the route to the location on the full-screen map. */
  onGo: (card: MapCard) => void;
  /** Tap a nearby facility: show the route to it. */
  onOpenPoi: (poi: { id: string; name: string; category: PoiCategory; x: number; y: number }) => void;
}) {
  const loc = locationById(locationId);
  const [info, setInfo] = useState<LocationInfo | null>(null);
  const [err, setErr] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = () =>
      api<LocationInfo>(`/api/locations/${locationId}${user ? `?x=${Math.round(user.x)}&y=${Math.round(user.y)}` : ""}`)
        .then((i) => { if (alive) { setInfo(i); setErr(false); } })
        .catch(() => alive && setErr(true));
    load();
    const id = setInterval(load, 20_000); // live: program + crowd level refresh
    return () => { alive = false; clearInterval(id); };
  }, [locationId, user?.x, user?.y]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!loc) return null;
  const card: MapCard | null = info
    ? { pois: [{ id: info.poi.id, name: info.poi.name, category: info.poi.category as PoiCategory, x: info.poi.x, y: info.poi.y, distance_m: info.distance_m }], user, route: info.route }
    : null;
  const mins = info?.distance_m != null ? Math.max(1, Math.round(info.distance_m / 75)) : null;
  const sets = info ? [...info.now.map((s) => ({ ...s, live: true })), ...info.next.map((s) => ({ ...s, live: false }))].slice(0, 2) : [];
  const chips = info?.nearby.filter((n) => n.category !== "facility_medical") ?? [];
  const crowd = info ? CROWD[info.crowd.level] : null;

  return (
    <div className="fixed inset-0 z-[2100] overflow-y-auto" style={{ color: ink, background: "radial-gradient(90% 60% at 50% 40%, #f4f1fb 0%, #e4dff1 55%, #cfc8e3 100%)" }}>
      <div className="relative mx-auto flex min-h-full max-w-md flex-col px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {/* Glass nav bar */}
        <nav className={`${glass} flex items-center gap-2 px-3 py-2`}>
          <span className="text-sm font-bold tracking-wide" style={{ color: loc.accent }}>✺ NIBIRU</span>
          <span className="ml-auto rounded-xl px-3 py-1.5 text-xs font-semibold text-white shadow" style={{ background: loc.accent }}>
            {t.loc.explore.charAt(0) + t.loc.explore.slice(1).toLowerCase()}
          </span>
          {card && (
            <button onClick={() => onGo(card)} className="rounded-xl px-3 py-1.5 text-xs font-semibold text-[#1d1533]/70 hover:bg-white/60">🗺️ {t.map}</button>
          )}
          <button onClick={onClose} aria-label={t.close} className="grid h-8 w-8 place-items-center rounded-full bg-white/70 text-sm">✕</button>
        </nav>

        {/* Title */}
        <header className="px-2 pt-4">
          <p className="text-[11px] font-semibold tracking-[0.25em] text-[#1d1533]/55">{t.loc.explore}</p>
          <h1 className="text-[40px] leading-[1.05]" style={{ fontFamily: "var(--font-playfair), Georgia, serif" }}>{info?.name ?? "…"}</h1>
          <p className="mt-1 text-sm text-[#1d1533]/70">📍 Costinești{info?.zone && info.zone !== info.name ? ` · ${info.zone}` : ""} · {loc.tagline[lang]}</p>
        </header>

        {err && !info && <p className="px-2 pt-4 text-sm text-rose-600">{t.loc.error}</p>}

        {/* Hero: photo on a pedestal with panels overlapping it (concept layout) */}
        <section className="relative mt-3 min-h-[400px] flex-1">
          <div className="absolute inset-x-0 top-[92px]">
            <PhotoPedestal src={loc.photo.src} alt={info?.name ?? ""} credit={`${t.loc.photo}: ${loc.photo.credit}`} />
          </div>

          {info && (
            <>
              {/* Left: tonight's program ("Top Experiences" slot) */}
              {loc.eventVenueIds.length > 0 && (
                <div className={`${glass} absolute left-0 top-0 z-10 w-[47%] p-2.5`}>
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-sm font-semibold">{t.loc.tonight}</p>
                    <span className="text-[10px] text-[#1d1533]/50">{info.clock.split(", ").pop()}</span>
                  </div>
                  {sets.length === 0 && <p className="text-xs text-[#1d1533]/60">{t.loc.nothingNow}</p>}
                  <ul className="space-y-2">
                    {sets.map((s) => (
                      <li key={s.artist + s.start} className="flex items-center gap-2.5">
                        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-[11px] font-bold text-white shadow-sm"
                          style={{ background: s.live ? loc.accent : "#7a6aa8" }}>{s.start}</span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold leading-tight">{s.artist}</p>
                          <p className="text-[11px] text-[#1d1533]/60">
                            {s.live ? <span className="font-bold" style={{ color: loc.accent }}>● {t.loc.live}</span> : t.loc.upNext} · {s.start}–{s.end}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Right: crowd ("Weather" slot) + route ("Explore map" slot) */}
              <div className="absolute right-0 top-0 z-10 w-[37%] space-y-2">
                {crowd && (
                  <div className={`${glass} p-2.5`}>
                    <p className="text-[11px] font-semibold text-[#1d1533]/60">{t.loc.crowd}</p>
                    <div className="mt-1 flex items-center gap-2">
                      <span className="text-2xl leading-none">{crowd.icon}</span>
                      <span className="text-base font-bold leading-tight" style={{ color: crowd.color }}>{t.loc.levels[info.crowd.level]}</span>
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#1d1533]/10">
                      <div className="h-full rounded-full" style={{ width: `${Math.max(6, info.crowd.score * 100)}%`, background: crowd.color }} />
                    </div>
                    <p className="mt-1 text-[9px] leading-tight text-[#1d1533]/50">{t.loc.crowdHint}</p>
                  </div>
                )}
                <div className={`${glass} p-1.5`}>
                  <p className="px-1.5 pb-1 pt-0.5 text-[11px] font-semibold text-[#1d1533]/60">{t.loc.route}</p>
                  {card && user ? (
                    <button onClick={() => onGo(card)} className="block h-20 w-full overflow-hidden rounded-2xl" aria-label={t.loc.goThere}>
                      <div className="pointer-events-none h-full w-full">
                        <MapView interactive={false} focus={cardFocus(card, user)} focusMaxZoom={0}>
                          <CardLayers card={card} user={user} />
                        </MapView>
                      </div>
                    </button>
                  ) : (
                    <p className="px-1.5 pb-1.5 text-[11px] text-[#1d1533]/60">{t.loc.setLocation}</p>
                  )}
                  {mins != null && <p className="px-1.5 pt-1 text-[11px] font-semibold">{info.distance_m} m · {mins} {t.walk}</p>}
                </div>
              </div>
            </>
          )}
        </section>

        {/* Bottom action chips */}
        {info && (
          <footer className="relative z-10 -mt-10 grid grid-cols-4 gap-2">
            {chips.slice(0, 2).map((n) => (
              <button key={n.id} onClick={() => onOpenPoi({ id: n.id, name: n.name, category: n.category as PoiCategory, x: n.x, y: n.y })}
                className={`${glass} flex flex-col items-start px-2.5 py-2 text-left`}>
                <span className="text-lg leading-none">{CATEGORY_STYLE[n.category as PoiCategory]?.icon ?? "📍"}</span>
                <span className="mt-1 text-xs font-semibold">{t.loc.nearby[n.category] ?? n.name}</span>
                <span className="text-[10px] text-[#1d1533]/55">{n.distance_m} m</span>
              </button>
            ))}
            <button onClick={() => card && onGo(card)} disabled={!card}
              className="col-span-1 flex flex-col items-center justify-center rounded-[22px] px-2 py-2 text-center text-xs font-semibold text-white shadow-[0_10px_24px_rgba(236,28,140,0.35)] disabled:opacity-50"
              style={{ background: `linear-gradient(135deg, ${loc.accent}, #7a1d8c)` }}>
              {t.loc.goThere}<span className="text-base leading-none">→</span>
            </button>
            {chips.slice(2, 3).map((n) => (
              <button key={n.id} onClick={() => onOpenPoi({ id: n.id, name: n.name, category: n.category as PoiCategory, x: n.x, y: n.y })}
                className={`${glass} flex flex-col items-start px-2.5 py-2 text-left`}>
                <span className="text-lg leading-none">{CATEGORY_STYLE[n.category as PoiCategory]?.icon ?? "📍"}</span>
                <span className="mt-1 text-xs font-semibold">{t.loc.nearby[n.category] ?? n.name}</span>
                <span className="text-[10px] text-[#1d1533]/55">{n.distance_m} m</span>
              </button>
            ))}
          </footer>
        )}
      </div>
    </div>
  );
}
