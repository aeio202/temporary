import { useEffect, useRef, useState } from "react";
import { HomeButton } from "../components/HomeButton.tsx";
import type { MapCard, PoiCategory, Zone } from "../../../../packages/shared/types.ts";
import { zoneForPoint } from "../../../../packages/shared/geo.ts";
import { useLang } from "../lib/i18n.ts";
import { useSession } from "../lib/session.ts";
import { streamChat } from "../lib/chat.ts";
import { api } from "../lib/api.ts";
import { FullMap, MapCardView } from "../components/FanMap.tsx";
import { LocationDiorama } from "../components/LocationDiorama.tsx";
import { RichText } from "../components/RichText.tsx";

interface Item {
  id: string;
  role: "user" | "assistant";
  text: string;
  cards: MapCard[];
  tool?: string | null;
  incident?: boolean;
  error?: string;
  streaming?: boolean;
}

const uid = () => Math.random().toString(36).slice(2);

// Chat survives a reload (the server keeps the model-side history per session).
function loadItems(sessionId: string): Item[] {
  try {
    return JSON.parse(sessionStorage.getItem(`nibiru.chat.${sessionId}`) ?? "[]") as Item[];
  } catch {
    return [];
  }
}
function saveItems(sessionId: string, items: Item[]) {
  try { sessionStorage.setItem(`nibiru.chat.${sessionId}`, JSON.stringify(items.slice(-60))); } catch { /* storage full/blocked */ }
}

