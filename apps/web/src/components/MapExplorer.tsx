// Explorer overlay for the full map (2D and 3D), after the official NIBIRU map's "Explorează" panel:
// search, category filters with a count, "clear filters", and a details sheet for the selected place.
import { useEffect, useMemo, useState, type RefObject } from "react";
import type { EventItem, Poi } from "../../../../packages/shared/types.ts";
import { CATEGORY_STYLE, FILTERS, searchPois } from "../lib/map.ts";
import { api } from "../lib/api.ts";
import type { Lang, Strings } from "../lib/i18n.ts";

let eventsPromise: Promise<EventItem[]> | null = null;
const loadEvents = () => (eventsPromise ??= api<EventItem[]>("/api/events").catch(() => []));

const fmtTime = (iso: string, lang: Lang) =>
  new Date(iso).toLocaleString(lang === "ro" ? "ro-RO" : "en-GB", { timeZone: "Europe/Bucharest", weekday: "short", hour: "2-digit", minute: "2-digit" });

export function MapExplorer({ pois, active, setActive, selected, onSelect, onRoute, now, lang, t, sheetRef }: {
  pois: Poi[];
  active: Set<string>;
  setActive: (s: Set<string>) => void;
  selected: Poi | null;
  onSelect: (p: Poi | null) => void;
  /** "Mergi la": walking route to this place. */
  onRoute: (p: Poi) => void;
  now: Date;
  lang: Lang;
  t: Strings;
  /** Wrapper of the place card: on wide screens the map positions it next to the place. */
  sheetRef?: RefObject<HTMLDivElement | null>;
}) {
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const results = useMemo(() => searchPois(pois, query), [pois, query]);
  const placed = useMemo(() => pois.filter((p) => p.x != null && p.y != null), [pois]);
  const counts = useMemo(() => new Map(FILTERS.map((f) => [f.id, placed.filter((p) => f.categories.includes(p.category)).length])), [placed]);
  const shown = [...active].reduce((n, id) => n + (counts.get(id) ?? 0), 0);

  const toggle = (id: string) => {
    const next = new Set(active);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setActive(next);
  };

  return (
    <>
      <div className="pointer-events-none absolute inset-x-0 top-0 z-[1100] space-y-2 px-3 pt-3">
        {/* Search */}
        <div className="pointer-events-auto relative">
          <input value={query} onChange={(e) => setQuery(e.target.value)} onFocus={() => setFocused(true)} onBlur={() => setTimeout(() => setFocused(false), 150)}
            placeholder={t.explore.search} aria-label={t.explore.search} type="search"
            className="h-11 w-full rounded-full border border-white/15 bg-night-2/90 px-4 text-[16px] text-white shadow-lg outline-none backdrop-blur placeholder:text-white/45 focus:border-pink" />
          {focused && query.trim() && (
            <div className="absolute inset-x-0 top-12 max-h-72 overflow-y-auto rounded-2xl border border-white/10 bg-night-2/95 py-1 shadow-xl backdrop-blur">
              {results.length === 0 && <p className="px-4 py-3 text-sm text-white/60">{t.explore.empty}</p>}
              {results.map((p) => {
                const st = CATEGORY_STYLE[p.category];
                return (
                  <button key={p.id} onMouseDown={(e) => e.preventDefault()} onClick={() => { onSelect(p); setQuery(""); setFocused(false); }}
                    className="flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-white/5">
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-bold" style={{ background: st.color }}>{p.legend_number ?? st.icon}</span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{p.name}</span>
                      <span className="block truncate text-xs text-white/55">{lang === "ro" ? st.label : st.labelEn}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Categories */}
        <div className="pointer-events-auto flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
          {FILTERS.map((f) => {
            const on = active.has(f.id);
            return (
              <button key={f.id} onClick={() => toggle(f.id)} title={f.name} aria-pressed={on}
                className={`flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-medium shadow-lg transition ${on ? "bg-night-2 text-white" : "bg-night-2/85 text-white/75 hover:text-white"}`}
                style={{ border: `2px solid ${on ? f.color : "rgba(255,255,255,0.12)"}`, boxShadow: on ? `0 0 14px ${f.color}` : undefined }}>
                <span className="text-base leading-none">{f.icon}</span>
                <span className="whitespace-nowrap">{f.short[lang]}</span>
                <span className="rounded-full bg-white/10 px-1.5 text-[11px] text-white/70">{counts.get(f.id)}</span>
              </button>
            );
          })}
        </div>
        {active.size > 0 && (
          <div className="pointer-events-auto flex items-center gap-2 text-xs">
            <span className="rounded-full bg-night-2/90 px-3 py-1 text-white/80">{t.explore.countOf(shown, placed.length)}</span>
            <button onClick={() => setActive(new Set())} className="rounded-full bg-night-2/90 px-3 py-1 text-pink-soft">{t.explore.clear}</button>
          </div>
        )}
        {active.size === 0 && !selected && (
          <p className="pointer-events-none text-xs text-white/60 [text-shadow:0_1px_3px_rgba(0,0,0,.8)]">{t.explore.count(placed.length)}</p>
        )}
      </div>

      {selected && <PlaceSheet key={selected.id} poi={selected} onClose={() => onSelect(null)} onRoute={onRoute} now={now} lang={lang} t={t} sheetRef={sheetRef} />}
    </>
  );
}

function PlaceSheet({ poi, onClose, onRoute, now, lang, t, sheetRef }: {
  poi: Poi;
  onClose: () => void;
  onRoute: (p: Poi) => void;
  now: Date;
  lang: Lang;
  t: Strings;
  sheetRef?: RefObject<HTMLDivElement | null>;
}) {
  const [events, setEvents] = useState<EventItem[]>([]);
  useEffect(() => {
    let live = true;
    loadEvents().then((all) => {
      if (!live) return;
      setEvents(all.filter((e) => e.venue_poi_id === poi.id && Date.parse(e.ends_at) >= now.getTime())
        .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at)).slice(0, 3));
    });
    return () => { live = false; };
  }, [poi.id, now]);
  const st = CATEGORY_STYLE[poi.category];
  const isVenue = poi.category === "venue" || poi.category === "music_spot";
  return (
    // Phones: bottom sheet. Wide screens (>= 700 px): a card floating next to the place (left/top set by the map).
    <div ref={sheetRef}
      className="sheet-in absolute inset-x-0 bottom-0 z-[1200] px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] min-[700px]:inset-x-auto min-[700px]:bottom-auto min-[700px]:right-4 min-[700px]:top-32 min-[700px]:w-80 min-[700px]:p-0">
      <div className="mx-auto max-w-md rounded-2xl border border-white/10 bg-night-2/95 p-4 shadow-2xl backdrop-blur">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-sm font-bold" style={{ background: st.color }}>{poi.legend_number ?? st.icon}</span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold leading-tight">{poi.name}</p>
            <p className="text-xs text-white/60">
              {lang === "ro" ? st.label : st.labelEn}
              {poi.legend_number ? ` · ${t.explore.legend} ${poi.legend_number}` : ""}
            </p>
          </div>
          <button onClick={onClose} aria-label={t.close} className="rounded-full bg-night-3 px-3 py-1 text-sm">✕</button>
        </div>
        {poi.description && <p className="mt-2 text-sm text-white/85">{poi.description}</p>}
        {events.length > 0 && (
          <div className="mt-3">
            <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-pink-soft">{t.explore.upcoming}</p>
            <ul className="space-y-1 text-sm">
              {events.map((e) => (
                <li key={e.id} className="flex justify-between gap-2"><span className="truncate">{e.artist}</span><span className="shrink-0 text-white/60">{fmtTime(e.starts_at, lang)}</span></li>
              ))}
            </ul>
          </div>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <button onClick={() => onRoute(poi)} className="rounded-full bg-pink px-4 py-1.5 text-sm font-semibold">🧭 {t.explore.route}</button>
          {isVenue && (
            <a href="https://nibiru.net/program" target="_blank" rel="noreferrer" className="rounded-full bg-night-3 px-4 py-1.5 text-sm">{t.explore.program} ↗</a>
          )}
        </div>
      </div>
    </div>
  );
}
