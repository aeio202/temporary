// Fan app: the visitor chat (streamed), quick chips, problem reports, map cards and the full map (WebView).
import { useCallback, useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, TextInput, View } from "react-native";
import type { ScrollViewInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as SecureStore from "expo-secure-store";
import type { MapCard, Zone } from "../../../../packages/shared/types.ts";
import { zoneForPoint } from "../../../../packages/shared/geo.ts";
import { STRINGS, type Lang } from "../../../../packages/shared/strings.ts";
import { MapWebView } from "../components/MapWebView.tsx";
import { Btn, RichText, T } from "../components/ui.tsx";
import { api, streamChat } from "../lib/api.ts";
import { C } from "../theme.ts";

interface Item { id: string; role: "user" | "assistant"; text: string; cards: MapCard[]; tool?: string | null; incident?: boolean; error?: string; streaming?: boolean }
type Pt = { x: number; y: number };

const uid = () => Math.random().toString(36).slice(2);
const newSession = () => `app-${Date.now().toString(36)}-${uid()}`;

function usePersisted<T>(key: string, initial: T) {
  const [v, setV] = useState<T>(initial);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    SecureStore.getItemAsync(key).then((raw) => { if (raw) setV(JSON.parse(raw) as T); }).catch(() => {}).finally(() => setLoaded(true));
  }, [key]);
  const set = useCallback((next: T) => {
    setV(next);
    void SecureStore.setItemAsync(key, JSON.stringify(next)).catch(() => {});
  }, [key]);
  return [v, set, loaded] as const;
}

export function Fan({ onHome }: { onHome: () => void }) {
  const insets = useSafeAreaInsets();
  const [lang, setLang] = usePersisted<Lang>("nibiru.lang", "ro");
  const [sessionId, setSessionId, sessionLoaded] = usePersisted<string>("nibiru.session", "");
  const [position, setPosition] = usePersisted<Pt | null>("nibiru.position", null);
  const t = STRINGS[lang];
  const [items, setItems] = useState<Item[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [map, setMap] = useState<null | { mode: "view" | "pick"; card: MapCard | null }>(null);
  const [zones, setZones] = useState<Zone[]>([]);
  const scroll = useRef<ScrollViewInstance>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => { if (sessionLoaded && !sessionId) setSessionId(newSession()); }, [sessionLoaded, sessionId, setSessionId]);
  useEffect(() => { api<Zone[]>("/api/zones").then(setZones).catch(() => {}); }, []);
  useEffect(() => () => abort.current?.abort(), []);
  const zoneName = position ? zoneForPoint(position.x, position.y, zones)?.name : null;

  const patch = (id: string, fn: (it: Item) => Item) => setItems((xs) => xs.map((x) => (x.id === id ? fn(x) : x)));

  async function send(text: string) {
    const msg = text.trim();
    if (!msg || busy || !sessionId) return;
    setInput("");
    setReportOpen(false);
    const aId = uid();
    setItems((xs) => [...xs, { id: uid(), role: "user", text: msg, cards: [] }, { id: aId, role: "assistant", text: "", cards: [], streaming: true }]);
    setBusy(true);
    const ac = new AbortController();
    abort.current = ac;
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
    void send(text);
  }

  async function newChat() {
    abort.current?.abort();
    await api("/api/chat/reset", { method: "POST", json: { session_id: sessionId } }).catch(() => {});
    setSessionId(newSession());
    setItems([]);
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1, backgroundColor: C.night }}>
      {/* Header */}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingTop: insets.top + 8, paddingBottom: 10, borderBottomWidth: 1, borderColor: C.line, backgroundColor: C.night2 }}>
        <HeaderBtn label="←" onPress={onHome} />
        <View style={{ marginRight: "auto" }}>
          <T bold size={17}>NIBIRU</T>
          <T size={10} color={C.pinkSoft} style={{ letterSpacing: 2 }}>LIVE COPILOT</T>
        </View>
        <Pressable onPress={() => setMap({ mode: "pick", card: null })}
          style={{ maxWidth: 140, flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: position ? C.night3 : C.pink }}>
          <T size={13}>📍</T>
          <T size={13} bold numberOfLines={1}>{position ? (zoneName ?? t.locationSet) : t.imHere}</T>
        </Pressable>
        {items.length > 0 && <HeaderBtn label="↺" onPress={newChat} />}
        <HeaderBtn label="🗺️" onPress={() => setMap({ mode: "view", card: null })} />
        <HeaderBtn label={lang === "ro" ? "EN" : "RO"} onPress={() => setLang(lang === "ro" ? "en" : "ro")} />
      </View>

      {/* Messages */}
      <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={{ padding: 14, gap: 10 }} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}>
        <Bubble role="assistant"><RichText text={t.greeting} /></Bubble>
        {items.map((it) => (
          <View key={it.id} style={{ gap: 8 }}>
            {(it.role === "user" || it.text || it.streaming || it.error) && (
              <Bubble role={it.role}>
                {it.text ? <RichText text={it.text} /> : it.streaming && !it.error ? <T dim>{it.tool ? ((t.tools as Record<string, string>)[it.tool] ?? t.thinking) : t.thinking}</T> : null}
                {!!it.text && it.streaming && !!it.tool && <T size={12} color={C.pinkSoft} style={{ marginTop: 4 }}>{(t.tools as Record<string, string>)[it.tool] ?? ""}</T>}
                {!!it.error && <T size={13} color={C.pinkSoft}>⚠️ {it.error}</T>}
              </Bubble>
            )}
            {it.incident && (
              <View style={{ alignSelf: "flex-start", backgroundColor: "rgba(16,185,129,0.2)", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4 }}>
                <T size={12} color="#6ee7b7">✅ {t.reported}</T>
              </View>
            )}
            {it.cards.map((c, i) => <MapCardView key={i} card={c} openLabel={t.openMap} walk={t.walk} onOpen={() => setMap({ mode: "view", card: c })} />)}
          </View>
        ))}
      </ScrollView>

      {/* Report sheet */}
      {reportOpen && (
        <View style={{ marginHorizontal: 12, marginBottom: 8, borderRadius: 16, borderWidth: 1, borderColor: C.line, backgroundColor: C.night3, padding: 12, gap: 8 }}>
          <T bold>{t.reportTitle}</T>
          <T dim size={12}>{t.reportHint}</T>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {t.reports.map((r) => (
              <Pressable key={r.label} onPress={() => (r.text ? void send(r.text) : (setReportOpen(false), setInput(lang === "ro" ? "Vreau să raportez: " : "I want to report: ")))}
                style={{ width: "48%", backgroundColor: C.night, borderRadius: 12, padding: 10 }}>
                <T size={13}>{r.label}</T>
              </Pressable>
            ))}
          </View>
        </View>
      )}

      {/* Chips + input */}
      <View style={{ borderTopWidth: 1, borderColor: C.line, paddingTop: 8, paddingBottom: Math.max(insets.bottom, 10) }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 12, paddingBottom: 8 }} keyboardShouldPersistTaps="handled">
          {t.chips.map((c) => (
            <Pressable key={c.label} onPress={() => onChip(c.text)} disabled={busy && c.text !== "__report__"}
              style={{ borderRadius: 999, borderWidth: 1, borderColor: "rgba(236,28,140,0.5)", backgroundColor: "rgba(236,28,140,0.1)", paddingHorizontal: 12, paddingVertical: 7, opacity: busy && c.text !== "__report__" ? 0.4 : 1 }}>
              <T size={13}>{c.label}</T>
            </Pressable>
          ))}
        </ScrollView>
        <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8, paddingHorizontal: 12 }}>
          <TextInput value={input} onChangeText={setInput} placeholder={t.placeholder} placeholderTextColor={C.faint} multiline
            style={{ flex: 1, maxHeight: 110, minHeight: 44, backgroundColor: C.night3, color: C.text, borderRadius: 18, paddingHorizontal: 14, paddingTop: 11, paddingBottom: 11, fontSize: 16 }} />
          <Btn title="➤" onPress={() => void send(input)} disabled={busy || !input.trim()} style={{ height: 44, borderRadius: 18 }} />
        </View>
      </View>

      {/* Full map: the web map (3D/2D, search, filters, "Mergi la") in a WebView */}
      <Modal visible={!!map} animationType="slide" onRequestClose={() => setMap(null)}>
        <View style={{ flex: 1, paddingTop: insets.top, paddingBottom: insets.bottom, backgroundColor: C.night }}>
          {map && (
            <MapWebView path="/embed/map"
              params={{ mode: map.mode, lang, ux: position?.x, uy: position?.y, card: map.card ? JSON.stringify(map.card) : undefined }}
              onMessage={(m) => {
                if (m.type === "position") setPosition({ x: Number(m.x), y: Number(m.y) });
                else if (m.type === "close") setMap(null);
              }} />
          )}
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