export function FanApp() {
  const { lang, setLang, t } = useLang();
  const { sessionId, position, setPosition, resetSession } = useSession();
  const [items, setItems] = useState<Item[]>(() => loadItems(sessionId));
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<null | { mode: "view"; card: MapCard | null } | { mode: "pick" }>(null);
  const [locationOpen, setLocationOpen] = useState<string | null>(null); // diorama card of a major location
  const [reportOpen, setReportOpen] = useState(false);
  const [zones, setZones] = useState<Zone[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => { api<Zone[]>("/api/zones").then(setZones).catch(() => {}); }, []);
  const zoneName = position ? zoneForPoint(position.x, position.y, zones)?.name : null;

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
    if (!items.some((i) => i.streaming)) saveItems(sessionId, items);
  }, [items, sessionId]);

  useEffect(() => () => abortRef.current?.abort(), []);

  /** Open the full-screen map with the walking route to a POI (used by the diorama's nearby chips). */
  async function openPoiOnMap(poi: { id: string; name: string; category: PoiCategory; x: number; y: number }) {
    const route = position
      ? await api<{ points: [number, number][]; distance_m: number } | null>(`/api/route?from=${Math.round(position.x)},${Math.round(position.y)}&to=${poi.x},${poi.y}`).catch(() => null)
      : null;
    setLocationOpen(null);
    setSheet({ mode: "view", card: { user: position, route, pois: [{ ...poi, distance_m: route?.distance_m ?? null }] } });
  }

  const patch = (id: string, fn: (it: Item) => Item) => setItems((xs) => xs.map((x) => (x.id === id ? fn(x) : x)));

  async function send(text: string) {
    const msg = text.trim();
    if (!msg || busy) return;
    setInput("");
    setReportOpen(false);
    const aId = uid();
    setItems((xs) => [...xs, { id: uid(), role: "user", text: msg, cards: [] }, { id: aId, role: "assistant", text: "", cards: [], streaming: true }]);
    setBusy(true);
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      await streamChat({ session_id: sessionId, message: msg, user: position, lang }, (e) => {
        if (e.type === "text") patch(aId, (it) => ({ ...it, text: it.text + e.text, tool: null }));
        else if (e.type === "tool") patch(aId, (it) => ({ ...it, tool: e.name }));
        else if (e.type === "map") patch(aId, (it) => ({ ...it, cards: [...it.cards, e.card] }));
        else if (e.type === "incident") patch(aId, (it) => ({ ...it, incident: true }));
        else if (e.type === "error") patch(aId, (it) => ({ ...it, error: e.message }));
      }, ac.signal);
    } catch (err) {
      if (!ac.signal.aborted) patch(aId, (it) => ({ ...it, error: `${t.offline} (${(err as Error).message})` }));
    } finally {
      patch(aId, (it) => ({ ...it, streaming: false, tool: null }));
      setBusy(false);
    }
  }

  function onChip(text: string) {
    if (text === "__report__") return setReportOpen((v) => !v);
    send(text);
  }

  function onReport(text: string) {
    setReportOpen(false);
    if (!text) {
      setInput(lang === "ro" ? "Vreau să raportez: " : "I want to report: ");
      inputRef.current?.focus();
      return;
    }
    send(text);
  }

  async function newChat() {
    abortRef.current?.abort();
    await api("/api/chat/reset", { method: "POST", json: { session_id: sessionId } }).catch(() => {});
    try { sessionStorage.removeItem(`nibiru.chat.${sessionId}`); } catch { /* ignore */ }
    resetSession();
    setItems([]);
  }

  return (
    <div className="mx-auto flex h-[100dvh] max-w-md flex-col bg-gradient-to-b from-night-2 via-night to-night">
      {/* Header */}
      <header className="flex items-center gap-2 border-b border-white/10 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <HomeButton title={t.home} />
        <div className="shrink-0 leading-tight">
          <span className="block text-lg font-bold tracking-wide">NIBIRU</span>
          <span className="block text-[11px] uppercase tracking-[0.2em] text-pink-soft">Live Copilot</span>
        </div>
        <div className="flex-1" />
        <button onClick={() => setSheet({ mode: "pick" })} title={t.setLocation}
          className={`flex min-w-0 items-center gap-1 rounded-full px-3 py-1.5 text-sm font-medium ${position ? "bg-night-3 text-white" : "animate-pulse bg-pink text-white"}`}>
          <span>📍</span><span className="truncate">{position ? (zoneName ?? t.locationSet) : t.imHere}</span>
        </button>
        {items.length > 0 && (
          <button onClick={newChat} title={t.newChat} aria-label={t.newChat} className="rounded-full bg-night-3 px-2.5 py-1.5 text-sm">↺</button>
        )}
        <button onClick={() => setSheet({ mode: "view", card: null })} className="rounded-full bg-night-3 px-3 py-1.5 text-sm" aria-label={t.map}>🗺️</button>
        <button onClick={() => setLang(lang === "ro" ? "en" : "ro")} className="rounded-full bg-night-3 px-2.5 py-1.5 text-xs font-bold">
          {lang === "ro" ? "EN" : "RO"}
        </button>
      </header>

      {/* Messages */}
      <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
        <Bubble role="assistant"><p>{t.greeting}</p></Bubble>
        {items.map((it) => (
          <div key={it.id} className="space-y-2">
            {(it.role === "user" || it.text || it.streaming || it.error) && (
              <Bubble role={it.role}>
                {it.text ? <RichText text={it.text} /> : it.streaming && !it.error ? <Typing label={it.tool ? (t.tools[it.tool] ?? t.thinking) : t.thinking} /> : null}
                {it.text && it.streaming && it.tool && <p className="mt-1 text-xs text-pink-soft">{t.tools[it.tool] ?? ""}</p>}
                {it.error && <p className="text-sm text-pink-soft">⚠️ {it.error}</p>}
              </Bubble>
            )}
            {it.incident && <div className="ml-1 inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-3 py-1 text-xs text-emerald-300">✅ {t.reported}</div>}
            {it.cards.map((c, i) => (
              <div key={i} className="max-w-[92%]">
                <MapCardView card={c} t={t} onOpen={() => setSheet({ mode: "view", card: c })} onDetails={setLocationOpen} />
              </div>
            ))}
          </div>
        ))}
      </div>

      {/* Report sheet */}
      {reportOpen && (
        <div className="mx-3 mb-2 rounded-2xl border border-white/10 bg-night-3 p-3">
          <p className="font-semibold">{t.reportTitle}</p>
          <p className="mb-2 text-xs text-white/60">{t.reportHint}</p>
          <div className="grid grid-cols-2 gap-2">
            {t.reports.map((r) => (
              <button key={r.label} onClick={() => onReport(r.text)} className="rounded-xl bg-night px-2 py-2 text-left text-sm">{r.label}</button>
            ))}
          </div>
        </div>
      )}

      {/* Chips + input */}
      <div className="border-t border-white/10 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2">
        <div className="flex gap-2 overflow-x-auto px-3 pb-2 [scrollbar-width:none]">
          {t.chips.map((c) => (
            <button key={c.label} onClick={() => onChip(c.text)} disabled={busy && c.text !== "__report__"}
              className="shrink-0 rounded-full border border-pink/50 bg-pink/10 px-3 py-1.5 text-sm text-white disabled:opacity-40">
              {c.label}
            </button>
          ))}
        </div>
        <form onSubmit={(e) => { e.preventDefault(); send(input); }} className="flex items-end gap-2 px-3">
          <textarea ref={inputRef} value={input} onChange={(e) => setInput(e.target.value)} rows={1} placeholder={t.placeholder}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); } }}
            className="max-h-28 min-h-11 flex-1 resize-none rounded-2xl bg-night-3 px-4 py-2.5 text-[16px] outline-none ring-pink placeholder:text-white/40 focus:ring-2" />
          <button type="submit" disabled={busy || !input.trim()} className="h-11 rounded-2xl bg-pink px-4 font-semibold disabled:opacity-40" aria-label={t.send}>➤</button>
        </form>
      </div>

      {sheet && (
        <FullMap
          card={sheet.mode === "view" ? sheet.card : null}
          user={position}
          mode={sheet.mode}
          t={t}
          onClose={() => setSheet(null)}
          onPickPosition={(p) => { setPosition(p); setSheet(null); }}
          onOpenLocation={setLocationOpen}
        />
      )}

      {locationOpen && (
        <LocationDiorama
          locationId={locationOpen}
          user={position}
          t={t}
          lang={lang}
          onClose={() => setLocationOpen(null)}
          onGo={(card) => { setLocationOpen(null); setSheet({ mode: "view", card }); }}
          onOpenPoi={openPoiOnMap}
        />
      )}
    </div>
  );
}

function Bubble({ role, children }: { role: "user" | "assistant"; children: React.ReactNode }) {
  return (
    <div className={`flex ${role === "user" ? "justify-end" : "justify-start"}`}>
      <div className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-[15px] leading-relaxed ${role === "user" ? "rounded-br-md bg-pink text-white" : "rounded-bl-md bg-night-3 text-white/95"}`}>
        {children}
      </div>
    </div>
  );
}

function Typing({ label }: { label: string }) {
  return (
    <span className="flex items-center gap-2 text-white/70">
      <span className="flex gap-1">
        {[0, 1, 2].map((i) => <span key={i} className="h-1.5 w-1.5 animate-bounce rounded-full bg-pink-soft" style={{ animationDelay: `${i * 120}ms` }} />)}
      </span>
      <span className="text-sm">{label}</span>
    </span>
  );
}
