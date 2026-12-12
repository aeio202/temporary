// Full-screen "diorama" card for a major location: rotating 3D miniature + glass panels with live info
// (program, crowd level, route, nearby facilities). Concept: a destination card with a 3D model on a pedestal.
import { Suspense, lazy, useEffect, useState } from "react";
import type { MapCard, PoiCategory } from "../../../../packages/shared/types.ts";
import { locationById, type LocationInfo } from "../../../../packages/shared/locations.ts";
import { api } from "../lib/api.ts";
import { CATEGORY_STYLE } from "../lib/map.ts";
import type { Lang, Strings } from "../lib/i18n.ts";
import { MapView } from "./MapView.tsx";
import { CardLayers, cardFocus } from "./FanMap.tsx";

// three.js only downloads when a diorama is opened.
const DioramaScene = lazy(() => import("./DioramaScene.tsx"));

type Pt = { x: number; y: number };
const glass = "rounded-3xl border border-white/20 bg-white/10 shadow-[0_8px_32px_rgba(0,0,0,0.35)] backdrop-blur-xl";
const CROWD_COLOR = { calm: "#34d399", moderate: "#fbbf24", busy: "#f43f5e" } as const;

export function LocationDiorama({ locationId, user, t, lang, onClose, onGo, onOpenPoi }: {
  locationId: string;
  user: Pt | null;
  t: Strings;
  lang: Lang;
  onClose: () => void;
  /** "Mergi acolo": show the route to the location on the full-screen map. */
  onGo: (card: MapCard) => void;
  /** Tap a nearby facility chip: show the route to it. */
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
  const accent = loc.accent;
  const card: MapCard | null = info
    ? {
        pois: [{ id: info.poi.id, name: info.poi.name, category: info.poi.category as PoiCategory, x: info.poi.x, y: info.poi.y, distance_m: info.distance_m }],
        user,
        route: info.route,
      }
    : null;
  const mins = info?.distance_m != null ? Math.max(1, Math.round(info.distance_m / 75)) : null;

  return (
    <div className="fixed inset-0 z-[2100] overflow-hidden text-white"
      style={{ background: `radial-gradient(120% 70% at 50% 58%, ${accent}40 0%, #2c1145 45%, #14051f 100%), #14051f` }}>
      <div className="relative mx-auto flex h-full max-w-md flex-col pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {/* Header */}
        <header className="z-10 flex items-start gap-3 px-5">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold tracking-[0.25em] text-white/60">{t.loc.explore}</p>
            <h1 className="truncate text-4xl font-bold leading-tight">{info?.name ?? "…"}</h1>
            <p className="mt-0.5 text-sm text-white/70">{loc.tagline[lang]}</p>
            {info && (
              <p className="mt-1 text-sm text-white/80">
                📍 {info.zone ?? ""}{mins != null ? ` · ${info.distance_m} m ${t.loc.fromYou} · ${mins} ${t.walk}` : ""}
              </p>
            )}
          </div>
          <button onClick={onClose} aria-label={t.close} className={`${glass} grid h-10 w-10 shrink-0 place-items-center rounded-full text-lg`}>✕</button>
        </header>

        {/* Diorama + floating panels */}
        <div className="relative min-h-0 flex-1">
          <div className="absolute inset-0">
            <Suspense fallback={<div className="grid h-full place-items-center text-white/50">{t.loc.loading}</div>}>
              {info && (
                <DioramaScene crop={loc.crop} focus={{ x: info.poi.x, y: info.poi.y }} pinLabel={info.poi.legend_number ?? "★"} accent={accent} />
              )}
            </Suspense>
          </div>

          {err && !info && <p className="absolute inset-x-5 top-4 text-center text-sm text-pink-soft">{t.loc.error}</p>}

          {info && (
            <>
              {/* Program */}
              {loc.eventVenueIds.length > 0 && (
                <section className={`${glass} absolute left-3 top-3 w-[52%] p-3`}>
                  <div className="mb-1.5 flex items-center justify-between">
                    <p className="text-xs font-semibold uppercase tracking-wide text-white/70">{t.loc.nowOnStage}</p>
                    <span className="text-[10px] text-white/50">{info.clock.split(", ").pop()}</span>
                  </div>
                  {info.now.length ? (
                    info.now.map((s) => (
                      <div key={s.artist + s.start} className="flex items-center gap-2">
                        <span className="h-2 w-2 shrink-0 animate-pulse rounded-full" style={{ background: accent }} />
                        <div className="min-w-0">
                          <p className="truncate font-semibold leading-tight">{s.artist}</p>
                          <p className="text-[11px] text-white/60">{s.start}–{s.end}</p>
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className="text-sm text-white/60">{t.loc.nothingNow}</p>
                  )}
                  {info.next.length > 0 && (
                    <>
                      <p className="mb-1 mt-2.5 text-[11px] font-semibold uppercase tracking-wide text-white/50">{t.loc.upNext}</p>
                      <ul className="space-y-1">
                        {info.next.slice(0, 2).map((s) => (
                          <li key={s.artist + s.start} className="flex items-baseline justify-between gap-2 text-sm">
                            <span className="truncate">{s.artist}</span>
                            <span className="shrink-0 text-[11px] text-white/60">{s.start}</span>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </section>
              )}

              {/* Crowd + route */}
              <div className="absolute right-3 top-3 w-[40%] space-y-2">
                <section className={`${glass} p-3`}>
                  <p className="text-xs font-semibold uppercase tracking-wide text-white/70">{t.loc.crowd}</p>
                  <p className="mt-0.5 text-lg font-bold" style={{ color: CROWD_COLOR[info.crowd.level] }}>{t.loc.levels[info.crowd.level]}</p>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/15">
                    <div className="h-full rounded-full" style={{ width: `${Math.max(6, info.crowd.score * 100)}%`, background: CROWD_COLOR[info.crowd.level] }} />
                  </div>
                  <p className="mt-1 text-[10px] leading-tight text-white/50">{t.loc.crowdHint}</p>
                </section>
                <section className={`${glass} overflow-hidden p-1.5`}>
                  <p className="px-1.5 pb-1 pt-0.5 text-xs font-semibold uppercase tracking-wide text-white/70">{t.loc.route}</p>
                  {card && user ? (
                    <button onClick={() => onGo(card)} className="block h-24 w-full overflow-hidden rounded-2xl" aria-label={t.loc.goThere}>
                      <div className="pointer-events-none h-full w-full">
                        <MapView interactive={false} focus={cardFocus(card, user)} focusMaxZoom={0}>
                          <CardLayers card={card} user={user} />
                        </MapView>
                      </div>
                    </button>
                  ) : (
                    <p className="px-1.5 pb-1.5 text-[11px] text-white/60">{t.loc.setLocation}</p>
                  )}
                </section>
              </div>
            </>
          )}
        </div>

        {/* Bottom actions */}
        {info && (
          <footer className="z-10 space-y-2 px-3">
            <div className="flex gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none]">
              {info.nearby.map((n) => (
                <button key={n.id} onClick={() => onOpenPoi({ id: n.id, name: n.name, category: n.category as PoiCategory, x: n.x, y: n.y })}
                  className={`${glass} flex shrink-0 flex-col items-start rounded-2xl px-3 py-2 text-left`}>
                  <span className="text-lg leading-none">{CATEGORY_STYLE[n.category as PoiCategory]?.icon ?? "📍"}</span>
                  <span className="mt-1 text-sm font-semibold">{t.loc.nearby[n.category] ?? n.name}</span>
                  <span className="text-[11px] text-white/60">{n.distance_m} m</span>
                </button>
              ))}
            </div>
            <button onClick={() => card && onGo(card)} disabled={!card}
              className="flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-base font-semibold shadow-lg disabled:opacity-50"
              style={{ background: `linear-gradient(135deg, ${accent}, #7a1d8c)` }}>
              {t.loc.goThere} <span aria-hidden>→</span>
            </button>
          </footer>
        )}
      </div>
    </div>
  );
}