function HeaderBtn({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => ({ backgroundColor: C.night3, borderRadius: 999, minWidth: 34, height: 34, alignItems: "center", justifyContent: "center", paddingHorizontal: 8, opacity: pressed ? 0.7 : 1 })}>
      <T bold size={13}>{label}</T>
    </Pressable>
  );
}

function Bubble({ role, children }: { role: "user" | "assistant"; children: React.ReactNode }) {
  const mine = role === "user";
  return (
    <View style={{ alignSelf: mine ? "flex-end" : "flex-start", maxWidth: "86%", backgroundColor: mine ? C.pink : C.night3, borderRadius: 18, borderBottomRightRadius: mine ? 6 : 18, borderBottomLeftRadius: mine ? 18 : 6, paddingHorizontal: 14, paddingVertical: 10 }}>
      {children}
    </View>
  );
}

function MapCardView({ card, openLabel, walk, onOpen }: { card: MapCard; openLabel: string; walk: string; onOpen: () => void }) {
  const target = card.pois[0];
  const dist = card.route?.distance_m ?? target?.distance_m ?? null;
  const mins = dist != null ? Math.max(1, Math.round(dist / 75)) : null;
  return (
    <Pressable onPress={onOpen} style={({ pressed }) => ({ maxWidth: "92%", borderRadius: 16, borderWidth: 1, borderColor: C.line, backgroundColor: C.night3, overflow: "hidden", opacity: pressed ? 0.8 : 1 })}>
      <View style={{ height: 70, backgroundColor: "rgba(236,28,140,0.15)", alignItems: "center", justifyContent: "center" }}>
        <T size={30}>🗺️</T>
      </View>
      <View style={{ padding: 12, gap: 2 }}>
        <T bold numberOfLines={1}>{target?.name}{card.pois.length > 1 ? ` +${card.pois.length - 1}` : ""}</T>
        {card.pois.length > 1 && <T dim size={12} numberOfLines={2}>{card.pois.slice(1, 4).map((p) => p.name).join(" · ")}</T>}
        <T size={12} color={C.pinkSoft}>{mins != null ? `${Math.round(dist!)} m · ~${mins} ${walk} · ` : ""}{openLabel}</T>
      </View>
    </Pressable>
  );
}
